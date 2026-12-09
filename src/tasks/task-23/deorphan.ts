/**
 * وظیفهٔ ۲۳ — linking orphan articles, from evidence already in the wiki.
 *
 *   npx tsx src/run.ts deorphan --limit 20                       # dry run
 *   DEORPHAN_QUOTA='en=20,red=20,navbox=25,tag=20,mention=15' \
 *     npx tsx src/run.ts deorphan --live --as-me                 # the trial
 *
 * Five kinds of edit, each on the page that has to change (docs/task-23-deorphan.md):
 *
 *   en       a page with `[[:en:X|L]]` where X's fa article is an orphan → `[[fa|L]]`
 *   red      a page with a red link that is a near-miss spelling of an orphan (normalise.ts)
 *   navbox   a member article of an UNUSED navbox that lists an orphan, when the member's
 *            en article carries the navbox's en counterpart → `{{navbox}}` added
 *   tag      an article tagged {{یتیم}} that has a counting incoming link → tag removed
 *   mention  a prose mention a reviewer approved on the review page → linked
 *
 * getTargets does all the network work and leaves a plan per page; transform only applies
 * the plan; verify re-checks the plan against the live wiki and proves the edit changed
 * nothing a reader sees except where the plan said.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { type Bot, type BotTask } from '../../core.js';
import { checkWikitext } from '../../lib/gates.js';
import { gateDiff } from '../task-12/rewrite.js';
import { DELETION_RE } from '../task-24/attribution.js';
import { enBacklinkPairs, enLinkPairs, nearMissRedLinks, navboxes, orphans, type NavboxPlan, type Orphan } from './data.js';
import {
  categoryTemplates, contentRedLinks, countingLinks, enLinksTo, enTranscludes, hatnoteOnly,
  pageInfo, redLinkSources, render, templateAliases, texts,
} from './live.js';
import { canonicalTitle } from './normalise.js';
import * as review from './review.js';
import {
  addNavbox, findMention, linkMention, removeOrphanTag, retargetEnLinks, retargetRedLinks, skeleton,
} from './wikitext.js';

export type Kind = 'en' | 'red' | 'navbox' | 'tag' | 'mention';
const KINDS: Kind[] = ['en', 'red', 'navbox', 'tag', 'mention'];

export interface Plan {
  en: Map<string, string>;          // en title → fa orphan
  red: Map<string, string>;         // red title → fa orphan
  navbox: string[];                 // navbox names to add
  tag: boolean;
  mention: review.Row[];
  orphans: Set<string>;             // every orphan this edit links, for the summary and verify
  reviewRev?: number;               // review page revision the بله answers were read from
}
const emptyPlan = (): Plan => ({ en: new Map(), red: new Map(), navbox: [], tag: false, mention: [], orphans: new Set() });

const PLANS = new Map<string, Plan>();
const DECLINED: { kind: Kind | 'orphan'; page: string; why: string }[] = [];
let TAG_ALIASES = new Set<string>();
/** Each accepted navbox's own red links: the only red links a navbox edit may add. */
const NAVBOX_REDS = new Map<string, Set<string>>();
let NAVBOX_ALIASES = new Map<string, Set<string>>();
let ALL_NAVBOX_NAMES = new Set<string>();
let REVIEW: review.Row[] = [];
let FRESH_PROPOSALS: Omit<review.Row, 'id' | 'decision' | 'state' | 'added'>[] = [];
let REVIEW_LIVE_ROWS = 0;
let REVIEW_REV = 0;

/** test seams */
export const _seed = (page: string, p: Partial<Plan>) => PLANS.set(page, { ...emptyPlan(), ...p });
export const _setAliases = (tag: Set<string>, nav: Map<string, Set<string>>) => {
  TAG_ALIASES = tag; NAVBOX_ALIASES = nav; ALL_NAVBOX_NAMES = new Set([...nav.values()].flatMap(s => [...s]));
};
export const _reset = () => { PLANS.clear(); DECLINED.length = 0; };
export const _declined = () => DECLINED;

const stateDir = () => process.env.BOT_STATE_DIR ?? '.state';
const faDigits = (n: number | string) => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]);
const FA_MONTHS = ['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر'];
const todayFa = (d = new Date()) => `${faDigits(d.getUTCDate())} ${FA_MONTHS[d.getUTCMonth()]} ${faDigits(d.getUTCFullYear())}`;

/** `en=20,red=20,…` → per-kind caps. Unset: every kind, capped only by --limit. */
export function parseQuota(s: string | undefined): Map<Kind, number> | null {
  if (!s?.trim()) return null;
  const out = new Map<Kind, number>();
  for (const part of s.split(',')) {
    const [k, v] = part.split('=').map(x => x.trim());
    if (!KINDS.includes(k as Kind) || !/^\d+$/.test(v ?? '')) throw new Error(`DEORPHAN_QUOTA: «${part}» نامعتبر`);
    out.set(k as Kind, Number(v));
  }
  return out;
}

