/**
 * وظیفهٔ ۲۵ — merging the اندیس articles into one list per province.
 *
 *   npx tsx src/run.ts andis-merge --limit 5                    # dry run
 *   TARGET_PROVINCE=اردبیل npx tsx src/run.ts andis-merge
 *   npx tsx src/run.ts andis-merge --live --limit 20            # trial
 *
 * Executes [[ویکی‌پدیا:نظرخواهی برای حذف/اندیس‌های ایران]] (2018), approved as
 * وظیفه ۲۵ on ۱۳ دسامبر ۲۰۲۶. The decision logic is in `andis.ts` (pure,
 * offline-tested); this file is the wiring. See docs/task-25-andis-merge.md.
 *
 * ORDER OF WORK, AND WHY IT IS NOT NEGOTIABLE
 * -------------------------------------------
 * A province's LIST is created and verified before any of its articles is
 * redirected. A redirect written first would point at a page that does not exist,
 * and `{{تغییرمسیر به لنگر}}` would hide that behind a soft-redirect notice rather
 * than a red link. `getTargets` therefore returns the list page first and its
 * articles after, and `transform` refuses an article whose list is not yet live.
 *
 * ONE PROVINCE PER RUN. The task works a single province end to end and stops.
 * Interleaving provinces would make a half-built list the live target of real
 * redirects for hours.
 */
import type { Bot, BotTask } from '../../core.js';
import { checkWikitext } from '../../lib/gates.js';
import {
  anchorFor, fixZwnj, htmlText, list, listTitleFor, nameClash, navboxWith,
  normName, orphanFields, parse, redirect, resolveLinks, row, rowsByName,
  sameType, stripLinks, unresolvedLinks, COLUMNS, NAVBOX, NOTE_FIELDS,
  type Parsed,
} from './andis.js';

/** Provinces with their own category, in the order the task works them. */
export const PROVINCES = [
  'آذربایجان غربی', 'اردبیل', 'آذربایجان شرقی', 'خراسان جنوبی',
  'تهران', 'قم', 'زنجان', 'گلستان', 'گیلان', 'کرمانشاه',
  'کهگیلویه و بویراحمد', 'مازندران', 'خراسان رضوی', 'مرکزی', 'هرمزگان',
  'ایلام', 'همدان', 'کردستان', 'خوزستان', 'چهارمحال و بختیاری',
  'قزوین', 'فارس', 'لرستان', 'یزد', 'اصفهان', 'سمنان',
  'سیستان و بلوچستان', 'کرمان',
];

/**
 * Articles about operating mines that merely borrow the اندیس infobox. They are
 * real sourced articles — معدن مس سرچشمه runs to 1,662 words — and the نظرخواهی
 * was about the bot-created stubs. Named in the approved request as out of scope.
 */
const EXCLUDE = new Set([
  'معدن مس سرچشمه', 'معدن مس درآلو', 'معدن زغال‌سنگ همکار',
  'معدن زغال‌سنگ زمستان یورت آزادشهر',
]);

export const REPORT_PAGE = 'کاربر:MamouriBot/وظیفه ۲۵/گزارش';

/** What the scan found, keyed by title, for transform() and the report. */
const PLAN = new Map<string, { kind: 'list'; province: string; text: string }
                           | { kind: 'redirect'; province: string; parsed: Parsed }>();
const REFUSED: { title: string; why: string }[] = [];
/** Unmergeable leftovers in provinces the picker passed over, for the report. */
const SKIPPED: { title: string; why: string }[] = [];
const CLASHES: { title: string; names: string[] }[] = [];
let province = '';

const fa = (n: number) => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]);

async function categoryMembers(bot: Bot, category: string): Promise<string[]> {
  const out: string[] = [];
  let cont: string | undefined;
  do {
    const d = await bot.apiGet({
      action: 'query', list: 'categorymembers', cmtitle: category,
      cmnamespace: '0', cmlimit: '500', ...(cont ? { cmcontinue: cont } : {}),
    });
    for (const m of d.query?.categorymembers ?? []) out.push(m.title);
    cont = d.continue?.cmcontinue;
  } while (cont);
  return out;
}

