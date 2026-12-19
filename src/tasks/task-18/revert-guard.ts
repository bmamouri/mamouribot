/**
 * وظیفهٔ ۱۸ — refuse to (re-)add a portal link to an article where a human has already
 * reverted that exact link, whether the adding edit was ours or someone else's.
 *
 * WHY THIS EXISTS
 * ----------------
 * A bot that re-proposes an edit a human explicitly undid is the single fastest way to
 * lose a BRFA, whatever the edit itself looks like in isolation. «avoid false positives
 * completely, even at the cost of missing some articles» (the standing instruction for
 * this task) has to include "an editor already looked at this exact link on this exact
 * article and removed it" — that is a stronger signal than anything the scope heuristic
 * in `portal-scope.ts` can produce, and it overrides it.
 *
 * WHAT COUNTS AS "REVERTED", AND WHY NOT A BROADER TEST
 * -------------------------------------------------------
 * The naive test — "the portal was present in some past revision and is absent now" — has
 * too many innocent causes (an unrelated rewrite, a page blanked and recreated, a dab fix
 * that happened to touch the same line) to be the signal. What this checks instead is
 * narrower and more precise: find a revision that is ITSELF a revert action (MediaWiki's
 * own `mw-manual-revert`/`mw-undo`/`mw-rollback` tags, or an edit summary shaped like one),
 * and confirm that THAT SPECIFIC revision's content lost the portal link relative to its
 * own parent. A revert that undid something else on the same page, leaving our portal link
 * untouched, must not block us — `confirmed` below checks exactly that with the real
 * content, not just the tag.
 *
 * `mw-reverted` is not a trigger for the DIFF test below, because the revision carrying it
 * is the addition, not the removal. It IS used, separately and exactly, for one case:
 * a revision whose own diff ADDED this portal and which now carries `mw-reverted` was
 * undone by somebody — see `addedThenReverted()`. That is the «اهل حق» case, where the
 * reverting editor used Twinkle and the bot's own edit is the one tagged.
 *
 * COST
 * ----
 * One metadata-only revision-history GET per candidate (cheap, and the common case —
 * no revert-shaped revision in the window — stops right there). The two content GETs
 * below run only for the rare candidate that actually has a revert-shaped revision in its
 * recent history.
 */
import type { Bot } from '../../core.js';
import { hasPortal } from '../../lib/portal-bar.js';

/** Accounts this operator edits as — an addition by either one is "ours" for check C. */
const OUR_ACCOUNTS = new Set(['MamouriBot', 'Mamouri']);

/** Tags MediaWiki (or Twinkle/Huggle, which fa editors use) applies to a REVERTING edit. */
const REVERT_ACTION_TAGS = new Set(['mw-manual-revert', 'mw-undo', 'mw-rollback']);

/** Summaries shaped like a revert, for editors whose revert tool does not tag the edit. */
const REVERT_SUMMARY_RE = /واگردان|برگردان(?:ده|انده|ید)?|\bundo:|\brv\b|\brvv\b|خنثی‌سازی/i;

/**
 * Summaries shaped like a DELIBERATE REMOVAL of a portal link, which is not a "revert" in
 * MediaWiki's sense at all and carries none of its tags.
 *
 * THIS IS THE HOLE THAT LOST THE COMPLAINT. On «مور (موسیقی)» the editor کوروش سوم removed
 * `{{درگاه|موسیقی کردی}}` with the summary «حذف درگاه بی ارتباط» ("removing unrelated
 * portal") — a hand edit through the normal editor, so: no `mw-undo`, no `mw-manual-revert`,
 * no `mw-rollback`, and no word matching REVERT_SUMMARY_RE. The guard saw nothing, and the
 * bot re-added the very link the editor had just explained was wrong. The editor then had
 * to come to the bot's talk page about it.
 *
 * A removal is a stronger signal than a revert, not a weaker one: the editor did not undo
 * a mistake, they looked at the link and judged it unrelated. Both shapes must block.
 */
const PORTAL_REMOVAL_SUMMARY_RE = /(حذف|برداشتن|پاک\s*کردن|زدودن).{0,30}درگاه|درگاه.{0,30}(حذف|برداشته|پاک|زدوده|بی\s*ارتباط|نامرتبط|بی‌ربط)/i;

/** How far back to look. Older history is not re-examined; see the module header. */
export const HISTORY_WINDOW = 100;

interface RevisionMeta {
  revid: number;
  parentid?: number;
  timestamp: string;
  user?: string;
  comment?: string;
  tags?: string[];
}

/**
 * Is this revision worth content-diffing — either a revert action, or a hand removal of a
 * portal link? Both block; see PORTAL_REMOVAL_SUMMARY_RE for why the second shape matters
 * at least as much as the first.
 */
export const looksLikeRevertAction = (rev: RevisionMeta): boolean =>
  (rev.tags ?? []).some(t => REVERT_ACTION_TAGS.has(t))
  || REVERT_SUMMARY_RE.test(rev.comment ?? '')
  || PORTAL_REMOVAL_SUMMARY_RE.test(rev.comment ?? '');

export interface RevertFinding {
  blocked: boolean;
  revid?: number;
  timestamp?: string;
  user?: string;
  /** Persian, ready to go straight into a report line. */
  detail?: string;
}