/** Deterministic shuffle, so a trial's sample can be reproduced and audited. */
export function shuffle<T>(xs: T[], seed: number): T[] {
  const a = xs.slice();
  let s = seed >>> 0 || 1;
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 2 ** 32; };
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** The replica's orphan list, cached for DEORPHAN_CACHE_HOURS (the query takes minutes). */
async function cachedOrphans(): Promise<Map<string, Orphan>> {
  const f = join(stateDir(), 'deorphan.orphans.json');
  const hours = Number(process.env.DEORPHAN_CACHE_HOURS ?? 20);
  if (existsSync(f)) {
    const c = JSON.parse(readFileSync(f, 'utf8'));
    if (Date.now() - c.at < hours * 3600_000 && Array.isArray(c.rows) && c.rows.length > 1000) {
      console.log(`  فهرست یتیم‌ها از نسخهٔ ذخیره (${faDigits(c.rows.length)}، ${new Date(c.at).toISOString()})`);
      return new Map(c.rows.map((r: Orphan) => [r.title, r]));
    }
  }
  const m = await orphans();
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify({ at: Date.now(), rows: [...m.values()] }));
  return m;
}

/**
 * Orphans the task will not link, whatever the evidence: in a deletion discussion, or created
 * in the last day (the creator may be linking it now). Checked live, for the few in play.
 */
async function blockedOrphans(bot: Bot, titles: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const txt = await texts(bot, titles);
  for (const t of titles) {
    const x = txt.get(t);
    if (x === undefined) { out.set(t, 'مقاله دیگر وجود ندارد'); continue; }
    if (DELETION_RE.test(x)) out.set(t, 'در حال بحث حذف');
  }
  for (const t of titles) {
    if (out.has(t)) continue;
    const d: any = await bot.apiGet({ action: 'query', titles: t, prop: 'revisions', rvdir: 'newer', rvlimit: '1', rvprop: 'timestamp' });
    const ts = d.query?.pages?.[0]?.revisions?.[0]?.timestamp;
    if (ts && Date.now() - Date.parse(ts) < 24 * 3600_000) out.set(t, 'کمتر از یک روز از ساخت مقاله گذشته');
  }
  return out;
}

const planFor = (page: string) => { const p = PLANS.get(page) ?? emptyPlan(); PLANS.set(page, p); return p; };
const isTemplateSubpage = (t: string) => /^الگو:.*\/(?:توضیحات|تمرین|آزمایشی|doc|sandbox|testcases)$/i.test(t);

// ───────────────────────────── the five planners ─────────────────────────────

async function planEn(bot: Bot, orph: Map<string, Orphan>, want: number, seed: number) {
  const pairs = await enLinkPairs(orph);
  console.log(`  الف) ${faDigits(pairs.length)} پیوند [[:en:…]] به ${faDigits(new Set(pairs.map(p => p.orphan)).size)} یتیم`);
  const byOrphan = new Map<string, typeof pairs>();
  for (const p of pairs) if (!isTemplateSubpage(p.src)) byOrphan.set(p.orphan, [...(byOrphan.get(p.orphan) ?? []), p]);
  const order = shuffle([...byOrphan.keys()], seed);
  let n = 0;
  for (let i = 0; i < order.length && n < want; i += 40) {
    const batch = order.slice(i, i + 40);
    const blocked = await blockedOrphans(bot, batch);
    // The fa page of each pair must still be the en page's fa article, not a dab page.
    const info = await pageInfo(bot, batch);
    for (const o of batch) {
      if (n >= want) break;
      if (blocked.has(o)) { DECLINED.push({ kind: 'en', page: o, why: blocked.get(o)! }); continue; }
      const inf = info.get(o);
      if (!inf?.exists || inf.redirect || inf.dab) { DECLINED.push({ kind: 'en', page: o, why: 'یتیم ابهام‌زدایی یا تغییرمسیر شده' }); continue; }
      // Templates first: one template edit reaches every article that uses it. At most 3
      // pages per orphan in one run — one is enough to de-orphan it.
      const ps = byOrphan.get(o)!.sort((a, b) => Number(b.src.startsWith('الگو:')) - Number(a.src.startsWith('الگو:'))).slice(0, 3);
      // The quota counts PAGES, the unit of an edit, so a trial of «20» is 20 edits.
      for (const p of ps) {
        if (n >= want) break;
        if (inf.en && canonicalTitle(inf.en) !== p.en) continue;    // fa's langlink moved since the replica read
        if (!PLANS.has(p.src)) n++;
        const pl = planFor(p.src);
        pl.en.set(p.en, o); pl.orphans.add(o);
      }
    }
  }
}

