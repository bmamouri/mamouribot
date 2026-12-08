/**
 * وظیفهٔ ۲۲ — ISBN cleanup in citations, and retiring «شابک نادرست».
 *
 *   npx tsx src/run.ts isbn-cleanup --limit 20              # dry run
 *   TARGET_TITLES='عارف قزوینی' npx tsx src/run.ts isbn-cleanup
 *   npx tsx src/run.ts isbn-cleanup --live --as-me --limit 40   # trial, own account
 *
 * The decision logic is in `isbn.ts` (pure, offline-tested). This file is the wiring:
 * candidates, per-page summary, the proof before saving, and the report of what was left
 * for a person. See docs/task-22-isbn.md.
 */
import { existsSync, readFileSync } from 'fs';
import type { Bot, BotTask } from '../../core.js';
import { checkWikitext } from '../../lib/gates.js';
import { fixPage, skeleton, type Fix, type Unresolved } from './isbn.js';

export const ERROR_CATEGORY = 'رده:خطاهای یادکرد: شابک';
export const REPORT_PAGE = 'ویکی‌پدیا:گزارش دیتابیس/شابک‌های نیازمند بازبینی';
/** Pages that still carry the old flag, whether or not their ISBN errors. */
const FLAG_QUERIES = ['insource:"شابک نادرست" insource:/شابک نادرست *=/', 'insource:"ignore-isbn-error" insource:/ignore-isbn-error *=/'];

const SUMMARY_OF: Record<Fix | 'flag' | 'flag-drop', string> = {
  wrap: 'جایگزینی پارامتر «شابک نادرست» با نشانهٔ ((…)) خودِ پودمان یادکرد',
  'flag-drop': 'حذف پارامتر زائد «شابک نادرست»',
  flag: '',
  tidy: 'اصلاح نگارش شابک',
  formatnum: 'اصلاح نگارش شابک',
  reversed: 'اصلاح شابکی که بخش‌هایش وارونه نوشته شده بود',
  dedupe: 'حذف شابک تکراری همان کتاب',
};

function targetTitles(): string[] {
  const out = (process.env.TARGET_TITLES ?? '').split('|').map(s => s.trim()).filter(Boolean);
  const file = process.env.TARGET_FILE;
  if (file) {
    if (!existsSync(file)) throw new Error(`TARGET_FILE=${file} وجود ندارد`);
    const raw = readFileSync(file, 'utf8').trim();
    out.push(...(raw.startsWith('[') ? JSON.parse(raw) as string[] : raw.split('\n').map(s => s.trim()).filter(Boolean)));
  }
  return [...new Set(out)];
}

/** What the last scan found on each title, for the summary at write time and the report. */
const FOUND = new Map<string, { fixes: Set<Fix | 'flag'>; unresolved: Unresolved[] }>();
let scanComplete = false;

async function categoryMembers(bot: Bot): Promise<string[]> {
  const out: string[] = [];
  let cont: string | undefined;
  do {
    const d = await bot.apiGet({ action: 'query', list: 'categorymembers', cmtitle: ERROR_CATEGORY,
      cmnamespace: '0', cmlimit: '500', ...(cont ? { cmcontinue: cont } : {}) });
    for (const m of d.query.categorymembers) out.push(m.title);
    cont = d.continue?.cmcontinue;
  } while (cont);
  return out;
}

async function searchAll(bot: Bot, srsearch: string): Promise<string[]> {
  const out: string[] = [];
  for (let offset = 0; offset < 10000; offset += 500) {
    const d = await bot.apiGet({ action: 'query', list: 'search', srnamespace: '0', srsearch,
      srlimit: '500', sroffset: String(offset), srprop: '' });
    const hits = (d.query?.search ?? []) as { title: string }[];
    out.push(...hits.map(h => h.title));
    if (!d.continue) break;
  }
  return out;
}