/** {title: wikitext} for any number of titles, 50 to a request. */
async function contents(bot: Bot, titles: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < titles.length; i += 50) {
    const d = await bot.apiPost({
      action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main',
      titles: titles.slice(i, i + 50).join('|'),
    });
    for (const pg of d.query?.pages ?? []) {
      if (pg.missing) continue;
      const text = pg.revisions?.[0]?.slots?.main?.content;
      if (text !== undefined) out.set(pg.title, text);
    }
  }
  return out;
}

/**
 * Whether a province still holds an article this task can actually merge.
 *
 * The test has to match the merge loop's, not merely "is not a redirect": an
 * article with a different infobox is permanently unmergeable, and treating it as
 * work left parks the task on that province forever. See the picker in
 * getTargets() for what that cost.
 *
 * Deliberately not checked here: orphan fields and dead links. Those ARE work —
 * the answer is a LINK_MAP entry or a new column, and the report must keep naming
 * them — so a province holding only those should still be selected, reach the
 * merge loop, and refuse there where the reason is recorded.
 */
async function hasMergeableWork(bot: Bot, p: string): Promise<boolean> {
  const members = (await categoryMembers(bot, `رده:اندیس‌های استان ${p}`))
    .filter(t => !t.startsWith('الگو:') && !EXCLUDE.has(t));
  const texts = await contents(bot, members);
  const stuck: string[] = [];
  for (const [title, text] of texts) {
    const parsed = parse(text);
    if (parsed.isRedirect) continue;
    if (Object.keys(parsed.fields).length) return true;
    stuck.push(title);
  }
  // Passed over, so nothing else in this run will mention it. Carry it into the
  // report from here, or skipping quietly turns a visible stall into an invisible
  // one — the province drops off the task's radar with articles still unmerged.
  for (const title of stuck) {
    SKIPPED.push({ title, why: `جعبهٔ اطلاعات اندیس ندارد (استان ${p})` });
  }
  return false;
}

/** Persian-aware sort, so the table reads in alphabetical order. */
const collator = new Intl.Collator('fa');

/**
 * Of `titles`, the ones that exist and are not a disambiguation page.
 *
 * `resolveLinks` has a fixed answer for every dead target the survey found, but the
 * province being worked may hold one it did not, and a red link in a table cell raises
 * nothing at all. So each run re-checks every target its rows will carry.
 */
async function linkable(bot: Bot, titles: string[]): Promise<Set<string>> {
  const ok = new Set<string>();
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    const d = await bot.apiPost({
      action: 'query', prop: 'info|pageprops', ppprop: 'disambiguation',
      titles: batch.join('|'),
    });
    // `titles=` normalises, so map the API's title back to the one the row uses.
    const back = new Map<string, string>(batch.map(t => [t, t]));
    for (const n of d.query?.normalized ?? []) back.set(n.to, n.from);
    for (const pg of d.query?.pages ?? []) {
      if (pg.missing || pg.pageprops?.disambiguation !== undefined) continue;
      ok.add(back.get(pg.title) ?? pg.title);
    }
  }
  return ok;
}

/**
 * The `id=` attributes of a parsed page, decoded.
 *
 * MediaWiki escapes the underscore in an id as `&#95;`, so an anchor that IS
 * present reads `id="آنومالی&#95;اسدآباد"` in the HTML. Comparing against a literal
 * `_` reported every anchor as missing on the first زنجان dry run — a false
 * negative that would have blocked the whole task while the page was in fact fine.
 */
function anchorIds(html: string): Set<string> {
  const out = new Set<string>();
  for (const m of html.matchAll(/id="([^"]+)"/g)) {
    out.add(m[1].replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
                .replace(/&amp;/g, '&').replace(/&quot;/g, '"'));
  }
  return out;
}

/** A row name as MediaWiki renders it into an `id`: spaces become underscores. */
const anchorId = (name: string) => name.replace(/ /g, '_');





/**
 * The live list's rendered HTML, once the list really is live.
 *
 * An article's verify asks whether the anchor it is about to point at exists in the
 * saved list. The core prepares PREFETCH=8 titles AHEAD of the writer, so the first
 * eight articles of a province asked that question while the list was still queued
 * for its own write, read the pre-save page, and were refused for an anchor that
 * appeared seconds later. The refusal is sticky — the title goes to `deferred` —
 * so the province then reported «8 معوق، 0 پردازش» every hour forever. 8 of تهران's
 * 26 died that way and the 18 written immediately after did not: the shape of a
 * race, not of bad data. آذربایجان غربی's «لنگر … در فهرست زنده نیست» refusals were
 * the same thing.
 *
 * So this is a barrier, not a cache. It waits until the live wikitext IS the text
 * the plan is publishing, then renders that and holds the result for the rest of
 * the run — every article in the province verifies against the same page, so one
 * read is also all that is needed.
 */