async function planRed(bot: Bot, orph: Map<string, Orphan>, want: number, seed: number) {
  const hits = await nearMissRedLinks(orph);
  for (const h of hits.filter(h => h.ambiguous)) {
    DECLINED.push({ kind: 'red', page: h.red, why: `بیش از یک مقاله با این نگارش: ${h.ambiguous!.join('، ')}` });
  }
  const good = hits.filter(h => !h.ambiguous);
  console.log(`  ب) ${faDigits(good.length)} پیوند سرخ با نگارش دیگری از نام یک یتیم`);
  const order = shuffle(good, seed);
  let n = 0;
  for (let i = 0; i < order.length && n < want; i += 40) {
    const batch = order.slice(i, i + 40);
    const blocked = await blockedOrphans(bot, [...new Set(batch.map(h => h.orphan))]);
    const info = await pageInfo(bot, batch.flatMap(h => [h.red, h.orphan]));
    for (const h of batch) {
      if (n >= want) break;
      if (blocked.has(h.orphan)) { DECLINED.push({ kind: 'red', page: h.orphan, why: blocked.get(h.orphan)! }); continue; }
      if (info.get(h.red)?.exists) continue;                         // created since the replica read: blue now
      const o = info.get(h.orphan);
      if (!o?.exists || o.redirect || o.dab) continue;
      const srcs = (await redLinkSources(bot, h.red, 10)).filter(s => !isTemplateSubpage(s));
      if (!srcs.length) continue;
      // When the red link has a ZWNJ where the orphan's title has a space, the link is
      // probably the better spelling and the article may deserve a rename («مردم‌شناسی
      // سیستان و بلوچستان» → «مردم شناسی …»). The link is still made — it is the same
      // subject — but the rename is listed for a person (renames need a person's decision).
      if (/\u200c/.test(h.red) && !/\u200c/.test(h.orphan) && h.red.replace(/\u200c/g, ' ') === h.orphan) {
        DECLINED.push({ kind: 'red', page: h.orphan, why: `شاید نام بهتر «${h.red}» باشد (انتقال نیازمند تصمیم ویرایشگر است)` });
      }
      // A spelling match is not a subject match: the trial dry run (۹ دسامبر ۲۰۲۶) sent a
      // red [[کریم دولتی]] about an official to the village «کریم‌دولتی». The link is
      // made only when en agrees: the source's en article links the orphan's en article.
      // No en on either side → listed for a person, never guessed.
      const srcInfo = await pageInfo(bot, srcs.slice(0, 5));
      const srcEn = srcs.slice(0, 5).map(s => [s, srcInfo.get(s)?.en ?? null] as const);
      const enYes = o.en ? await enLinksTo(bot, srcEn.flatMap(([, e]) => e ? [e] : []), o.en) : new Set<string>();
      for (const [s, se] of srcEn) {
        if (n >= want) break;
        if (!o.en || !se || !enYes.has(se)) {
          DECLINED.push({ kind: 'red', page: s, why: `پیوند سرخ «${h.red}» شاید همان «${h.orphan}» باشد؛ ویکی‌پدیای انگلیسی تأیید نمی‌کند` });
          continue;
        }
        if (!PLANS.has(s)) n++;
        const pl = planFor(s);
        pl.red.set(canonicalTitle(h.red), h.orphan); pl.orphans.add(h.orphan);
      }
    }
  }
}

async function planNavbox(bot: Bot, orph: Map<string, Orphan>, want: number, seed: number) {
  const { candidates: unused, saturated } = await navboxes(orph);
  for (const u of saturated) {
    DECLINED.push({ kind: 'navbox', page: `الگو:${u.name}`, why: `در بیشتر مقاله‌هایش به کار رفته ولی پیوندش به ${faDigits(u.orphans.length)} یتیم نمی‌رسد` });
  }
  console.log(`  پ) ${faDigits(unused.length)} جعبهٔ ناوبری کم‌استفاده با ${faDigits(new Set(unused.flatMap(u => u.orphans)).size)} یتیم`);
  const perBox = Number(process.env.DEORPHAN_NAVBOX_PER_BOX ?? 100);
  let n = 0;
  for (const nb of shuffle(unused, seed)) {
    if (n >= want) break;
    const res = await checkNavbox(bot, nb);
    if ('why' in res) { DECLINED.push({ kind: 'navbox', page: `الگو:${nb.name}`, why: res.why }); continue; }
    NAVBOX_ALIASES.set(nb.name, res.aliases);
    for (const a of res.aliases) ALL_NAVBOX_NAMES.add(a);
    let added = 0;
    for (const m of res.members) {
      if (n >= want || added >= perBox) break;
      const pl = planFor(m);
      pl.navbox.push(nb.name);
      for (const o of nb.orphans) pl.orphans.add(o);
      added++; n++;
    }
    for (const m of res.refused) DECLINED.push({ kind: 'navbox', page: m.page, why: `${nb.name}: ${m.why}` });
  }
}