async function getTargets(bot: Bot): Promise<string[]> {
  FOUND.clear();
  const explicit = targetTitles();
  let candidates: string[];
  if (explicit.length) {
    candidates = explicit;
    scanComplete = false;
  } else {
    const set = new Set(await categoryMembers(bot));
    const catN = set.size;
    for (const q of FLAG_QUERIES) for (const t of await searchAll(bot, q)) set.add(t);
    candidates = [...set];
    scanComplete = true;
    console.log(`نامزدها: ${candidates.length} (ردهٔ خطا ${catN}، به‌علاوهٔ صفحه‌های دارای پارامتر منسوخ)`);
  }

  // Read every candidate, 50 to a request, and keep the ones with something to do. The
  // whole list is read even under --limit, because the report must list every page.
  const out: string[] = [];
  for (let i = 0; i < candidates.length; i += 50) {
    const chunk = candidates.slice(i, i + 50);
    const d = await bot.apiPost({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main',
      titles: chunk.join('|') });
    for (const pg of d.query?.pages ?? []) {
      const text: string | undefined = pg.revisions?.[0]?.slots?.main?.content;
      if (text === undefined) continue;
      const r = fixPage(text);
      FOUND.set(pg.title, { fixes: new Set(r.changes.flatMap(c => c.fixes)), unresolved: r.unresolved });
      if (r.changed) out.push(pg.title);
    }
  }
  // Keep the caller's order for an explicit list, so a trial runs in the order chosen.
  const order = new Map(candidates.map((t, i) => [t, i]));
  return out.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
}

/** Rendered citation markup for the parts that changed. */
async function renderCitations(bot: Bot, title: string, calls: string[]): Promise<string> {
  if (!calls.length) return '';
  const d = await bot.apiPost({ action: 'parse', title, text: calls.join('\n\n'), contentmodel: 'wikitext',
    prop: 'text', disablelimitreport: '1' });
  return d.parse?.text ?? '';
}

const ISBN_ERROR = /class="cs1-visible-error[^"]*">[^<]*مقدار <code class="cs1-code">&#124;شابک=<\/code>/g;
const ALL_ERRORS = /class="cs1-visible-error/g;
const count = (html: string, re: RegExp) => html.match(re)?.length ?? 0;
/** Citation text without the error and maintenance messages. */
const citeText = (html: string) => [...html.matchAll(/<cite\b[^>]*>([\s\S]*?)<\/cite>/g)]
  .map(m => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());

