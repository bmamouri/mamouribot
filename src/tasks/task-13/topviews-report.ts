/**
 * «واکاوی بازدید روزانه»: the network-free half. Dates, classification, the reason
 * gate and the wikitext. `topviews-report-run.ts` does the fetching; the selftest
 * loads this file only. Design notes: docs/task-13-topviews.md.
 */

export const ROOT = 'ویکی‌پدیا:گزارش دیتابیس/واکاوی بازدید روزانه';
export const HEADER = `${ROOT}/سرصفحه`;
/** Sunfyre's hand-made days (۲۱–۲۳ اکتبر ۲۰۲۶). Linked from the index, never edited. */
export const HANDMADE_PREFIX = 'ویکی‌پدیا:تحلیل بازدید روزانه مقالات ویکی‌پدیا فارسی/';
export const INDEX_MARKER = '<!-- ربات: از این خط به پایین را ربات بازنویسی می‌کند -->';
/** A day's page is refreshed for this many days after its date, then left to people. */
export const REFRESH_DAYS = 3;
export const TOP_N = 100;
/** Researched rows per day, whatever the list looks like. Bounds search and model cost. */
export const MAX_RESEARCHED = 60;

// ---------------------------------------------------------------------------
// numbers and dates
// ---------------------------------------------------------------------------

export const faDigits = (s: number | string) => String(s).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]);
export const latinDigits = (s: string) =>
  s.replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
export const faNum = (n: number) =>
  faDigits(String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '٬'));
export const faDec = (x: number, d = 1) => faDigits(x.toFixed(d)).replace('.', '٫');

/**
 * Isolate a run that starts or ends with a mathematical sign so RTL reordering cannot
 * move the sign to the wrong end.
 *
 * The bug this fixes: «×۱۶۵» rendered as «۱۶۵×» and «+۱٬۲۰۰ (+۳۴٪)» put its «+» after the
 * number. `×`, `+` and `−` are bidi class ON/ES — NEUTRAL — so in an RTL paragraph the
 * algorithm resolves them from their surroundings rather than from the author's intent.
 * Persian digits are AN (Arabic-Number), which runs left-to-right inside RTL text, and a
 * neutral character at the edge of that number, with RTL on the other side, takes the
 * paragraph direction and is drawn on the far side of the digits. The source order is
 * already correct — this is purely a rendering fault, which is why it cannot be fixed by
 * reordering the string and why eyeballing the wikitext does not reveal it.
 *
 * `<span dir=ltr>` on a table cell's content is the fix that works here: it starts a new
 * embedding level, so sign-then-digits is laid out LTR and lands as «×۱۶۵». `<bdi>` alone
 * only isolates the run from its neighbours and leaves the neutral still resolving to the
 * paragraph's RTL, so the sign stays on the wrong side — the trap recorded in
 * lessons/persian-conventions/units-persian-name-latin-symbol-bdi.md, where bdi was right
 * because the content was Latin (L), not neutral-plus-AN.
 *
 * The percentage sign «٪» is left inside the isolate deliberately: it belongs to the
 * number, and «(+۳۴٪)» reads correctly as one LTR run.
 */
export const ltr = (s: string) => `<span dir="ltr">${s}</span>`;

export const G_MONTHS = ['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'ژوئیه', 'اوت',
  'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر'];
export const J_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان',
  'آذر', 'دی', 'بهمن', 'اسفند'];

/** Gregorian → Jalali, the arithmetic algorithm used by jdf/jalaali. */
export function toJalali(gy: number, gm: number, gd: number): [number, number, number] {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = gy <= 1600 ? 0 : 979;
  gy -= gy <= 1600 ? 621 : 1600;
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days = 365 * gy + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100)
    + Math.floor((gy2 + 399) / 400) - 80 + gd + gdm[gm - 1];
  jy += 33 * Math.floor(days / 12053); days %= 12053;
  jy += 4 * Math.floor(days / 1461); days %= 1461;
  jy += Math.floor((days - 1) / 365);
  if (days > 365) days = (days - 1) % 365;
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
  return [jy, jm, jd];
}