/** A navbox's members that may receive it: the en counterpart says so, article by article. */
async function checkNavbox(bot: Bot, nb: NavboxPlan): Promise<{ why: string } | {
  members: string[]; refused: { page: string; why: string }[]; aliases: Set<string>;
}> {
  const tpl = `الگو:${nb.name}`;
  const [tInfo, tText] = [(await pageInfo(bot, [tpl])).get(tpl), (await texts(bot, [tpl])).get(tpl)];
  if (!tInfo?.exists || tText === undefined) return { why: 'الگو دیگر وجود ندارد' };
  if (!tInfo.en) return { why: 'الگو در ویکی‌داده به الگوی انگلیسی وصل نیست' };
  if (DELETION_RE.test(tText)) return { why: 'الگو در حال بحث حذف است' };
  const r = await render(bot, tpl);
  if (/class="(?:error|scribunto-error)/.test(r.html)) return { why: 'الگو خطا نمایش می‌دهد' };
  // A navbox brings its red links onto every page it is added to, and AGENTS.md says to
  // prefer no box over one full of red links. The first dry run (۹ دسامبر ۲۰۲۶) put seven
  // red links on each of 15 footballers from one squad box. Measured on 203 candidates the
  // same day: the median one is 73% red (bulk-imported shells, which is likely why nobody
  // uses them). At most NAVBOX_MAX_RED (10) red links, and at most a third of the box.
  const redList = contentRedLinks(r.html);
  const reds = new Set(redList).size;
  const blues = r.links.size;
  const maxRed = Number(process.env.NAVBOX_MAX_RED ?? 10);
  if (reds > maxRed || reds * 3 > reds + blues) return { why: `پیوندهای سرخ بسیار (${faDigits(reds)} سرخ، ${faDigits(blues)} آبی)` };
  NAVBOX_REDS.set(nb.name, new Set(redList));
  const aliases = await templateAliases(bot, [nb.name]);
  const info = await pageInfo(bot, nb.members);
  const refused: { page: string; why: string }[] = [];
  const cands: { fa: string; en: string }[] = [];
  for (const m of nb.members) {
    const i = info.get(m);
    if (!i?.exists || i.redirect || i.dab) continue;
    if (!i.en) { refused.push({ page: m, why: 'مقالهٔ انگلیسی ندارد' }); continue; }
    cands.push({ fa: i.title, en: i.en });
  }
  const yes = await enTranscludes(bot, cands.map(c => ({ article: c.en, template: tInfo.en! })));
  const members: string[] = [];
  for (const c of cands) {
    if (yes.has(`${c.en}\n${tInfo.en}`)) members.push(c.fa);
    else refused.push({ page: c.fa, why: 'مقالهٔ انگلیسی این جعبه را ندارد' });
  }
  // The box must reach at least one orphan through a member that gets it, or the edits do
  // not de-orphan anything (an orphan reached only by the box itself counts: it is a member).
  const reach = new Set(members);
  if (!nb.orphans.some(o => reach.has(o)) && !members.length) return { why: 'هیچ عضوی در انگلیسی این جعبه را ندارد' };
  return { members, refused, aliases };
}

async function planTags(bot: Bot, want: number, seed: number) {
  const tagged: string[] = [];
  let cont: Record<string, string> = {};
  for (;;) {
    const d: any = await bot.apiGet({
      action: 'query', list: 'categorymembers', cmtitle: 'رده:همه مقاله‌های یتیم', cmnamespace: '0', cmlimit: 'max', ...cont,
    });
    tagged.push(...(d.query?.categorymembers ?? []).map((m: any) => m.title));
    if (!d.continue) break;
    cont = d.continue;
  }
  if (!tagged.length) throw new Error('ردهٔ «همه مقاله‌های یتیم» خالی برگشت؛ بدون شاهد مثبت پذیرفته نمی‌شود');
  console.log(`  ت) ${faDigits(tagged.length)} مقالهٔ دارای الگوی یتیم`);
  const hatnotes = new Set([...await categoryTemplates(bot, 'رده:الگو:سرنویس'), 'برای', 'سرنویس', 'اصلی', 'تغییرمسیر']
    .map(canonicalTitle));
  const hatAliases = await templateAliases(bot, [...hatnotes]);
  let n = 0;
  for (const t of shuffle(tagged, seed)) {
    if (n >= want) break;
    const { sources, redirects } = await countingLinks(bot, t, 8);
    if (!sources.length) continue;                                   // still an orphan: the tag is right
    const names = new Set([t, ...redirects].map(canonicalTitle));
    const srcText = await texts(bot, sources);
    const real = sources.filter(s => { const x = srcText.get(s); return x !== undefined && !hatnoteOnly(x, names, hatAliases); });
    if (!real.length) { DECLINED.push({ kind: 'tag', page: t, why: 'تنها پیوند ورودی در سرنویس است' }); continue; }
    planFor(t).tag = true;
    n++;
  }
}

async function planMentions(bot: Bot, orph: Map<string, Orphan>, propose: number, seed: number, apply: number) {
  REVIEW = review.loadStore();
  const d: any = await bot.apiGet({ action: 'query', prop: 'revisions', titles: review.REVIEW_PAGE, rvprop: 'content|ids', rvslots: 'main' });
  const pg = d.query?.pages?.[0];
  const live = pg?.revisions?.[0]?.slots?.main?.content ?? '';
  REVIEW_REV = pg?.revisions?.[0]?.revid ?? 0;
  const decisions = review.readDecisions(live);
  REVIEW_LIVE_ROWS = decisions.size;
  if (decisions.size && !REVIEW.length) {
    throw new Error('صفحهٔ بازبینی سطر دارد ولی نسخهٔ ذخیرهٔ آن پیدا نشد؛ برای از دست نرفتن پاسخ‌ها اجرا متوقف شد');
  }
  REVIEW = review.mergeDecisions(REVIEW, decisions);
  const yes = review.approved(REVIEW);
  console.log(`  ث) صفحهٔ بازبینی: ${faDigits(yes.length)} «بله» برای اعمال، ${faDigits(REVIEW.filter(r => r.decision === 'no').length)} «نه»`);
  for (const r of yes.slice(0, apply)) {
    const pl = planFor(r.source);
    pl.mention.push(r); pl.orphans.add(r.orphan); pl.reviewRev = REVIEW_REV;
  }

  // New proposals: orphans with an en article, whose en backlinks have fa articles that
  // mention the orphan's name. Never the same pair twice; never a rejected pair.
  FRESH_PROPOSALS = [];
  if (propose <= 0) return;
  const known = new Set(REVIEW.map(r => r.id));
  const order = shuffle([...orph.values()].filter(o => o.en), seed);
  const BATCH = 200;
  for (let i = 0; i < order.length && FRESH_PROPOSALS.length < propose; i += BATCH) {
    const batch = order.slice(i, i + BATCH);
    // The en side, from the replica: which en articles link each orphan's en article, and
    // their fa counterparts. Then only pairs with a fa source article are read at all.
    const pairs = await enBacklinkPairs(batch.map(o => o.en!));
    const byEn = new Map<string, { enSource: string; faSource: string }[]>();
    for (const p of pairs) byEn.set(canonicalTitle(p.enOrphan), [...(byEn.get(canonicalTitle(p.enOrphan)) ?? []), p]);
    const cand = batch.filter(o => byEn.has(canonicalTitle(o.en!)));
    if (!cand.length) continue;
    // A disambiguator-free base name is only offered when it is NOT itself an article:
    // «ویروس (مجموعه تلویزیونی)» must never claim the word «ویروس».
    const bases = cand.map(o => o.title.replace(/\s*\([^)]*\)$/, '')).filter((b, j) => b !== cand[j].title);
    const baseInfo = await pageInfo(bot, bases);
    const want = new Map<string, { o: Orphan; names: string[]; srcs: { enSource: string; faSource: string }[] }>();
    for (const o of cand) {
      const names = [o.title];
      const base = o.title.replace(/\s*\([^)]*\)$/, '');
      if (base !== o.title && !baseInfo.get(base)?.exists) names.push(base);
      const srcs = byEn.get(canonicalTitle(o.en!))!.filter(s => s.faSource !== o.title).slice(0, 15);
      if (srcs.length) want.set(o.title, { o, names, srcs });
    }
    // Cheap text check first, on all sources at once; expensive per-orphan checks only for hits.
    const allSrc = [...new Set([...want.values()].flatMap(w => w.srcs.map(s => s.faSource)))];
    const srcText = await texts(bot, allSrc);
    const hits: { w: { o: Orphan; names: string[] }; enSource: string; faSource: string; m: NonNullable<ReturnType<typeof findMention>> }[] = [];
    for (const w of want.values()) {
      let per = 0;
      for (const s of w.srcs) {
        if (per >= 3) break;
        const x = srcText.get(s.faSource);
        // A name that is part of the source's own title names the source's subject, not
        // the orphan: «بوتزاریس» in «مارکوس بوتزاریس» is the man, not the metro station
        // (dry run, ۹ دسامبر ۲۰۲۶).
        const names = w.names.filter(n => !s.faSource.includes(n));
        const m = x && names.length ? findMention(x, names) : null;
        if (!m || known.has(review.rowId(w.o.title, s.faSource))) continue;
        hits.push({ w, ...s, m }); per++;
      }
    }
    if (!hits.length) continue;
    const blocked = await blockedOrphans(bot, [...new Set(hits.map(h => h.w.o.title))]);
    const srcInfo = await pageInfo(bot, [...new Set(hits.map(h => h.faSource))]);
    for (const h of hits) {
      if (FRESH_PROPOSALS.length >= propose) break;
      if (blocked.has(h.w.o.title)) continue;
      const si = srcInfo.get(h.faSource);
      if (!si?.exists || si.redirect || si.dab) continue;
      FRESH_PROPOSALS.push({
        orphan: h.w.o.title, source: si.title, name: h.m.name, context: h.m.context,
        enSource: h.enSource, enOrphan: h.w.o.en!,
      });
      known.add(review.rowId(h.w.o.title, si.title));
    }
  }
  console.log(`     ${faDigits(FRESH_PROPOSALS.length)} پیشنهاد تازه برای صفحهٔ بازبینی`);
}

