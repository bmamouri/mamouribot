/**
 * وظیفهٔ ۲۴ — افزودن یادداشت «صفحه ترجمه‌شده» به صفحهٔ بحث مقاله‌های ترجمه‌شده.
 *
 * ~505,000 fa articles (45% of the encyclopedia) carry a `* {{یادکرد-ویکی}}` bullet
 * under «منابع»: «مشارکت‌کنندگان ویکی‌پدیا. «X». در دانشنامهٔ ویکی‌پدیای انگلیسی…».
 * That bullet is the only record that the text was translated from another Wikipedia,
 * and it is in the WRONG PLACE: it poses as a source, while CC BY-SA attribution
 * belongs on the talk page as {{صفحه ترجمه‌شده}}.
 *
 * In a 175-article random sample of «رده:مقاله‌های دارای الگوی یادکرد-ویکی», ZERO had
 * the talk-page notice. The licence record for half the encyclopedia rests on a
 * bullet that any cleanup pass would delete.
 *
 * WHAT THIS TASK DOES, and only this: creates (or prepends to) the TALK page with
 *   {{صفحه ترجمه‌شده|<lang>|<source title>|نسخه=<oldid>}}
 * It never edits an article. Nothing readers see changes.
 *
 * WHAT IT DELIBERATELY DOES NOT DO: remove the یادکرد-ویکی bullet. 54% of these
 * articles have no other source, so removing it would leave ~270,000 articles
 * unsourced and need {{بدون منبع}} — a change to a quarter of the encyclopedia's
 * sourcing, which needs a نظرخواهی, not a bot approval. The 2015 discussion
 * «نظرخواهی برای حذف/الگو:یادکرد ویکی‌پدیا» kept these templates on purpose.
 *
 * ONLY THE BULLET SHAPE COUNTS. `* {{یادکرد-ویکی}}` under «منابع» means «this article
 * is a translation». An inline `<ref>{{یادکرد-ویکی}}</ref>` mid-sentence may be citing
 * a wiki for one fact, which does not make the article a translation; 26% of the
 * sample was that shape. Those are reported, never stamped — the banner asserts
 * authorship history, and a false one is worse than none.
 *
 * TARGET vs EDITED PAGE. getTargets returns TALK titles, because the talk page is
 * what gets written; the article is read in getTargets and the plan is cached by talk
 * title, so transform() needs no network. `createsMissing` is on: almost every one of
 * these talk pages does not exist yet.
 */
import { existsSync, readFileSync } from 'node:fs';
import { type Bot, type BotTask } from '../../core.js';
import { checkWikitext } from '../../lib/gates.js';
import { gateDiff } from '../task-12/rewrite.js';
import {
  DELETION_RE, HAS_NOTICE, LANG_FA, YKW_RE, addNotice, decide, notice,
} from './attribution.js';

export const CAT = 'رده:مقاله‌های دارای الگوی یادکرد-ویکی';
export const REPORT_PAGE = 'کاربر:MamouriBot/وظیفه ۲۴/گزارش';

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
export const faDigits = (n: number | string) => String(n).replace(/\d/g, d => FA_DIGITS[+d]);
const FA_MONTHS = ['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن',
  'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر'];
export function todayFa(now = new Date()): string {
  return `${faDigits(now.getUTCDate())} ${FA_MONTHS[now.getUTCMonth()]} ${faDigits(now.getUTCFullYear())}`;
}

type Plan = { article: string; lang: string; src: string; oldid: string | null };
/** talk title → what to write. Filled by getTargets, read by transform. */
const plans = new Map<string, Plan>();
type Skip = { article: string; why: string };
const skipped: Skip[] = [];

/** test seams */
export const _seed = (talk: string, p: Plan) => plans.set(talk, p);
export const _reset = () => { plans.clear(); skipped.length = 0; };
export const _skips = () => skipped;

const talkOf = (article: string) => `بحث:${article}`;