const LIST_HTML = new Map<string, string>();

async function liveListHtml(bot: Bot, listTitle: string): Promise<string> {
  const held = LIST_HTML.get(listTitle);
  if (held !== undefined) return held;

  const plan = PLAN.get(listTitle);
  const want = plan?.kind === 'list' ? plan.text.trim() : '';
  // Up to ~2 minutes. If the list still has not landed, fall through and judge the
  // page as it stands rather than refusing outright: a list a human has edited since
  // the plan was built will never be byte-equal, and must not make the task refuse
  // the whole province. The anchor check below is the real verdict either way.
  for (let attempt = 0; want && attempt < 12; attempt++) {
    const r = await bot.apiGet({
      action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main',
      titles: listTitle, formatversion: '2',
    });
    const live: string = r.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content ?? '';
    if (live.trim() === want) break;
    await new Promise(r => setTimeout(r, 10_000));
  }

  const d = await bot.apiGet({
    action: 'parse', page: listTitle, prop: 'text', disablelimitreport: '1',
  });
  const html: string = d.parse?.text ?? '';
  if (html) LIST_HTML.set(listTitle, html);
  return html;
}

/** The fields a row undertakes to carry, and so the ones `verify` holds it to. */
const CARRIED = [...COLUMNS.map(c => c.param), ...NOTE_FIELDS];

/** All provinces in the navbox's reading order, which is alphabetical, not work order. */
const NAVBOX_ORDER = [...PROVINCES, 'خراسان شمالی'].sort((a, b) => collator.compare(a, b));

/**
 * Add this run's province to `{{اندیس‌های ایران}}`, once its list is really there.
 *
 * Reads the list back from the wiki first: in a dry run, and on a run that refused
 * the list, nothing was saved, and a navbox link to a page that does not exist is
 * the red link this whole step exists to avoid.
 */
async function addToNavbox(bot: Bot, dryRun: boolean): Promise<void> {
  if (!province) return;
  const listTitle = listTitleFor(province);
  const info = await bot.apiGet({ action: 'query', prop: 'info', titles: listTitle });
  if (info.query?.pages?.[0]?.missing !== undefined) {
    console.log(`  ناوبری به‌روز نشد: «${listTitle}» هنوز ساخته نشده`);
    return;
  }
  const cur = await bot.apiGet({
    action: 'query', prop: 'revisions', rvprop: 'content|ids|timestamp',
    rvslots: 'main', titles: NAVBOX,
  });
  const pg = cur.query.pages[0];
  const text: string = pg.revisions?.[0]?.slots?.main?.content ?? '';
  const next = navboxWith(text, province, NAVBOX_ORDER);
  if (next.trim() === text.trim()) return;
  if (dryRun) { console.log(`\n--- ${NAVBOX} (آزمایشی) ---\n${next}`); return; }
  await bot.edit(NAVBOX, next, `افزودن ${province} پس از ساخته‌شدن فهرستش`,
    pg.revisions[0].revid, pg.revisions[0].timestamp);
  console.log(`  ${NAVBOX}: ${province} افزوده شد`);
}