// ───────────────────────────── applying a plan ─────────────────────────────

export function applyPlan(text: string, plan: Plan): { text: string; changed: boolean; notes: string[] } {
  let out = text;
  const notes: string[] = [];
  if (plan.en.size) {
    const r = retargetEnLinks(out, plan.en);
    out = r.text;
    for (const d of r.declined) notes.push(`${d.why}: ${d.at}`);
  }
  if (plan.red.size) {
    const r = retargetRedLinks(out, plan.red);
    out = r.text;
    for (const d of r.declined) notes.push(`${d.why}: ${d.at}`);
  }
  for (const nb of plan.navbox) {
    const r = addNavbox(out, nb, NAVBOX_ALIASES.get(nb) ?? new Set([canonicalTitle(nb)]));
    if ('text' in r) out = r.text; else notes.push(`${nb}: ${r.why}`);
  }
  for (const row of plan.mention) {
    // The sentence must be exactly as the reviewer saw it.
    const at = out.indexOf(row.context);
    if (at < 0) { notes.push(`جملهٔ «${row.name}» تغییر کرده`); row.state = 'stale'; continue; }
    const m = findMention(out, [row.name]);
    if (!m || m.at < at || m.at >= at + row.context.length) { notes.push(`نخستین «${row.name}» دیگر در همان جمله نیست`); row.state = 'stale'; continue; }
    out = linkMention(out, m, row.orphan);
  }
  if (plan.tag) {
    const r = removeOrphanTag(out, TAG_ALIASES);
    if ('text' in r) out = r.text; else notes.push(r.why);
  }
  return { text: out, changed: out !== text, notes };
}