/**
 * TALK titles already in this task's checkpoint (done, deferred or recently clean).
 *
 * Read during enumeration, not just by the runner. `categorymembers` returns the same
 * first page of a 505,000-member category every time, so without this the capped run
 * collects the identical head of the list, the runner's `isParked` filter removes all of
 * it, and the job reports «هدف‌ها: 0 … پردازش=0» forever — exit 0, empty stderr, nothing
 * in recent changes. That wedged this task after its first 157 edits, and wedged وظیفهٔ ۳
 * for nine days before it; see the note on markClean() in lib/checkpoint.ts and
 * TARGET_FILE_SKIP_SEEN in task-12.
 */
function seenTalkTitles(): Set<string> {
  const path = `${process.env.BOT_STATE_DIR ?? '.state'}/translation-notice.json`;
  if (!existsSync(path)) return new Set();
  try {
    const d = JSON.parse(readFileSync(path, 'utf8'));
    return new Set([...Object.keys(d.done ?? {}), ...Object.keys(d.deferred ?? {}),
      ...Object.keys(d.clean ?? {})]);
  } catch { return new Set(); }
}

/**
 * Walk the category, skipping articles whose talk page this task has already settled.
 *
 * `want` counts only the articles kept, so a capped run still gets a full batch however
 * deep into the category the frontier has moved. Paging past the settled head costs one
 * request per 500 titles and no page reads, which is the cheap half of enumeration.
 */
export async function candidates(bot: Bot, want: number): Promise<string[]> {
  const seen = seenTalkTitles();
  const out: string[] = [];
  let cont: string | undefined;
  let scanned = 0;
  do {
    const d: any = await bot.apiGet({
      action: 'query', list: 'categorymembers', cmtitle: CAT,
      cmnamespace: '0', cmlimit: '500', ...(cont ? { cmcontinue: cont } : {}),
    });
    for (const m of d.query?.categorymembers ?? []) {
      scanned++;
      if (!seen.has(talkOf(m.title))) out.push(m.title);
    }
    cont = d.continue?.cmcontinue;
  } while (cont && out.length < want);
  if (seen.size) {
    console.log(`  ${faDigits(scanned)} عضو رده پیموده شد؛ `
      + `${faDigits(scanned - out.length)} مورد پیش‌تر رسیدگی شده بود`);
  }
  return out.slice(0, want);
}

/** Batched read of up to 50 titles' wikitext. */
async function contents(bot: Bot, titles: string[]): Promise<Map<string, string | null>> {
  const got = new Map<string, string | null>();
  for (let i = 0; i < titles.length; i += 50) {
    const d: any = await bot.apiGet({
      action: 'query', titles: titles.slice(i, i + 50).join('|'),
      prop: 'revisions', rvprop: 'content', rvslots: 'main',
    });
    for (const p of d.query?.pages ?? []) {
      got.set(p.title, p.missing || !p.revisions ? null : p.revisions[0].slots.main.content);
    }
    // Normalisation (e.g. «_» → « ») can rename a title; keep the asked-for key too.
    for (const n of d.query?.normalized ?? []) {
      if (got.has(n.to)) got.set(n.from, got.get(n.to)!);
    }
  }
  return got;
}