/**
 * Content of many revisions in as few requests as the API allows (50 revids per request,
 * following `continue` when the response-size cap cuts a batch short). Reading them one
 * by one cost two sequential requests per revert-shaped revision, and a busy article has
 * 20+ of those in its last 100 edits: one portal with such articles took over half an hour.
 */
async function revisionContents(bot: Bot, revids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  const ids = [...new Set(revids)];
  for (let i = 0; i < ids.length; i += 50) {
    let cont: Record<string, string> = {};
    for (;;) {
      const r = await bot.apiGet({
        action: 'query', revids: ids.slice(i, i + 50).join('|'), prop: 'revisions',
        rvprop: 'ids|content', rvslots: 'main', ...cont,
      });
      for (const pg of r.query?.pages ?? []) {
        for (const rv of pg.revisions ?? []) {
          const c = rv.slots?.main?.content;
          if (typeof c === 'string') out.set(rv.revid, c);
        }
      }
      if (!r.continue) break;
      cont = r.continue;
    }
  }
  return out;
}

/**
 * Has anyone, at any point in `title`'s recent history, undone a revision that added
 * `portal` (under its canonical name or a redirect)? If so, the portal must not be
 * (re-)proposed on this article — permanently, not just for this run.
 */
export async function portalWasRevertedHere(
  bot: Bot, title: string, portal: string, aliases: string[] = [],
  historyLimit = HISTORY_WINDOW,
): Promise<RevertFinding> {
  const r = await bot.apiGet({
    action: 'query', prop: 'revisions', titles: title,
    rvprop: 'ids|timestamp|user|comment|tags', rvlimit: String(historyLimit),
  });
  const pg = r.query?.pages?.[0];
  if (!pg || pg.missing) return { blocked: false };
  const revs: RevisionMeta[] = pg.revisions ?? [];

  // Three shapes, all needing the same content diffs, so they share one fetch:
  //   A. a revision that REMOVED the portal (revert action, or a hand «حذف درگاه …»)
  //   B. a revision that ADDED the portal and is now tagged mw-reverted — somebody undid it
  //   C. a revision by us that added the portal, where the portal is absent today — i.e. it
  //      was taken out afterwards by SOME means this function did not have to recognise.
  const removals = revs.filter(looksLikeRevertAction).filter(rev => rev.parentid);
  const revertedAdds = revs.filter(rev => (rev.tags ?? []).includes('mw-reverted')).filter(rev => rev.parentid);
  const ourAdds = revs.filter(rev => OUR_ACCOUNTS.has(rev.user ?? '')).filter(rev => rev.parentid);
  const candidates = [...new Map(
    [...removals, ...revertedAdds, ...ourAdds].map(r => [r.revid, r]),
  ).values()];
  if (!candidates.length) return { blocked: false };

  const contents = await revisionContents(bot, candidates.flatMap(rev => [rev.revid, rev.parentid!]));
  const sawPortal = (rev: RevisionMeta) => {
    const after = contents.get(rev.revid), before = contents.get(rev.parentid!);
    if (before === undefined || after === undefined) return null;
    return { before: hasPortal(before, portal, aliases), after: hasPortal(after, portal, aliases) };
  };

  // A. somebody took the portal OUT.
  for (const rev of removals) {
    const d = sawPortal(rev);
    if (d && d.before && !d.after) {
      return {
        blocked: true, revid: rev.revid, timestamp: rev.timestamp, user: rev.user,
        detail: `ویرایش ${rev.revid}${rev.user ? ` به‌دست ${rev.user}` : ''} ` +
          `پیوند درگاه «${portal}» را از این مقاله برداشته — دیگر پیشنهاد نمی‌شود`,
      };
    }
  }

  // B. somebody PUT the portal in and was reverted for it — including the bot itself.
  for (const rev of revertedAdds) {
    const d = sawPortal(rev);
    if (d && !d.before && d.after) {
      return {
        blocked: true, revid: rev.revid, timestamp: rev.timestamp, user: rev.user,
        detail: `افزودن پیوند درگاه «${portal}» در ویرایش ${rev.revid}` +
          `${rev.user ? ` به‌دست ${rev.user}` : ''} واگردانده شده — دیگر پیشنهاد نمی‌شود`,
      };
    }
  }

  // C. WE added this portal before and it is not in the article now. Whatever took it out —
  // a tool this function does not recognise, a summary in wording nobody anticipated, a
  // rewrite that dropped it — the outcome is the same: a human saw our link and it did not
  // survive. Re-adding it is exactly the loop that produced the talk-page complaint, so the
  // absence itself is the signal and no classification of the removing edit is needed.
  //
  // Safe because it is scoped to OUR OWN additions: the broad version of this test
  // («present once, absent now») has innocent causes, but "we put it there and it is gone"
  // has no innocent reading that justifies putting it back automatically.
  const current = contents.get(revs[0]?.revid ?? -1)
    ?? (await revisionContents(bot, [revs[0]!.revid])).get(revs[0]!.revid);
  if (current !== undefined && !hasPortal(current, portal, aliases)) {
    for (const rev of ourAdds) {
      const d = sawPortal(rev);
      if (d && !d.before && d.after) {
        return {
          blocked: true, revid: rev.revid, timestamp: rev.timestamp, user: rev.user,
          detail: `پیوند درگاه «${portal}» پیش‌تر در ویرایش ${rev.revid} افزوده شده بود و ` +
            `اکنون در مقاله نیست — دیگر پیشنهاد نمی‌شود`,
        };
      }
    }
  }

  return { blocked: false };
}