function summaryFor(plan: Plan): string {
  const parts: string[] = [];
  const list = (xs: string[]) => {
    const shown = xs.slice(0, 2).map(x => `[[${x}]]`).join('، ');
    return xs.length > 2 ? `${shown} و ${faDigits(xs.length - 2)} مورد دیگر` : shown;
  };
  if (plan.en.size) parts.push(`پیوند به مقالهٔ فارسی به‌جای ویکی‌پدیای انگلیسی: ${list([...new Set(plan.en.values())])}`);
  if (plan.red.size) parts.push(`اصلاح نگارش پیوند به ${list([...new Set(plan.red.values())])}`);
  if (plan.navbox.length) parts.push(`افزودن جعبهٔ ناوبری ${plan.navbox.map(n => `{{${n}}}`).join('، ')}`);
  if (plan.mention.length) {
    parts.push(`پیوند به ${list(plan.mention.map(r => r.orphan))}`
      + (plan.reviewRev ? ` (تأییدشده در [[ویژه:پیوند ثابت/${plan.reviewRev}|بازبینی]])` : ''));
  }
  if (plan.tag) parts.push('برداشتن الگوی یتیم: مقاله اکنون پیوند ورودی دارد');
  return parts.join('؛ ');
}

export const deorphanTask: BotTask = {
  id: 'deorphan',
  taskNumber: 23,
  summary: 'پیوند به مقالهٔ یتیم',
  description: 'پیوند دادن به مقاله‌های یتیم تنها بر پایهٔ شواهدی که در خود ویکی‌پدیا هست، '
    + 'و برداشتن الگوی یتیم از مقاله‌هایی که دیگر یتیم نیستند.',
  // A page's plan is rebuilt from live evidence each run; the checkpoint would only hide a
  // page whose second orphan link appeared after its first edit.
  ignoreCheckpoint: true,

  async getTargets(bot: Bot): Promise<string[]> {
    PLANS.clear(); DECLINED.length = 0; NAVBOX_ALIASES = new Map(); ALL_NAVBOX_NAMES = new Set();
    TAG_ALIASES = await templateAliases(bot, ['یتیم']);
    if (!TAG_ALIASES.has('یتیم') || TAG_ALIASES.size < 2) throw new Error(`نام‌های الگوی یتیم خوانده نشد: ${[...TAG_ALIASES]}`);
    const quota = parseQuota(process.env.DEORPHAN_QUOTA);
    const seed = Number(process.env.DEORPHAN_SEED ?? Date.now() % 1e9);
    console.log(`  بذر نمونه‌گیری: ${seed}`);
    // Without a quota, --limit is shared: approved answers first (a person is waiting on
    // them), then the rest split evenly. The runner's own --limit still caps total edits.
    const limit = bot.opts.limit || 1000;
    const share = Math.max(1, Math.ceil(limit / 4));
    const cap = (k: Kind) => quota ? (quota.get(k) ?? 0) : k === 'mention' ? limit : share;

    const needOrphans = KINDS.some(k => k !== 'tag' && cap(k) > 0);
    const orph = needOrphans ? await cachedOrphans() : new Map<string, Orphan>();
    if (needOrphans) console.log(`  ${faDigits(orph.size)} مقالهٔ یتیم در پایگاه‌دادهٔ ویکی`);

    if (cap('en') > 0) await planEn(bot, orph, cap('en'), seed);
    if (cap('red') > 0) await planRed(bot, orph, cap('red'), seed + 1);
    if (cap('navbox') > 0) await planNavbox(bot, orph, cap('navbox'), seed + 2);
    if (cap('tag') > 0) await planTags(bot, cap('tag'), seed + 3);
    const propose = Number(process.env.DEORPHAN_PROPOSE ?? (quota ? 0 : 50));
    if (cap('mention') > 0 || propose > 0) await planMentions(bot, orph, propose, seed + 4, cap('mention'));

    const targets = shuffle([...PLANS.keys()], seed + 5);
    console.log(`  ${faDigits(targets.length)} صفحه برای ویرایش، ${faDigits(DECLINED.length)} مورد کنار گذاشته شد`);
    return targets;
  },

  perPageSummary(title: string) {
    const p = PLANS.get(title);
    return p ? summaryFor(p) : undefined;
  },

  transform(text: string, title: string) {
    const plan = PLANS.get(title);
    if (!plan) return { text, changed: false, note: 'برنامه‌ای برای این صفحه نیست', manualReview: true };
    if (DELETION_RE.test(text)) return { text, changed: false, note: 'صفحه در حال بحث حذف است' };
    const r = applyPlan(text, plan);
    const kind: Kind = plan.tag ? 'tag' : plan.mention.length ? 'mention' : plan.navbox.length ? 'navbox' : plan.red.size ? 'red' : 'en';
    if (!r.changed) {
      // Usually the replica's link comes from a template the page calls, not from its own
      // wikitext; the template is planned separately. Recorded so the report shows it.
      const why = r.notes.join(' | ') || 'پیوند در متن خود صفحه نیست (از الگو می‌آید)';
      DECLINED.push({ kind, page: title, why });
      return { text, changed: false, note: why };
    }
    const { introduced } = gateDiff(title, text, r.text);
    if (introduced.length) {
      DECLINED.push({ kind, page: title, why: `دروازهٔ انتشار: ${introduced.map(s => s.split(':')[0]).join('، ')}` });
      return { text, changed: false, note: `دروازه: ${introduced.join(' | ')}`, manualReview: true };
    }
    return { text: r.text, changed: true, note: [...plan.orphans].slice(0, 3).join('، ') };
  },

  /**
   * The risk is a WRONG BLUE LINK, which raises no error anywhere
   * (lessons/hafez-scholarly/wrong-wikilink-target-corpus-sweep.md). So:
   *   1. what a reader sees is unchanged except for link targets, the tag and the navbox
   *   2. the plan, applied again to the old text, gives exactly the new text
   *   3. every orphan the plan links is still a real article (not a dab, not a redirect)
   *      and now appears in the rendered page's links; content red links do not go up
   *   4. a mention is linked only while its orphan is still an orphan, and a tag is removed
   *      only while the article still has a counting incoming link
   */
  async verify(bot: Bot, title: string, oldText: string, newText: string) {
    const plan = PLANS.get(title);
    if (!plan) return { ok: false, detail: 'برنامه‌ای نیست' };
    const sk = { tagAliases: TAG_ALIASES, navboxes: ALL_NAVBOX_NAMES };
    if (skeleton(oldText, sk) !== skeleton(newText, sk)) return { ok: false, detail: 'متنی جز پیوندها، الگوی یتیم یا جعبهٔ ناوبری تغییر کرد' };
    if (applyPlan(oldText, plan).text !== newText) return { ok: false, detail: 'بازسازی ویرایش از متن پیشین همان نتیجه را نداد' };

    const linked = [...new Set([...plan.en.values(), ...plan.red.values(), ...plan.mention.map(r => r.orphan)])];
    if (linked.length) {
      const info = await pageInfo(bot, linked);
      for (const o of linked) {
        const i = info.get(o);
        if (!i?.exists || i.redirect || i.dab) return { ok: false, detail: `«${o}» دیگر مقالهٔ معمولی نیست` };
      }
    }
    for (const r of plan.mention) {
      const { sources } = await countingLinks(bot, r.orphan, 1);
      if (sources.length) return { ok: false, detail: `«${r.orphan}» در این فاصله پیوند گرفته است` };
    }
    if (plan.tag) {
      const { sources } = await countingLinks(bot, title, 1);
      if (!sources.length) return { ok: false, detail: 'مقاله هنوز یتیم است' };
    }
    if (linked.length || plan.navbox.length) {
      const [before, after] = [await render(bot, title), await render(bot, title, newText)];
      const rb = new Set(contentRedLinks(before.html));
      const expected = new Set(plan.navbox.flatMap(n => [...(NAVBOX_REDS.get(n) ?? [])]));
      const fresh = [...new Set(contentRedLinks(after.html))].filter(r => !rb.has(r) && !expected.has(r));
      if (fresh.length) {
        return { ok: false, detail: `پیوند سرخ افزود: ${fresh.slice(0, 4).map(r => decodeURIComponent(r).replace(/_/g, ' ')).join('، ')}` };
      }
      const missing = linked.filter(o => !after.links.has(canonicalTitle(o)));
      if (missing.length) return { ok: false, detail: `پیوند به ${missing.join('، ')} در صفحهٔ نمایش‌یافته نیست` };
      if (plan.navbox.length) {
        const reached = [...plan.orphans].filter(o => after.links.has(canonicalTitle(o)) || canonicalTitle(o) === canonicalTitle(title));
        if (!reached.length) return { ok: false, detail: 'جعبهٔ ناوبری به هیچ یتیمی پیوند نداد' };
      }
    }
    for (const r of plan.mention) r.state = 'applied';
    return { ok: true, detail: [...plan.orphans].slice(0, 3).join('، ') };
  },

  async report(bot: Bot, dryRun: boolean) {
    await publishReview(bot, dryRun);
    await publishDeclined(bot, dryRun);
  },
};

