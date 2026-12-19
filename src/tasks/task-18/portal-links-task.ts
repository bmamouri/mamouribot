/**
 * وظیفهٔ ۱۸ — افزودن پیوند درگاه به مقاله‌های وابسته.
 *
 * A CONTINUOUS task, not a one-off sweep: new articles join a portal's subject category
 * all the time, so this round-robins through the portal rotation forever rather than
 * trying to finish one giant sweep. See `docs/task-18-portal-links.md` for the plan and
 * the measurements behind each choice.
 *
 * PIPELINE, per run
 * ------------------
 *   1. discoverPortals()     — every درگاه with an exact-name subject category, minus
 *                               the two excluded portals, freshly re-derived every run.
 *   2. rotationOrder()        — walk portals from the saved pointer until `--limit` is full.
 *   3. per portal:
 *        portalCandidates()  — depth ≤1 category walk (portal-scope.ts)
 *        screen each candidate CHEAPLY first (missing/redirect/dab/already/rejected),
 *        then the revert guard (revert-guard.ts) ONLY for what survives the cheap screen
 *        — it costs a metadata-only history read, and content reads only for a genuine
 *        revert-shaped hit, so it must not run on every candidate unconditionally.
 *   4. return the survivors, capped at `--limit`, to core.ts's normal write pipeline.
 *
 * `transform()` re-checks everything transform-time-cheap (hasPortal, redirect, dab) from
 * the text core.ts just fetched, because getTargets()'s screen can be minutes stale by
 * the time the write actually happens.
 *
 * `ignoreCheckpoint: true` — see rotation-state.ts's header: core.ts's done/deferred/clean
 * checkpoint parks a TITLE forever once seen, which is wrong for a task where the same
 * article is a legitimate candidate for a DIFFERENT portal on a later round. This task's
 * own per-portal done-store (portal-done-store.ts) carries the real idempotency.
 */
import type { Bot, BotTask } from '../../core.js';
import {
  discoverPortals, portalCandidates, isExcludedPortal, spansTooManyPeers,
  hasSecondSubjectSignal, type PortalCandidate,
} from './portal-scope.js';
import { portalWasRevertedHere } from './revert-guard.js';
import { loadRotation, saveRotation, rotationOrder, sliceFromCursor } from './rotation-state.js';
import { loadDone, saveDone, isHumanRejected, type DoneRecord } from './portal-done-store.js';
import { addPortalLink, summaryFor } from './portal-links.js';
import { hasPortal } from '../../lib/portal-bar.js';

/** Candidates screened per portal per run, so one huge portal (e.g. «ایران») cannot
 *  starve the rotation of the OTHER portals chosen alongside it this run. */
export const CANDIDATES_PER_PORTAL = Number(process.env.CANDIDATES_PER_PORTAL ?? 60);

/** title -> the portal this run decided to add there, consumed by transform()/perPageSummary(). */
const decidedPortal = new Map<string, string>();
/** title -> which portal's done-store it belongs to, so transform()/verify() write back
 *  to the right file without re-deriving it from decidedPortal (same map, kept distinct
 *  for clarity at the call sites). */
const doneStores = new Map<string, DoneRecord>();
const aliasesFor = new Map<string, string[]>();

interface Refusal { title: string; portal: string; why: string }
const refusals: Refusal[] = [];

/** The portal's own redirects — a link through one of these is already done. */
async function portalAliases(bot: Bot, portal: string): Promise<string[]> {
  const r = await bot.apiGet({
    action: 'query', titles: `درگاه:${portal}`, prop: 'redirects', rdlimit: '500',
  });
  return (r.query?.pages?.[0]?.redirects ?? [])
    .map((x: { title: string }) => x.title.replace(/^درگاه:/, ''));
}

/**
 * Cheap, read-only pre-screen before the revert guard ever runs — see module header.
 *
 * `prop=categories` rides along on the request that already fetches the content, so the
 * third scope filter (`spansTooManyPeers`) costs NO extra API call. Hidden maintenance
 * categories are excluded: they say nothing about subject scope.
 */