export const isbnCleanupTask: BotTask = {
  id: 'isbn-cleanup',
  taskNumber: 22,
  summary: 'اصلاح شابک در یادکردها',
  description:
    'جایگزینی پارامتر منسوخ «شابک نادرست» با نشانهٔ ((…)) که خود پودمان یادکرد برای شابک نادرستِ ' +
    'چاپ‌شده دارد، و اصلاح شابک‌هایی که تنها نگارششان نادرست است (خط تیرهٔ نادرست، برچسب «ISBN» درون ' +
    'مقدار، بخش‌های وارونه). ربات هرگز رقمی را حدس نمی‌زند؛ شابکی که با این ' +
    'اصلاح‌ها درست نشود برای بازبینی فهرست می‌شود.',

  recheckAfterDays: 30,
  getTargets,

  transform(text: string, title: string) {
    const r = fixPage(text);
    if (!r.changed) return { text, changed: false, note: 'چیزی برای اصلاح نبود' };
    const fixes = r.changes.flatMap(c => c.fixes);
    const tally = new Map<string, number>();
    for (const f of fixes) tally.set(f, (tally.get(f) ?? 0) + 1);
    FOUND.set(title, { fixes: new Set(fixes), unresolved: r.unresolved });
    return { text: r.text, changed: true, note: [...tally].map(([k, n]) => `${k}×${n}`).join(' ') };
  },

  perPageSummary(title: string) {
    const f = FOUND.get(title);
    if (!f) return undefined;
    const parts: string[] = [];
    if (f.fixes.has('wrap')) parts.push(SUMMARY_OF.wrap);
    else if (f.fixes.has('flag')) parts.push(SUMMARY_OF['flag-drop']);
    for (const k of ['tidy', 'formatnum', 'reversed', 'dedupe'] as Fix[]) {
      if (f.fixes.has(k) && !parts.includes(SUMMARY_OF[k])) parts.push(SUMMARY_OF[k]);
    }
    return parts.join('؛ ') || undefined;
  },

  /**
   * Three proofs, all required:
   *  1. Outside the ISBN, ISMN and flag parameters of citations, the page is byte-identical.
   *  2. Recomputing the pure transform from the old text gives exactly the new text.
   *  3. Rendering the changed citations: no new citation error of any kind, ISBN errors went
   *     down whenever an ISBN was repaired or wrapped, and where only the flag changed into
   *     markup the citation reads exactly as before.
   * Plus the publish gate on the diff.
   */
  async verify(bot: Bot, title: string, oldText: string, newText: string) {
    if (skeleton(oldText) !== skeleton(newText)) return { ok: false, detail: 'تغییری بیرون از پارامترهای شابک' };
    const re = fixPage(oldText);
    if (re.text !== newText) return { ok: false, detail: 'بازتولید تابع خالص با متن تازه یکسان نیست' };

    const had = new Set(checkWikitext(title, oldText));
    const fresh = checkWikitext(title, newText).filter(p => !had.has(p));
    if (fresh.length) return { ok: false, detail: 'دروازه: ' + fresh.join('؛ ') };

    const before = await renderCitations(bot, title, re.changes.map(c => c.before));
    const after = await renderCitations(bot, title, re.changes.map(c => c.after));
    const [eb, ea] = [count(before, ALL_ERRORS), count(after, ALL_ERRORS)];
    const [ib, ia] = [count(before, ISBN_ERROR), count(after, ISBN_ERROR)];
    if (ea - ia > eb - ib) return { ok: false, detail: `خطای تازهٔ دیگری در یادکرد (${eb - ib}→${ea - ia})` };
    // A repair on a citation WITHOUT the flag must clear an error. Under the flag the
    // error was already hidden, so there 0→0 is the right result.
    const repaired = re.changes.some(c => !c.fixes.includes('flag') && c.fixes.some(f => f !== 'wrap'));
    if (repaired && ia >= ib) return { ok: false, detail: `خطای شابک کم نشد (${ib}→${ia})` };
    if (ia > ib) return { ok: false, detail: `خطای شابک بیشتر شد (${ib}→${ia})` };
    const onlyMarkup = re.changes.every(c => c.fixes.every(f => f === 'flag' || f === 'wrap'));
    if (onlyMarkup && JSON.stringify(citeText(before)) !== JSON.stringify(citeText(after))) {
      return { ok: false, detail: 'متن نمایشی یادکرد تغییر کرد' };
    }
    return { ok: true, detail: `خطای شابک ${ib}→${ia}` };
  },

  async report(bot: Bot, dryRun: boolean) {
    if (!scanComplete) { console.log('گزارش منتشر نشد: فهرست صفحه‌ها کامل خوانده نشده بود'); return; }
    const rows = [...FOUND].flatMap(([title, f]) => f.unresolved.map(u => ({ title, ...u })))
      .sort((a, b) => a.title.localeCompare(b.title, 'fa'));
    const text = buildReport(rows);
    const problems = checkWikitext(REPORT_PAGE, text);
    if (problems.length) throw new Error('GATE FAILED:\n  - ' + problems.join('\n  - '));
    if (dryRun) { console.log(`\n--- ${REPORT_PAGE} (آزمایشی، ${rows.length} ردیف) ---\n${text.slice(0, 1500)}`); return; }
    const cur = await bot.apiGet({ action: 'query', prop: 'revisions', titles: REPORT_PAGE,
      rvprop: 'ids|timestamp', rvslots: 'main' });
    const p = cur.query.pages[0];
    await bot.edit(REPORT_PAGE, text, 'به‌روزرسانی فهرست شابک‌های نیازمند بازبینی',
      p.missing ? 0 : p.revisions[0].revid, p.missing ? '' : p.revisions[0].timestamp, { allowCreate: true });
    console.log(`منتشر شد: ${REPORT_PAGE} (${rows.length} ردیف)`);
  },
};