async function publishReview(bot: Bot, dryRun: boolean) {
  const rows = review.addRows(REVIEW, FRESH_PROPOSALS);
  if (!rows.length && !REVIEW_LIVE_ROWS) return;
  const text = review.renderPage(rows, todayFa());
  const problems = checkWikitext(review.REVIEW_PAGE, text);
  if (problems.length) { console.log(`صفحهٔ بازبینی منتشر نشد، دروازه: ${problems.join(' | ')}`); return; }
  if (dryRun) {
    const f = join(stateDir(), 'deorphan.review.dry.wiki');
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, text);
    console.log(`\nصفحهٔ بازبینی (آزمایشی، ${rows.length} سطر) در ${f}`);
    return;
  }
  review.saveStore(rows);
  if (bot.opts.identity === 'human' && process.env.DEORPHAN_PUBLISH_REVIEW !== '1') {
    const f = join(stateDir(), 'deorphan.review.wiki');
    writeFileSync(f, text);
    console.log(`صفحهٔ بازبینی در ${f} نوشته شد (اجرای دستی؛ DEORPHAN_PUBLISH_REVIEW=1 برای انتشار)`);
    return;
  }
  const t = await bot.apiGet({ action: 'query', titles: review.ROW_TEMPLATE_PAGE, prop: 'info' });
  if (t.query.pages[0].missing) {
    await bot.edit(review.ROW_TEMPLATE_PAGE, review.ROW_TEMPLATE, 'الگوی سطر صفحهٔ بازبینی پیوندها', 0, '', { allowCreate: true });
  }
  const cur = await bot.apiGet({ action: 'query', prop: 'revisions', titles: review.REVIEW_PAGE, rvprop: 'content|ids|timestamp', rvslots: 'main' });
  const p = cur.query.pages[0];
  if (!p.missing && p.revisions[0].slots.main.content === text) return;
  // An answer given between our read and this write would be lost by the rewrite.
  if (!p.missing && p.revisions[0].revid !== REVIEW_REV && REVIEW_REV) {
    console.log('صفحهٔ بازبینی در این فاصله ویرایش شده؛ بازنویسی به اجرای بعد موکول شد');
    return;
  }
  await bot.edit(review.REVIEW_PAGE, text, 'به‌روزرسانی پیوندهای پیشنهادی نیازمند بازبینی',
    p.missing ? 0 : p.revisions[0].revid, p.missing ? '' : p.revisions[0].timestamp, { allowCreate: true });
}