async function cheapScreen(
  bot: Bot, title: string, portal: string, aliases: string[], done: DoneRecord,
): Promise<{ status: string } | { text: string; cats: string[] }> {
  if (done[title]) return { status: done[title] };

  const q = await bot.apiGet({
    action: 'query', titles: title, prop: 'revisions|info|categories',
    rvprop: 'content', rvslots: 'main', cllimit: '500', clshow: '!hidden',
  });
  const p = q.query?.pages?.[0];
  if (!p || p.missing) return { status: 'missing' };
  if (p.ns !== 0) return { status: 'not-article' };
  const text: string = p.revisions?.[0]?.slots?.main?.content ?? '';
  if (/^\s*#(تغییرمسیر|REDIRECT|تغییر_مسیر)/i.test(text)) return { status: 'redirect' };
  if (/\{\{\s*(ابهام‌زدایی|صفحه ابهام‌زدایی)\s*[|}]/.test(text) || title.includes('ابهام‌زدایی')) {
    return { status: 'dab' };
  }
  if (hasPortal(text, portal, aliases)) return { status: 'already' };
  const cats: string[] = (p.categories ?? []).map((c: { title: string }) => c.title);
  return { text, cats };
}

async function getTargets(bot: Bot): Promise<string[]> {
  const portals = await discoverPortals(bot);
  if (!portals.length) {
    console.log('هیچ درگاهی با ردهٔ هم‌نام یافت نشد — صفر نامزد.');
    return [];
  }

  const rotation = loadRotation();
  const limit = bot.opts.limit || 20;
  const keep: string[] = [];
  const visited: string[] = [];

  // Walk portals from the pointer until the run's --limit is full or one whole lap is
  // done. The pointer moves past a portal only once its slice has been screened to the
  // end; a portal cut short by the limit stays first in line, with its cursor saved at
  // the exact candidate it stopped on (rotation-state.ts explains the bug this replaces).
  for (const { index, portal } of rotationOrder(portals, rotation.pointer)) {
    if (keep.length >= limit) break;
    if (isExcludedPortal(portal)) continue;
    visited.push(portal);

    const candidates: PortalCandidate[] = await portalCandidates(bot, portal);
    if (!candidates.length) {
      console.log(`  ${portal}: ۰ نامزد`);
      rotation.pointer = (index + 1) % portals.length;
      saveRotation(rotation);
      continue;
    }

    const cursors = rotation.cursors;
    const start = ((cursors[portal] ?? 0) % candidates.length + candidates.length) % candidates.length;
    const { slice, nextCursor } = sliceFromCursor(candidates, start, CANDIDATES_PER_PORTAL);

    const aliases = await portalAliases(bot, portal);
    aliasesFor.set(portal, aliases);
    const done = loadDone(portal);
    doneStores.set(portal, done);

    let added = 0, screened = 0, consumed = 0;
    for (const c of slice) {
      if (keep.length >= limit) break;
      consumed++;
      if (decidedPortal.has(c.title)) continue; // another portal already claimed this title this run

      const screen = await cheapScreen(bot, c.title, portal, aliases, done);
      if ('status' in screen) {
        if (!done[c.title]) { done[c.title] = screen.status; saveDone(portal, done); }
        screened++;
        continue;
      }

      // Third scope filter (portal-scope.ts): the article is in a sane subcategory but
      // spreads across so many peers on that axis that the portal is incidental to it.
      // Deliberately NOT persisted to the done-store: unlike missing/redirect/dab this is
      // a judgement about the article's CURRENT categories, and the store has no expiry —
      // parking it forever would hide the article if those categories are later corrected.
      // Re-screening it costs the one request cheapScreen already makes.
      const span = spansTooManyPeers(screen.cats, c.from, portal);
      if (span.blocked) {
        refusals.push({
          title: c.title, portal,
          why: `موضوع فرامرزی: «${span.axis}» برای ${span.peers.length} مورد (${span.peers.join('، ')})`,
        });
        screened++;
        continue;
      }

      // Fourth filter: for a cross-border REGION portal (portal-scope.ts::isRegionPortal),
      // being filed under the region only says the article lies inside it. Require a second,
      // subject-level tie before linking the portal — «استان کرمانشاه» is in «رده:کردستان»
      // because the province overlaps Kurdistan, which is not what درگاه:کردستان is for.
      if (c.region) {
        const sig = hasSecondSubjectSignal(screen.cats, portal, c.title);
        if (!sig.ok) {
          refusals.push({
            title: c.title, portal,
            why: `درگاه منطقه‌ای: تنها نشانهٔ پیوند، قرارگرفتن در محدودهٔ «${portal}» است و رده‌ای موضوعی ندارد`,
          });
          screened++;
          continue;
        }
      }

      // The expensive check LAST, and only for a candidate that survived everything free.
      const revert = await portalWasRevertedHere(bot, c.title, portal, aliases);
      if (revert.blocked) {
        done[c.title] = `rejected-by-human:${revert.revid}`;
        saveDone(portal, done);
        refusals.push({ title: c.title, portal, why: revert.detail! });
        screened++;
        continue;
      }

      decidedPortal.set(c.title, portal);
      keep.push(c.title);
      added++;
    }

    if (consumed === slice.length) {
      cursors[portal] = nextCursor;
      rotation.pointer = (index + 1) % portals.length;
    } else {
      cursors[portal] = (start + consumed) % candidates.length;
      rotation.pointer = index;
    }
    saveRotation(rotation);
    console.log(`  ${portal}: ${added} نامزد از ${consumed} بررسی‌شده (ردشده: ${screened})`);
  }

  console.log(`چرخه: ${visited.length} درگاه از ${portals.length} (نشانگر بعدی: ${rotation.pointer})`);
  return keep;
}

export const portalLinksTask: BotTask = {
  id: 'portal-links',
  taskNumber: 18,
  summary: 'افزودن پیوند درگاه به مقالهٔ وابسته',
  description:
    'افزودن {{درگاه|…}} به مقاله‌هایی که در ردهٔ موضوعی هم‌نام یک درگاه (یا زیررده‌های ' +
    'بی‌واسطهٔ غیرظرفی آن) هستند و هنوز پیوند آن درگاه را ندارند. به چرخش روی فهرست ' +
    'درگاه‌ها کار می‌کند، نه یک بار برای همه؛ مقاله‌ای که پیش‌تر پیوند درگاهی در آن ' +
    'واگردانده شده، برای همان درگاه دیگر هرگز پیشنهاد نمی‌شود.',

  // See the module header: this task's own idempotency lives in portal-done-store.ts,
  // keyed per PORTAL rather than per title, because the same title is a legitimate
  // candidate for a different portal later. core.ts's single-title checkpoint cannot
  // express that.
  ignoreCheckpoint: true,

  perPageSummary(title: string) {
    const portal = decidedPortal.get(title);
    return portal ? summaryFor(portal) : undefined;
  },

  getTargets,

  transform(text: string, title: string) {
    const portal = decidedPortal.get(title);
    if (!portal) return { text, changed: false, note: 'بدون تصمیم (در این اجرا بررسی نشد)' };
    if (isExcludedPortal(portal)) return { text, changed: false, note: 'درگاه کنارگذاشته‌شده' };
    const aliases = aliasesFor.get(portal) ?? [];
    const d = addPortalLink(text, portal, aliases);
    return { text: d.text, changed: d.changed, note: d.note };
  },

  async verify(_bot: Bot, title: string, _oldText: string, newText: string) {
    const portal = decidedPortal.get(title);
    if (!portal) return { ok: true, detail: '' };
    const aliases = aliasesFor.get(portal) ?? [];
    if (!hasPortal(newText, portal, aliases)) {
      return { ok: false, detail: 'پس از ویرایش، پیوند درگاه در متن دیده نشد' };
    }
    return { ok: true, detail: `پیوند درگاه «${portal}» افزوده شد` };
  },

  async report(bot: Bot, dryRun: boolean) {
    // Mark every genuinely-written page `already` in its portal's done-store, so the
    // NEXT visit to that portal does not re-screen it from a stale 'missing text' state.
    for (const [title, portal] of decidedPortal) {
      const done = doneStores.get(portal);
      if (done && !done[title]) { done[title] = 'already'; }
    }
    for (const [portal, done] of doneStores) saveDone(portal, done);

    if (!refusals.length) return;
    console.log(`\n${refusals.length} مورد رد شد (واگردانی پیشین انسانی یا موضوع فرامرزی):`);
    for (const r of refusals.slice(0, 50)) console.log(`  [[${r.title}]] (${r.portal}) — ${r.why}`);
    if (dryRun) return;
    // No accumulating report page for this task yet — the per-portal done-store already
    // records every rejection permanently and is itself the audit trail. Added here as a
    // place to grow a wiki-facing report page if a reviewer wants one.
  },
};