export const translationNoticeTask: BotTask = {
  id: 'translation-notice',
  taskNumber: 24,
  summary: 'افزودن یادداشت صفحهٔ ترجمه‌شده (یادکرد مبدأ ترجمه بر پایهٔ الگوی یادکرد-ویکی مقاله)',
  description: 'افزودن {{صفحه ترجمه‌شده}} به صفحهٔ بحث مقاله‌هایی که با الگوی یادکرد-ویکی '
    + 'ترجمه‌بودنشان ثبت شده، برای نگه‌داشتن یادکرد پدیدآورندگان بر پایهٔ پروانهٔ CC BY-SA. '
    + 'این وظیفه هیچ مقاله‌ای را ویرایش نمی‌کند.',
  createsMissing: true,

  async getTargets(bot: Bot): Promise<string[]> {
    plans.clear(); skipped.length = 0;

    // Log in BEFORE enumerating. runTask() calls getTargets() before its first write, so
    // on a live run these reads would otherwise go out anonymously: 200 req/min shared
    // across this machine's IP, against 2,000/min for a logged-in account. This task reads
    // two pages per candidate (article + talk), so a 25-page trial alone hit HTTP 429
    // inside contents() before a single edit. login() also raises the read limiter from
    // anon to auth (core.ts), and is a no-op in a dry run.
    if (!bot.opts.dryRun) await bot.login();

    const envTitles = process.env.TARGET_TITLES?.split('|').map(s => s.trim()).filter(Boolean);
    // Each candidate costs 2 reads (article + talk); over-fetch so the limit is met
    // after the bullet-shape and already-attributed filters drop ~30%.
    const want = bot.opts.limit ? Math.max(bot.opts.limit * 3, 60) : Infinity;
    const articles = envTitles ?? await candidates(bot, want === Infinity ? 1e9 : want);
    console.log(`  ${faDigits(articles.length)} مقالهٔ نامزد`);
    if (!articles.length) return [];

    const targets: string[] = [];
    for (let i = 0; i < articles.length; i += 50) {
      if (bot.opts.limit && targets.length >= bot.opts.limit) break;
      const batch = articles.slice(i, i + 50);
      // Serial, not Promise.all: the limiter bounds in-flight GETs, and firing the
      // article and talk batches together just doubles the burst it has to absorb for
      // no gain — enumeration is not the slow part of a run that pauses between writes.
      const arts = await contents(bot, batch);
      const talks = await contents(bot, batch.map(talkOf));
      for (const a of batch) {
        const text = arts.get(a);
        if (text == null) { skipped.push({ article: a, why: 'مقاله خوانده نشد' }); continue; }
        const d = decide(text);
        if (!d.act) { skipped.push({ article: a, why: d.why }); continue; }
        const talk = talkOf(a);
        const cur = talks.get(talk);
        if (cur != null && HAS_NOTICE.test(cur)) continue;   // already done, not a skip
        if (cur != null && DELETION_RE.test(cur)) { skipped.push({ article: a, why: 'در حال بحث حذف' }); continue; }
        plans.set(talk, { article: a, lang: d.lang, src: d.src, oldid: d.oldid });
        targets.push(talk);
        if (bot.opts.limit && targets.length >= bot.opts.limit) break;
      }
    }
    console.log(`  ${faDigits(targets.length)} صفحهٔ بحث برای افزودن یادداشت`
      + `، ${faDigits(skipped.length)} رد‌شده`);
    return targets;
  },

  perPageSummary(title: string) {
    const p = plans.get(title);
    if (!p) return undefined;
    const fa = LANG_FA[p.lang] ?? p.lang;
    return `یادداشت منبع ترجمه: [[:${p.lang}:${p.src}]] از ویکی‌پدیای ${fa}`;
  },

  transform(text: string, title: string) {
    const p = plans.get(title);
    if (!p) return { text, changed: false, note: 'برنامه‌ای برای این صفحه نیست', manualReview: true };
    const r = addNotice(text ?? '', notice(p.lang, p.src, p.oldid));
    if (!r.changed) return { text, changed: false, note: r.why };
    // Gate on the DELTA. These talk pages carry inherited defects this edit does not
    // touch — an InternetArchiveBot notice signs off with an em dash, which the
    // whole-text gate rejects — and an absolute gate would refuse most of the run
    // while tempting someone to pass a skip flag, i.e. switch the check off.
    const { introduced } = gateDiff(title, text ?? '', r.text);
    if (introduced.length) {
      return { text, changed: false, note: `دروازه: ${introduced.join(' | ')}`, manualReview: true };
    }
    return { text: r.text, changed: true, note: `${p.lang}:${p.src}` };
  },

  /**
   * The risk here is not a render error — it is asserting a FALSE authorship
   * history, or clobbering an existing talk page. So: the article must still carry
   * the یادکرد-ویکی bullet, the banner must be the only thing added, and every byte
   * that was on the talk page before must still be there after.
   */
  async verify(bot: Bot, title: string, oldText: string, newText: string) {
    const p = plans.get(title);
    if (!p) return { ok: false, detail: 'برنامه‌ای برای این صفحه نیست' };

    const old = oldText ?? '';
    if (!newText.endsWith(old.trim() ? old.replace(/^\uFEFF/, '') : '')) {
      return { ok: false, detail: 'متن پیشین صفحهٔ بحث دست‌نخورده نمانده' };
    }
    const added = newText.slice(0, newText.length - (old.trim() ? old.replace(/^\uFEFF/, '').length : 0));
    if (added.trim() !== notice(p.lang, p.src, p.oldid)) {
      return { ok: false, detail: `افزودهٔ غیرمنتظره: ${added.slice(0, 120)}` };
    }

    // Re-read the ARTICLE live: the bullet is the whole justification, and the
    // category lags, so a page cleaned up since getTargets must not be stamped.
    const d: any = await bot.apiGet({
      action: 'query', titles: p.article, prop: 'revisions', rvprop: 'content', rvslots: 'main',
    });
    const page = d.query?.pages?.[0];
    const art = page?.missing || !page?.revisions ? null : page.revisions[0].slots.main.content;
    if (art == null) return { ok: false, detail: 'مقاله دیگر وجود ندارد' };
    if (!YKW_RE.test(art)) return { ok: false, detail: 'مقاله دیگر الگوی یادکرد-ویکی ندارد' };
    const again = decide(art);
    if (!again.act) return { ok: false, detail: `مقاله دیگر مشمول نیست: ${again.why}` };
    if (again.src !== p.src) return { ok: false, detail: `عنوان مبدأ تغییر کرده: ${again.src}` };

    return { ok: true, detail: `${p.lang}:${p.src}${p.oldid ? `@${p.oldid}` : ' (بی‌نسخه)'}` };
  },

  async report(bot: Bot, dryRun: boolean) {
    if (!skipped.length) return;
    const byReason = new Map<string, string[]>();
    for (const s of skipped) {
      const k = s.why.replace(/\s*\([^)]*\)\s*$/, '').trim();
      if (!byReason.has(k)) byReason.set(k, []);
      byReason.get(k)!.push(s.article);
    }
    const out = [
      'مقاله‌هایی که الگوی یادکرد-ویکی دارند ولی یادداشت ترجمه برایشان افزوده نشد. ',
      'بیشترشان یادکرد درون‌متنی دارند: چنین یادکردی تنها یک گزاره را مستند می‌کند و ',
      'به‌تنهایی نشان نمی‌دهد که کل مقاله ترجمه است، پس افزودن یادداشت ترجمه به آن‌ها ',
      'نیازمند بررسی انسانی است.',
      '',
      `آخرین به‌روزرسانی: ${todayFa()}`,
      '',
    ];
    for (const [k, rows] of [...byReason].sort((a, b) => b[1].length - a[1].length)) {
      out.push(`== ${k} (${faDigits(rows.length)}) ==`);
      for (const a of rows.slice(0, 200)) out.push(`# [[${a}]]`);
      if (rows.length > 200) out.push(`(${faDigits(rows.length - 200)} مورد دیگر.)`);
      out.push('');
    }
    const text = out.join('\n');
    const problems = checkWikitext(REPORT_PAGE, text);
    if (problems.length) { console.log(`گزارش منتشر نشد، دروازه: ${problems.join(' | ')}`); return; }
    if (dryRun) {
      console.log(`\n--- گزارش (آزمایشی، ${faDigits(skipped.length)} مقاله) ---\n${text.slice(0, 2000)}`);
      return;
    }
    if (bot.opts.identity === 'human') {
      const { writeFileSync } = await import('node:fs');
      const { join } = await import('node:path');
      const f = join(process.env.BOT_STATE_DIR ?? '.state', 'translation-notice.report.wiki');
      writeFileSync(f, text);
      console.log(`گزارش در ${f} نوشته شد (اجرای دستی، روی ویکی منتشر نشد)`);
      return;
    }
    const cur = await bot.apiGet({
      action: 'query', prop: 'revisions', titles: REPORT_PAGE,
      rvprop: 'content|ids|timestamp', rvslots: 'main',
    });
    const p: any = cur.query.pages[0];
    await bot.edit(REPORT_PAGE, text, 'به‌روزرسانی فهرست مقاله‌های نیازمند بررسی',
      p.missing ? 0 : p.revisions[0].revid, p.missing ? '' : p.revisions[0].timestamp,
      { allowCreate: true });
  },
};