export const REPORT_PAGE = 'کاربر:MamouriBot/وظیفه ۲۳/گزارش';
const KIND_FA: Record<string, string> = {
  en: 'پیوند به ویکی‌پدیای انگلیسی', red: 'پیوند سرخ هم‌نام', navbox: 'جعبهٔ ناوبری', tag: 'الگوی یتیم', mention: 'نام در متن', orphan: 'مقالهٔ یتیم',
};

async function publishDeclined(bot: Bot, dryRun: boolean) {
  if (!DECLINED.length) return;
  const out = [
    'مواردی که ربات برای پیوند دادن به مقاله‌های یتیم بررسی کرد ولی به دلیلی که در هر سطر آمده کنار گذاشت. '
      + 'هر کدام را می‌توان دستی بررسی کرد.',
    '', `آخرین به‌روزرسانی: ${todayFa()}`, '',
  ];
  const byKind = new Map<string, typeof DECLINED>();
  for (const d of DECLINED) byKind.set(d.kind, [...(byKind.get(d.kind) ?? []), d]);
  for (const [k, rows] of byKind) {
    out.push(`== ${KIND_FA[k] ?? k} (${faDigits(rows.length)}) ==`);
    for (const r of rows.slice(0, 300)) out.push(`# [[${r.page.startsWith('الگو:') ? ':' : ''}${r.page}]]: ${r.why}`);
    if (rows.length > 300) out.push(`(${faDigits(rows.length - 300)} مورد دیگر)`);
    out.push('');
  }
  const text = out.join('\n');
  const f = join(stateDir(), 'deorphan.report.wiki');
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, text);
  if (dryRun || bot.opts.identity === 'human') { console.log(`گزارش موارد کنارگذاشته در ${f}`); return; }
  const problems = checkWikitext(REPORT_PAGE, text);
  if (problems.length) { console.log(`گزارش منتشر نشد، دروازه: ${problems.join(' | ')}`); return; }
  const cur = await bot.apiGet({ action: 'query', prop: 'revisions', titles: REPORT_PAGE, rvprop: 'ids|timestamp', rvslots: 'main' });
  const p = cur.query.pages[0];
  await bot.edit(REPORT_PAGE, text, 'به‌روزرسانی موارد کنارگذاشته',
    p.missing ? 0 : p.revisions[0].revid, p.missing ? '' : p.revisions[0].timestamp, { allowCreate: true });
}