const REASON: Record<Unresolved['reason'], string> = {
  check: 'رقم کنترلی نادرست',
  length: 'شمار رقم‌ها نادرست',
  char: 'نویسهٔ نامعتبر',
  form: 'جای X نادرست',
  group: 'شناسهٔ گروه نامعتبر',
  prefix: 'پیشوند جز ۹۷۸ و ۹۷۹',
  'flag-value': 'عدد در پارامتر «شابک نادرست»',
  markup: 'الگو یا کد دیگر درون مقدار',
  ismn: 'شابم (ISMN) در پارامتر شابک؛ شابک کتاب را بیابید',
  ok: '',
};

const faDigits = (n: number) => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
const nowiki = (s: string) => `<nowiki>${s.replace(/<\/?nowiki>/g, '').replace(/\n/g, ' ')}</nowiki>`;

export function buildReport(rows: ({ title: string } & Unresolved)[]): string {
  const ismn = rows.filter(r => r.reason === 'ismn');
  const rest = rows.filter(r => r.reason !== 'ismn');
  const lines = [
    'این فهرست شابک‌هایی را نشان می‌دهد که پودمان یادکرد نادرست می‌داند و نمی‌توان بی‌آنکه رقمی حدس زده شود اصلاحشان کرد. ' +
    'شابک را با خودِ کتاب یا فهرست کتابخانهٔ ملی بسنجید. اگر رقمی اشتباه تایپ شده، آن را اصلاح کنید. ' +
    'اگر همین شابکِ نادرست روی کتاب چاپ شده، آن را در دو پرانتز بگذارید، مانند <code><nowiki>|شابک=((964-6409-17-5))</nowiki></code>، ' +
    'تا پودمان خطا نگیرد. فهرست با هر اجرا از نو ساخته می‌شود.',
    '',
    `شمار ردیف‌ها: ${faDigits(rows.length)}؛ شمار مقاله‌ها: ${faDigits(new Set(rows.map(r => r.title)).size)}`,
    '',
  ];
  const table = (rs: typeof rows) => {
    lines.push('{| class="wikitable sortable"', '! مقاله !! پارامتر !! مقدار !! ایراد');
    for (const r of rs) {
      lines.push('|-', `| [[${r.title}]] || ${nowiki(r.key)} || ${nowiki(r.value)} || ${REASON[r.reason]}`);
    }
    lines.push('|}');
  };
  table(rest);
  if (ismn.length) {
    lines.push('',
      '== شابم در پارامتر شابک ==',
      'شماره‌هایی که با ۹۷۹-۰ آغاز می‌شوند شابک نیستند؛ این پیشوند به ' +
      '[[شماره استاندارد بین‌المللی موسیقی]] (شابم) اختصاص دارد و ناشران گاهی آن را شابک می‌نامند. ' +
      'کتاب ممکن است شابکِ جداگانه‌ای هم داشته باشد: آن را از شناسنامهٔ کتاب یا فهرست کتابخانهٔ ملی بیابید و ' +
      'در <code><nowiki>|شابک=</nowiki></code> بگذارید، و شابم را به <code><nowiki>|ismn=</nowiki></code> با رقم‌های لاتین منتقل کنید ' +
      '(پودمان شابمِ با رقم فارسی را نمی‌پذیرد). اگر کتاب شابک ندارد، فقط شابم را منتقل کنید.',
      '',
      `شمار ردیف‌ها: ${faDigits(ismn.length)}؛ شمار مقاله‌ها: ${faDigits(new Set(ismn.map(r => r.title)).size)}`,
      '');
    table(ismn);
  }
  return lines.join('\n') + '\n';
}