const parts = (iso: string) => iso.slice(0, 10).split('-').map(Number) as [number, number, number];
export function addDays(iso: string, n: number): string {
  const [y, m, d] = parts(iso);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
export const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86_400_000);
export function faGreg(iso: string): string {
  const [y, m, d] = parts(iso);
  return `${faDigits(d)} ${G_MONTHS[m - 1]} ${faDigits(y)}`;
}
export function faJalali(iso: string): string {
  const [jy, jm, jd] = toJalali(...parts(iso));
  return `${faDigits(jd)} ${J_MONTHS[jm - 1]} ${faDigits(jy)}`;
}
export const dayTitle = (iso: string) => `${ROOT}/${faGreg(iso)}`;
/** The inverse of faGreg on a subpage name, or null. */
export function parseFaGreg(s: string): string | null {
  const m = latinDigits(s.trim()).match(/^(\d{1,2}) (\S+) (\d{4})$/);
  if (!m) return null;
  const mi = G_MONTHS.indexOf(m[2]);
  if (mi < 0) return null;
  return `${m[3]}-${String(mi + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}

// ---------------------------------------------------------------------------
// rows
// ---------------------------------------------------------------------------

export type Kind = 'group' | 'steady' | 'research';
export type Label = 'مستند' | 'محتمل' | 'نامشخص' | 'پایدار';
/** A refresh only ever raises a label. «پایدار» is not a finding, so it ranks with «نامشخص». */
export const LABEL_RANK: Record<Label, number> = { 'نامشخص': 0, 'پایدار': 0, 'محتمل': 1, 'مستند': 2 };

export interface Source { url: string; title: string; host: string; date?: string }
export interface Reason { label: Label; text: string; src?: Source }

export interface Row {
  rank: number;
  title: string;
  views: number;
  prev: number;
  /** Median of the 30 days before D. */
  baseline: number;
  kind: Kind;
  reason?: Reason;
}

/**
 * Categories that put an article in the grouped adult-topic row. Seeded ۲۸ نوامبر ۲۰۲۶ from
 * the categories of the adult-topic titles in the top lists of ۲۱ اکتبر–۲۶ نوامبر, which are
 * the same 30–40 titles every day. Exact category names, never a substring.
 */
export const GROUP_CATEGORIES = new Set([
  'کنش‌های جنسی', 'پوزیشن‌های جنسی', 'وضعیت‌های جنسی', 'آمیزش جنسی بدون دخول', 'آمیزش جنسی دهانی',
  'آمیزش جنسی گروهی', 'آمیزش جنسی', 'تن‌کامگی دهانی', 'فرج‌لیسی', 'قضیب‌لیسی', 'خودارضایی',
  'خودارضایی زنان', 'خودارضایی مردان', 'اصطلاحات پورنوگرافی', 'پورنوگرافی', 'فیلم‌های پورنو بر پایه سبک',
  'صنعت سکس', 'زبان عامیانه جنسی', 'وسایل جنسی', 'اسارت (رابطه جنسی)', 'اصطلاحات بی‌دی‌اس‌ام',
  'تجهیزات بی‌دی‌اس‌ام', 'سکس‌شناسی', 'سکس تفننی', 'جاذبه جنسی', 'میل جنسی در انسان',
  'آلت تناسلی نر', 'آلت مردانه', 'فرج (عضو)', 'اندام جنسی', 'واژن', 'پستان', 'برهنگی',
  'برهنگی زنانه در هنر', 'زنان و تمایلات جنسی', 'رسوایی‌های جنسی', 'فیلم‌های سکسی-کمدی آمریکایی',
].map(c => `رده:${c}`));

/**
 * Plus any category naming pornography: «وبگاه‌های پورنوگرافی و شهوانی», «بازیگران زن فیلم‌های
 * پورنو اهل …» and the like come in dozens of per-country variants, so these two stems are
 * matched inside the name. Both are specific enough not to catch anything else.
 */
const GROUP_STEMS = /پورنو|شهوانی/;
export const inGroup = (cats: string[]) => cats.some(c => GROUP_CATEGORIES.has(c) || GROUP_STEMS.test(c));

export function classify(views: number, baseline: number, cats: string[]): Kind {
  if (inGroup(cats)) return 'group';
  const r = baseline > 0 ? views / baseline : Infinity;
  if (baseline >= 1000 && r >= 0.67 && r <= 1.5) return 'steady';
  return 'research';
}

export const STEADY_REASON: Reason = {
  label: 'پایدار',
  text: 'از مقاله‌های همیشه پربازدید؛ بازدید این روز در محدودهٔ معمول سی روز گذشته بود.',
};
export const UNKNOWN_REASON: Reason = { label: 'نامشخص', text: 'خبر یا رویداد مشخصی برای این روز یافت نشد.' };

// ---------------------------------------------------------------------------
// the reason gate: what the model wrote must be in what was fetched
// ---------------------------------------------------------------------------

export interface NewsResult { title: string; url: string; description: string; host: string; date?: string }
export interface ModelOut { label: string; source: number; evidence: string; sentence_fa: string }

/** Fold the spellings that differ between a fa title and a news headline. */
export function normFa(s: string): string {
  return latinDigits(s.normalize('NFC'))
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[ۀة]/g, 'ه').replace(/[أإآ]/g, 'ا')
    .replace(/[\u064B-\u065F\u0670\u0654\u0640]/g, '')
    .replace(/[\s\u00a0\u200b-\u200f_\-–—.,،:;؛«»"'()\[\]!?؟]/g, '')
    .toLowerCase();
}

const HONORIFIC = /^(سید|سیده|شیخ|آیت‌الله|آیت الله|حجت‌الاسلام|امام)\s+/;
/** «قتل سوگند صیادی»: headlines name the person, not the event. */
const EVENT_PREFIX = /^(قتل|مرگ|ترور|اعدام|بازداشت|درگذشت|محاکمه|فیلم‌شناسی|فهرست آثار)\s+/;
/** The search query and the core name: the disambiguator and an event prefix dropped. */
export const coreName = (title: string) =>
  title.replace(/\s*\([^)]*\)\s*$/, '').trim().replace(EVENT_PREFIX, '');
/** Names a headline may use for the article: title core, honorific dropped, labels, aliases. */
export function nameVariants(title: string, labels: string[] = []): string[] {
  const core = title.replace(/\s*\([^)]*\)\s*$/, '').trim();
  const out = new Set([core, coreName(title), core.replace(HONORIFIC, ''), ...labels.map(l => l.trim())]);
  return [...out].filter(v => normFa(v).length >= 3);
}

export const SENSITIVE = /درگذشت|فوت|مرگ|کشته|قتل|بازداشت|دستگیر|اعدام|ترور|خودکشی|تجاوز|محکوم|زندان|شلاق|حکم|اتهام|متهم|احضار/;
export const RUMOUR = /شایعه|تأیید\s?نشده|تایید\s?نشده|تأییدنشده|تکذیب|ادعا|؟/;

/** Outlets whose report of a death, arrest or crime is enough to state it (rule D9). */
export const MAJOR_OUTLETS = [
  'bbc.com', 'bbc.co.uk', 'irna.ir', 'isna.ir', 'mehrnews.com', 'tasnimnews.com', 'tasnimnews.ir',
  'farsnews.ir', 'hamshahrionline.ir', 'donya-e-eqtesad.com', 'ibna.ir', 'radiofarda.com', 'dw.com',
  'euronews.com', 'independentpersian.com', 'iranintl.com', 'khabaronline.ir', 'ilna.ir', 'irib.ir',
  'iribnews.ir', 'entekhab.ir', 'etemadonline.com', 'ettelaat.com', 'jamaran.news', 'varzesh3.com',
  'voanews.com', 'tehrantimes.com', 'asriran.com', 'yjc.ir', 'irinn.ir', 'presstv.ir', 'shahrvand-newspaper.ir',
  'reuters.com', 'apnews.com', 'afp.com', 'aljazeera.com', 'aljazeera.net', 'nytimes.com',
  'theguardian.com', 'washingtonpost.com', 'cnn.com', 'yna.co.kr', 'timesofisrael.com', 'uefa.com',
];
/** Persian names for the outlets that turn up most, so the reference does not read as a bare domain. */
export const OUTLET_NAMES: Record<string, string> = {
  'bbc.com': 'بی‌بی‌سی فارسی', 'irna.ir': 'ایرنا', 'isna.ir': 'ایسنا', 'mehrnews.com': 'خبرگزاری مهر',
  'tasnimnews.com': 'تسنیم', 'tasnimnews.ir': 'تسنیم', 'farsnews.ir': 'خبرگزاری فارس', 'hamshahrionline.ir': 'همشهری‌آنلاین',
  'donya-e-eqtesad.com': 'دنیای اقتصاد', 'ibna.ir': 'ایبنا', 'radiofarda.com': 'رادیو فردا', 'dw.com': 'دویچه وله',
  'euronews.com': 'یورونیوز', 'independentpersian.com': 'ایندیپندنت فارسی', 'iranintl.com': 'ایران اینترنشنال',
  'khabaronline.ir': 'خبرآنلاین', 'ilna.ir': 'ایلنا', 'iribnews.ir': 'خبرگزاری صداوسیما', 'entekhab.ir': 'انتخاب',
  'etemadonline.com': 'اعتماد', 'ettelaat.com': 'اطلاعات', 'jamaran.news': 'جماران', 'varzesh3.com': 'ورزش سه',
  'voanews.com': 'صدای آمریکا', 'asriran.com': 'عصر ایران', 'yjc.ir': 'باشگاه خبرنگاران جوان',
  'reuters.com': 'رویترز', 'apnews.com': 'آسوشیتدپرس', 'aljazeera.net': 'الجزیره', 'aljazeera.com': 'الجزیره',
};
export function outletName(host: string): string {
  const k = Object.keys(OUTLET_NAMES).find(d => host === d || host.endsWith(`.${d}`));
  return k ? OUTLET_NAMES[k] : host;
}

export const isMajor = (host: string) =>
  MAJOR_OUTLETS.some(d => host === d || host.endsWith(`.${d}`));

/** Every number a sentence may state: those in the source, and the date parts around D. */
export function allowedNumbers(r: NewsResult | undefined, dayIso: string, extra: number[] = []): Set<string> {
  const s = new Set<string>();
  const add = (x: string | number) => s.add(String(Number(x)));
  const fromText = (t: string) => (latinDigits(t).match(/\d+/g) ?? []).forEach(add);
  if (r) { fromText(r.title); fromText(r.description); }
  const isos = [-3, -2, -1, 0, 1].map(n => addDays(dayIso, n));
  if (r?.date) isos.push(r.date.slice(0, 10));
  for (const iso of isos) {
    const [y, m, d] = parts(iso);
    [y, m, d, ...toJalali(y, m, d)].forEach(add);
  }
  extra.forEach(add);
  return s;
}

export type GateResult = { ok: true; reason: Reason } | { ok: false; why: string };

export function checkReason(o: ModelOut, results: NewsResult[], names: string[], dayIso: string): GateResult {
  if (o.label === 'unknown' || o.source < 0) return { ok: false, why: 'model found nothing' };
  const r = results[o.source];
  if (!r) return { ok: false, why: `source ${o.source} out of range` };
  const hay = `${r.title} ${r.description}`;
  const nhay = normFa(hay);
  const ev = normFa(o.evidence ?? '');
  if (ev.length < 8 || !nhay.includes(ev)) return { ok: false, why: 'evidence not verbatim in the result' };
  if (!names.some(n => nhay.includes(normFa(n)))) return { ok: false, why: 'subject not named in the result' };

  let s = (o.sentence_fa ?? '').trim().replace(/\s+/g, ' ').replace(/\u2014/g, '،');
  if (!s || s.length > 320) return { ok: false, why: 'sentence empty or too long' };
  if (/[\[\]{}<>|]|https?:|~~~|''/.test(s)) return { ok: false, why: 'wikitext or URL in sentence' };
  if (!/[\u0600-\u06FF]{3}/.test(s)) return { ok: false, why: 'sentence not Persian' };
  const ok = allowedNumbers(r, dayIso);
  const bad = (latinDigits(s).match(/\d+/g) ?? []).filter(n => !ok.has(String(Number(n))));
  if (bad.length) return { ok: false, why: `numbers not in the source: ${bad.join(',')}` };
  if (SENSITIVE.test(s)) {
    if (!isMajor(r.host)) return { ok: false, why: `sensitive claim from a minor outlet (${r.host})` };
    if (RUMOUR.test(hay) && !RUMOUR.test(s)) return { ok: false, why: 'source reports a rumour, sentence states a fact' };
  }
  s = faDigits(s.replace(/(\d)\.(\d)/g, '$1٫$2'));
  if (!/[.!؟]$/.test(s)) s += '.';
  const label: Label = o.label === 'documented' ? 'مستند' : 'محتمل';
  return { ok: true, reason: { label, text: s, src: { url: r.url, title: r.title, host: r.host, date: r.date } } };
}

// ---------------------------------------------------------------------------
// wikitext
// ---------------------------------------------------------------------------

/** FNV-1a, 8 hex digits. Marks a cell as the bot's own until someone edits it. */
export function hash8(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** Text from outside that goes into a cell or a link label: nothing that can break markup. */
export function clean(s: string): string {
  return s.replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&')
    .replace(/&lt;|&gt;/g, '').replace(/[\[\]]/g, m => (m === '[' ? '(' : ')'))
    .replace(/[{}|<>~]/g, ' ').replace(/'{2,}/g, "'").replace(/\u2014/g, '–')
    .replace(/\s+/g, ' ').trim();
}
/** «Headline - BBC News فارسی» → «Headline»: the outlet is shown separately. */
export const stripOutlet = (t: string) => t.replace(/\s+[-|–]\s+[^-|–]{2,40}$/, '').trim();

export function refFor(src: Source): string {
  const name = `وب${hash8(src.url)}`;
  const t = clean(stripOutlet(src.title));
  const date = src.date ? `، ${faGreg(src.date)}` : '';
  return `<ref name="${name}">[${src.url.replace(/ /g, '%20')} ${t}]، ${clean(outletName(src.host))}${date}.</ref>`;
}

export function reasonContent(r: Reason): string {
  return `'''${r.label}:''' ${r.text}${r.src ? refFor(r.src) : ''}`;
}
/** One table line. The marker carries the title and the hash of what the bot wrote. */
export function reasonCell(title: string, r: Reason): string {
  const c = reasonContent(r);
  return `| ${c}<!--ربات:${title}:${hash8(c)}-->`;
}

const CELL_RE = /^\| (.*)<!--ربات:(.+):([0-9a-f]{8})-->\s*$/gm;
export interface OwnCell { line: string; content: string; title: string; mine: boolean; label: Label | null }
export function readCells(text: string): Map<string, OwnCell> {
  const out = new Map<string, OwnCell>();
  for (const m of text.matchAll(CELL_RE)) {
    const label = (m[1].match(/^'''(مستند|محتمل|نامشخص|پایدار):'''/)?.[1] ?? null) as Label | null;
    out.set(m[2], { line: m[0], content: m[1], title: m[2], mine: hash8(m[1]) === m[3], label });
  }
  return out;
}

/**
 * Refresh an existing day: replace a reason line only if it is still exactly what the bot
 * wrote, and only with a stronger label. Everything else on the page stays as it is.
 */
export function mergeRefresh(old: string, fresh: Map<string, Reason>): { text: string; changed: number } {
  const cells = readCells(old);
  let text = old, changed = 0;
  for (const [title, r] of fresh) {
    const c = cells.get(title);
    if (!c || !c.mine) continue;
    if (c.label && LABEL_RANK[r.label] <= LABEL_RANK[c.label]) continue;
    text = text.replace(c.line, reasonCell(title, r));
    changed++;
  }
  return { text, changed };
}

const num = (v: number) => `data-sort-value="${Math.round(v)}" | ${faNum(v)}`;
function changeCell(views: number, prev: number): string {
  if (prev <= 0) return `data-sort-value="${views}" | تازه`;
  const d = views - prev;
  const sign = d > 0 ? '+' : d < 0 ? '−' : '';
  const pct = (Math.abs(d) / prev) * 100;
  // Both signed runs are isolated, not just the leading one: the cell is «+۱٬۲۰۰ (+۳۴٪)»,
  // two separate numbers, and leaving either bare puts that one's sign on the wrong side.
  return `data-sort-value="${d}" | ${ltr(`${sign}${faNum(d)}`)} (${ltr(`${sign}${pct >= 1000 ? faNum(pct) : faDec(pct)}٪`)})`;
}
function ratioCell(views: number, baseline: number): string {
  if (baseline <= 0) return 'data-sort-value="1000000" | تازه';
  const r = views / baseline;
  return `data-sort-value="${r.toFixed(2)}" | ${ltr(`×${r >= 10 ? faNum(r) : faDec(r)}`)}`;
}

/**
 * Re-wrap the signed number cells of an ALREADY SAVED day page in their LTR isolate.
 *
 * The bidi fix above only shapes pages the bot is about to write, and `doDay()` refuses to
 * touch a day more than `REFRESH_DAYS` old — so without this every page already published
 * would keep rendering «۱۶۵×» for ever, and the report would be inconsistent with itself
 * depending on when each day happened to be created.
 *
 * It rewrites presentation only. It matches the two cells by their `data-sort-value`
 * prefix, which the bot itself wrote, so it cannot touch a reason cell, a title or
 * anything a human has added; and it is idempotent, because a cell that already contains
 * the isolate no longer matches. Costs nothing: no search, no model, one edit per page.
 */
export function reformatNumberCells(text: string): { text: string; changed: number } {
  let changed = 0;
  // «تغییر»: «+۱٬۲۰۰ (+۳۴٫۵٪)». The sort value is the raw signed delta.
  let out = text.replace(
    /(data-sort-value="-?\d+" \| )([+−][۰-۹٬٫]+) \(([+−][۰-۹٬٫]+٪)\)/g,
    (_m, head, delta, pct) => { changed++; return `${head}${ltr(delta)} (${ltr(pct)})`; });
  // «نسبت به معمول»: «×۱۶۵». The sort value is the ratio, always with two decimals.
  out = out.replace(
    /(data-sort-value="[\d.]+" \| )(×[۰-۹٬٫]+)/g,
    (_m, head, ratio) => { changed++; return `${head}${ltr(ratio)}`; });
  return { text: out, changed };
}

export interface DayMeta { iso: string; groupTotal: number }

export function renderDay(iso: string, rows: Row[]): string {
  const main = rows.filter(r => r.kind !== 'group');
  const group = rows.filter(r => r.kind === 'group');
  const out = [
    `{{${HEADER}|تاریخ=${faGreg(iso)}|جلالی=${faJalali(iso)}|قبلی=${dayTitle(addDays(iso, -1))}|بعدی=${dayTitle(addDays(iso, 1))}}}`,
    '{| class="wikitable sortable" style="width:100%"',
    `|+ صد مقالهٔ پربینندهٔ ویکی‌پدیای فارسی در ${faGreg(iso)} (${faJalali(iso)})`,
    '! ردیف !! مقاله !! بازدید !! روز قبل !! تغییر !! نسبت به معمول !! علت',
  ];
  for (const r of main) {
    out.push('|-',
      `| ${num(r.rank)}`,
      `| [[${r.title}]]`,
      `| ${num(r.views)}`,
      `| ${r.prev > 0 ? num(r.prev) : 'data-sort-value="0" | ۰'}`,
      `| ${changeCell(r.views, r.prev)}`,
      `| ${ratioCell(r.views, r.baseline)}`,
      reasonCell(r.title, r.reason ?? UNKNOWN_REASON));
  }
  out.push('|}');
  if (group.length) {
    const total = group.reduce((a, r) => a + r.views, 0);
    out.push('',
      '{| class="wikitable mw-collapsible mw-collapsed" style="width:100%"',
      `! colspan="3" | مقاله‌های مرتبط با موضوعات جنسی: ${faNum(group.length)} مقاله با ${faNum(total)} بازدید`,
      '|-',
      `| colspan="3" | این مقاله‌ها هر روز گروهی در فهرست پربیننده‌ها دیده می‌شوند و علت جداگانه‌ای برایشان بررسی نمی‌شود. شمارهٔ ردیف هر مقاله، در هر دو جدول، رتبهٔ آن در کل فهرست روز است.`,
      '|-',
      '! ردیف !! مقاله !! بازدید');
    for (const r of group) out.push('|-', `| ${faNum(r.rank)} || [[${r.title}]] || ${faNum(r.views)}`);
    out.push('|}');
  }
  out.push('', '== منابع ==', '{{پانویس}}', '',
    '<noinclude>[[رده:گزارش‌های دیتابیس ویکی‌پدیا|واکاوی بازدید روزانه]]</noinclude>');
  return out.join('\n');
}

export function renderHeader(): string {
  return [
    '<div style="text-align:center; font-size:110%; margin-bottom:0.5em;">'
    // Rendered, reading right to left: «روز قبل» with → at its right edge, the date, then
    // «روز بعد» with ← at its left edge. Each arrow points the way the link moves on an RTL
    // timeline: back is to the right, forward to the left. The operator picked this from
    // rendered mock-ups (option A, ۲۹ نوامبر ۲۰۲۶) after two versions reasoned from the
    // source order were both wrong. In an RTL line the first character is drawn rightmost,
    // so «→ روز قبل» puts the arrow on the right and «روز بعد ←» puts it on the left.
    // Check any change by measuring rendered glyph positions, not by reading the source.
    // The separator is a bar, not «·»: next to Persian digits a middle dot reads as «۰».
    + '{{#ifexist:{{{قبلی|}}}|[[{{{قبلی}}}|→ روز قبل]]&nbsp;&nbsp;&#124;&nbsp;&nbsp;}}'
    + "'''{{{تاریخ}}}''' ({{{جلالی}}})"
    + '{{#ifexist:{{{بعدی|}}}|&nbsp;&nbsp;&#124;&nbsp;&nbsp;[[{{{بعدی}}}|روز بعد ←]]}}</div>',
    '<div style="font-size:90%; margin-bottom:1em;">',
    `* شمار بازدیدها از رابط برنامه‌نویسی آمار بازدید ویکی‌مدیا است و تنها بازدید کاربران (نه ربات‌های شناخته‌شده) را می‌شمارد. روز بر پایهٔ زمان هماهنگ جهانی است، پس ساعت‌های پایانی آن در ایران در روز بعد می‌افتد.`,
    '* «روز قبل» شمار واقعی بازدید روز پیش است، حتی اگر مقاله آن روز در فهرست نبوده باشد. «نسبت به معمول» بازدید این روز تقسیم بر میانهٔ بازدید سی روز پیش از آن است.',
    "* '''مستند''' یعنی منبعی خبری رویدادی دربارهٔ همین موضوع را در همان روزها گزارش کرده است، نه اینکه همهٔ بازدیدها از آن رویداد باشد. '''محتمل''' یعنی قرینه‌ای هست ولی پیوند مستقیم ثابت نشده است. '''نامشخص''' یعنی علت قابل اتکایی یافت نشد. '''پایدار''' یعنی مقاله همیشه پربازدید است و بازدید این روز عادی بود، پس علتی بررسی نشد.",
    `* علت‌ها را ربات با کمک یک مدل زبانی (Qwen، روی زیرساخت ویکی‌مدیا) از روی نتایج جست‌وجوی خبری نوشته است. هر جمله پیش از انتشار با منبع پیوندشده سنجیده می‌شود و تنها منبعی آورده می‌شود که ربات خودش یافته است؛ با این حال خطا ممکن است. اصلاح علت‌ها آزاد است و ربات خانه‌ای را که کسی ویرایش کرده دیگر تغییر نمی‌دهد.`,
    '</div><noinclude>',
    `سرصفحهٔ مشترک [[${ROOT}]]. این صفحه را ربات می‌سازد.`,
    '</noinclude>',
  ].join('\n');
}

export const INDEX_INTRO = [
  'این گزارش هر روز صد مقالهٔ پربینندهٔ روز پیش ویکی‌پدیای فارسی را با شمار بازدید، تغییر نسبت به روز قبل و نسبت به بازدید معمول سی روز گذشته فهرست می‌کند و برای مقاله‌هایی که بازدیدشان ناگهان بالا رفته، علت محتمل را با منبع خبری می‌آورد. مقاله‌های مرتبط با موضوعات جنسی که هر روز در فهرست‌اند، جدا و گروهی نشان داده می‌شوند.',
  '',
  `گزارش هر روز به‌روز می‌شود و هر روز تا ${faDigits(REFRESH_DAYS)} روز پس از تاریخش ممکن است علت‌های تازه‌تری بگیرد. روش کار در سرصفحهٔ هر روز آمده است.`,
].join('\n');

/**
 * The index no longer carries a «واکاوی‌های دستی» SECTION.
 *
 * It used to list Sunfyre's hand-made pages as a run of dated links. Once the bot covers
 * those days itself that is worse than redundant: the same date appears twice in one
 * index, in two different formats, and a reader cannot tell which is authoritative.
 *
 * `handmade` is still taken, and is used for exactly one thing — a single see-also link to
 * the most recent of those pages, so the work this report grew out of is still credited
 * and reachable. It has to be a link to a page that EXISTS: the obvious parent title
 * «ویکی‌پدیا:تحلیل بازدید روزانه مقالات ویکی‌پدیا فارسی» has never been created (checked
 * ۲۹ نوامبر ۲۰۲۶), so linking it would put a red link in the index.
 *
 * The hand-made pages themselves are untouched. They are other editors' work, the bot has
 * never edited them, and nothing here changes that.
 */
export function renderIndexTail(days: string[], handmade: string[] = []): string {
  const sorted = [...days].sort();
  const latest = sorted[sorted.length - 1];
  const out: string[] = [];
  if (latest) out.push(`== تازه‌ترین روز: ${faGreg(latest)} ==`, `{{:${dayTitle(latest)}}}`, '');
  out.push('== همهٔ روزها ==');
  const byMonth = new Map<string, string[]>();
  for (const d of sorted) {
    const k = d.slice(0, 7);
    byMonth.set(k, [...(byMonth.get(k) ?? []), d]);
  }
  for (const k of [...byMonth.keys()].sort().reverse()) {
    const [y, m] = k.split('-').map(Number);
    out.push(`=== ${G_MONTHS[m - 1]} ${faDigits(y)} ===`,
      byMonth.get(k)!.map(d => `[[${dayTitle(d)}|${faDigits(Number(d.slice(8)))}]]`).join(' · '));
  }
  out.push('', '== همچنین ببینید ==',
    '* [[ویکی‌پدیا:پربازدیدترین‌ها]]',
    '* [[ویکی‌پدیا:گزارش دیتابیس/پربازدیدترین مقالات سال]]',
    ...(handmade.length
      // One see-also line, pointing at a page that exists, instead of a section of dated
      // links that duplicates this index's own day list.
      // «؛» rather than an em dash: gates.py rejects U+2014 as an English habit, and it
      // caught this line on the live run that first published it.
      ? [`* [[${handmade[handmade.length - 1]}|واکاوی‌های دستی ویرایشگران]]؛ مجموعه‌ای جدا از این گزارش، با قالبی دیگر`]
      : []),
    '', '[[رده:گزارش‌های دیتابیس ویکی‌پدیا|واکاوی بازدید روزانه]]');
  return out.join('\n');
}

/** Keep whatever a person wrote above the marker; rewrite only what is below it. */
export function renderIndex(old: string | null, tail: string): string {
  const i = old ? old.indexOf(INDEX_MARKER) : -1;
  const head = i >= 0 ? old!.slice(0, i).replace(/\s+$/, '') : INDEX_INTRO;
  return `${head}\n\n${INDEX_MARKER}\n${tail}`;
}