export const andisMergeTask: BotTask = {
  id: 'andis-merge',
  taskNumber: 25,
  createsMissing: true,
  summary: 'ادغام در فهرست اندیس‌های معدنی استان پیرو نظرخواهی',
  perPageSummary(title: string) {
    return PLAN.get(title)?.kind === 'list'
      ? 'ساخت فهرست اندیس‌های معدنی استان از مقاله‌های موجود'
      : undefined;
  },
  description:
    'ساخت فهرست اندیس‌های معدنی هر استان از داده‌های خودِ مقاله‌ها و تغییرمسیر هر مقاله '
    + 'به لنگر ردیف خودش در آن فهرست، پیرو نظرخواهی ۱۳۹۷.',

  async getTargets(bot: Bot): Promise<string[]> {
    PLAN.clear(); REFUSED.length = 0; CLASHES.length = 0; SKIPPED.length = 0;
    // runTask() calls getTargets() BEFORE the first write, so without this every
    // read below goes out anonymous at 200 req/min shared across the machine, and
    // a 400-article province trips HTTP 429 before a single edit.
    // lessons/api-and-permissions/gettargets-runs-before-login-reads-go-anonymous.md
    if (!bot.opts.dryRun) await bot.login();

    province = process.env.TARGET_PROVINCE?.trim() || '';
    if (!province) {
      // Pick the first province that still has articles this task CAN merge.
      //
      // "Not a redirect" is not the same question as "mergeable", and asking the
      // looser one stalls the whole task: مازندران's 32 articles were all merged
      // except اندیس آبلو, which carries {{جعبه اطلاعات معدن‌های ایران}} — a
      // different infobox — so parse() finds no اندیس fields and the merge loop
      // refuses it, every run. The picker kept choosing مازندران because the
      // article is not a redirect, getTargets returned [] because nothing was
      // mergeable, and the run exited 0 having done nothing. It repeated hourly
      // for a day: 24 clean runs, «۰ پردازش», no province after مازندران ever
      // looked at. A refusal here never reaches `deferred` either, since that is
      // recorded per target and this province produced no targets.
      //
      // So apply the same test the merge loop applies — an اندیس infobox with at
      // least one field — and a province whose leftovers can never be merged is
      // passed over instead of blocking the ones behind it. The leftovers are
      // still reported: mergeableTitles() names them, and they are the manual
      // review queue, not a reason to stop.
      for (const p of PROVINCES) {
        if (await hasMergeableWork(bot, p)) { province = p; break; }
      }
    }
    if (!province) { console.log('  هیچ استانی برای ادغام نماند'); return []; }
    if (!PROVINCES.includes(province)) throw new Error(`استان ناشناخته: ${province}`);
    console.log(`  استان: ${province}`);

    const members = (await categoryMembers(bot, `رده:اندیس‌های استان ${province}`))
      .filter(t => !t.startsWith('الگو:') && !EXCLUDE.has(t));
    const texts = await contents(bot, members);

    // Every link target the rows of this province could carry, checked once.
    const targets = new Set<string>();
    for (const text of texts.values()) {
      for (const v of Object.values(parse(text).fields)) {
        for (const m of v.matchAll(/\[\[([^\]|]+)/g)) targets.add(m[1].trim());
      }
    }
    const known = await linkable(bot, [...targets]);

    // Articles still to merge, and the rows for every entry the list must carry.
    const articles: string[] = [];
    const rows: { name: string; text: string }[] = [];
    for (const title of members) {
      const text = texts.get(title);
      if (text === undefined) { REFUSED.push({ title, why: 'صفحه خوانده نشد' }); continue; }
      const p = parse(text);
      if (p.isRedirect) continue;              // already merged in 2024
      if (!Object.keys(p.fields).length) {
        REFUSED.push({ title, why: 'جعبهٔ اطلاعات اندیس ندارد' });
        continue;
      }
      const orphans = orphanFields(p.fields);
      if (orphans.length) {
        // A populated field with nowhere to go is exactly the 2024 defect. Refuse
        // the article rather than drop the value.
        REFUSED.push({ title, why: `پارامتر بی‌جایگاه: ${orphans.join('، ')}` });
        continue;
      }
      const dead = unresolvedLinks(p.fields, known);
      if (dead.length) {
        // A link to a page that does not exist renders red and raises nothing.
        // Refuse rather than carry it into the list, and name it in the report so
        // the target can be created or added to LINK_MAP/UNLINK.
        REFUSED.push({ title, why: `پیوند به صفحهٔ ناموجود: ${dead.join('، ')}` });
        continue;
      }
      const clash = nameClash(title, p);
      if (clash) CLASHES.push({ title, names: clash });
      PLAN.set(title, { kind: 'redirect', province, parsed: p });
      articles.push(title);
      rows.push({ name: anchorFor(title), text: row(title, p) });
    }

    if (!articles.length) { console.log('  چیزی برای ادغام نماند'); return []; }

    // The list must carry a row for every article it will absorb, AND for every
    // article already redirected to it in 2024, or that redirect's anchor dies.
    const listTitle = listTitleFor(province);
    const existing = await contents(bot, [listTitle]);
    const already = [...texts.entries()]
      .filter(([, t]) => parse(t).isRedirect)
      .map(([t]) => anchorFor(t));
    const existingText = existing.get(listTitle) ?? '';
    const existingRows = rowsByName(existingText);
    for (const anchor of already) {
      if (rows.some(r => r.name === anchor)) continue;
      const found = existingRows.get(anchor);
      if (found) rows.push({ name: anchor, text: resolveLinks(found) });
      else REFUSED.push({ title: `اندیس ${anchor}`, why: 'تغییرمسیر ۲۰۲۴ است و ردیفش در فهرست پیدا نشد' });
    }

    rows.sort((a, b) => collator.compare(a.name, b.name));
    PLAN.set(listTitle, { kind: 'list', province, text: list(province, rows.map(r => r.text)) });

    console.log(`  ${fa(articles.length)} مقاله، ${fa(rows.length)} ردیف در فهرست`
      + `${CLASHES.length ? `، ${fa(CLASHES.length)} ناهمنامی` : ''}`
      + `${REFUSED.length ? `، ${fa(REFUSED.length)} کنارگذاشته` : ''}`);

    // The list FIRST, then the articles that point into it.
    return [listTitle, ...articles];
  },

  transform(text: string, title: string) {
    const plan = PLAN.get(title);
    if (!plan) return { text, changed: false, note: 'در برنامه نیست', manualReview: true };

    if (plan.kind === 'list') {
      if (text.trim() === plan.text.trim()) return { text, changed: false, note: 'فهرست به‌روز است' };
      const problems = checkWikitext(listTitleFor(plan.province), plan.text);
      if (problems.length) {
        REFUSED.push({ title, why: `دروازهٔ انتشار: ${problems.join('؛ ')}` });
        return { text, changed: false, note: 'دروازهٔ انتشار رد کرد', manualReview: true };
      }
      return { text: plan.text, changed: true };
    }

    // An article is only redirected once its list is live and carries its anchor;
    // verify() proves that against the saved page, before this edit is written.
    const out = redirect(title, listTitleFor(plan.province), plan.province);
    if (text.trim() === out.trim()) return { text, changed: false, note: 'از قبل تغییرمسیر است' };
    return { text: out, changed: true };
  },

  /**
   * The proof. For a list: it renders without error and every row's anchor is in
   * the HTML. For an article: the anchor it is about to point at EXISTS in the
   * live list, and the data the article carried is in that list's row.
   *
   * The second is the check that would have caught April 2024's seven dead
   * anchors, none of which raised anything.
   */
  async verify(bot: Bot, title: string, oldText: string, newText: string) {
    const plan = PLAN.get(title);
    if (!plan) return { ok: false, detail: 'در برنامه نیست' };

    if (plan.kind === 'list') {
      const d = await bot.apiPost({
        action: 'parse', title, text: newText, contentmodel: 'wikitext',
        prop: 'text', disablelimitreport: '1',
      });
      const html: string = d.parse?.text ?? '';
      // `class="` is part of every pattern: the bare class NAMES also appear in the
      // TemplateStyles stylesheet the parser inlines, so matching `cs1-visible-error`
      // alone reports an error on every page that merely loads the CS1 styles. It
      // did, on the first زنجان dry run. docs/BUILDING-A-TASK.md §6.
      for (const marker of ['scribunto-error', 'class="error', 'class="cs1-visible-error']) {
        if (html.includes(marker)) return { ok: false, detail: `خطای بازنمایی: ${marker}` };
      }
      const names = [...newText.matchAll(/\|\s*نام\s*=\s*([^\n|]+)/g)].map(m => m[1].trim());
      const ids = anchorIds(html);
      const missing = names.filter(n => !ids.has(anchorId(n)));
      if (missing.length) {
        return { ok: false, detail: `لنگر ساخته نشد برای: ${missing.slice(0, 5).join('، ')}` };
      }
      return { ok: true, detail: `${fa(names.length)} ردیف، همه با لنگر` };
    }

    // Read the LIVE list, not the plan: this is what the redirect will resolve against.
    const anchor = anchorFor(title);
    const listTitle = listTitleFor(plan.province);
    const html = await liveListHtml(bot, listTitle);
    if (!anchorIds(html).has(anchorId(anchor))) {
      return { ok: false, detail: `لنگر «${anchor}» در فهرست زنده نیست` };
    }
    // Every value the row UNDERTOOK to carry must be visible in the list. The set is
    // the columns plus the note fields, which is exactly what `orphanFields` lets
    // through: a field outside it — `روی‌نقشه=آری`, `فاصله تا نزدیک‌ترین روستا` — is
    // deliberately dropped as map furniture, and asserting on it refused all 20 of
    // زنجان's articles on the first live run for data no row ever promised.
    // Compare the way the ROW writes the value, not the raw field: the row unlinks
    // the map sheet, re-points a dead link, restores a missing ZWNJ, and sends
    // نوع ماده only when it differs from نوع اندیس. Comparing raw text against a
    // deliberately normalised cell reports a loss that did not happen — it refused
    // 12 of آذربایجان غربی's articles over «غیر فلزی» vs «غیرفلزی», a difference the
    // row itself introduced on purpose.
    // The rendered TEXT, with the tags taken out. Comparing against raw HTML cannot
    // match any value that contains a link: the row writes
    // «کائولینیت - هیدرو میکا - [[کبالت]]», the page renders
    // «کائولینیت - هیدرو میکا - <a href="/wiki/…">کبالت</a>», and the anchor tag sits
    // in the middle of the very string being searched for. گلیداغ was refused for a
    // value that was on the page, correct, and plainly visible to a reader.
    const rendered = normName(htmlText(html));
    const lost: string[] = [];
    for (const k of CARRIED) {
      const v = plan.parsed.fields[k];
      if (!v) continue;
      if (k === 'نوع ماده' && sameType(plan.parsed.fields)) continue;
      const plain = stripLinks(fixZwnj(resolveLinks(v))).trim();
      if (plain && !rendered.includes(normName(plain))) lost.push(`${k}=${plain}`);
    }
    if (lost.length) return { ok: false, detail: `در فهرست نیست: ${lost.slice(0, 4).join('، ')}` };
    return { ok: true, detail: `لنگر «${anchor}» و همهٔ مقدارها در فهرست هست` };
  },

  /**
   * Add the province to the navbox, then publish what the task refused.
   *
   * The navbox comes LAST on purpose: its link must not be published before the page
   * it points at exists, or every list in the family carries a red link to this one.
   */
  async report(bot: Bot, dryRun: boolean) {
    await addToNavbox(bot, dryRun);
    if (!REFUSED.length && !CLASHES.length && !SKIPPED.length) return;
    const lines = [`آخرین بررسی: استان ${province || '—'}.`, ''];
    const refused = [...REFUSED, ...SKIPPED];
    if (refused.length) {
      lines.push('== کنارگذاشته‌شده‌ها ==',
        'این مقاله‌ها ادغام نشدند و نیاز به بررسی انسانی دارند.', '',
        '{| class="wikitable sortable"', '! مقاله !! دلیل');
      for (const r of refused) lines.push('|-', `| [[${r.title}]] || ${r.why}`);
      lines.push('|}', '');
    }
    if (CLASHES.length) {
      lines.push('== ناهمنامی عنوان، جعبهٔ اطلاعات و لید ==',
        'ادغام انجام شد و لنگر از عنوان مقاله ساخته شد؛ نام‌های دیگر برای بازبینی:', '',
        '{| class="wikitable sortable"', '! مقاله !! نام‌ها');
      for (const c of CLASHES) {
        lines.push('|-', `| [[${c.title}]] || ${c.names.map(n => `<code>${n}</code>`).join(' / ')}`);
      }
      lines.push('|}', '');
    }
    const text = lines.join('\n');
    if (dryRun) { console.log(`\n--- ${REPORT_PAGE} ---\n${text}`); return; }
    const cur = await bot.apiGet({
      action: 'query', prop: 'revisions', rvprop: 'content|ids|timestamp',
      rvslots: 'main', titles: REPORT_PAGE,
    });
    const p = cur.query.pages[0];
    await bot.edit(REPORT_PAGE, text, 'به‌روزرسانی گزارش ادغام اندیس‌ها',
      p.missing ? 0 : p.revisions[0].revid, p.missing ? '' : p.revisions[0].timestamp,
      { allowCreate: true });
    console.log(`گزارش منتشر شد: ${REPORT_PAGE}`);
  },
};
