/**
 * وظیفهٔ ۲۵ — the pure logic: parsing an اندیس article, building a list row,
 * building the redirect that replaces the article.
 *
 * No network. Everything here is driven by the article's own wikitext so it can be
 * tested offline; `andis-merge.ts` is the wiring.
 *
 * THE ANCHOR IS DERIVED, NEVER TYPED
 * ----------------------------------
 * The April 2024 batch typed each redirect's anchor by hand and seven of them point
 * at a row that does not exist — `آنومالی نازلو ۲` → `#نارلو ۲`, `اندیس چمتان` →
 * `#جمتان`, `اندیس قارنی یارخ ۲` → `#یارخ ۲` (truncated). A dead anchor raises
 * nothing: the redirect is blue and lands at the top of a 35 KB page with the
 * reader's row nowhere in sight. So `anchorFor()` derives it from the title, and
 * `row()` writes `| نام =` from that same string. The two cannot drift.
 *
 * «شهر» IS A MAP SHEET, NOT A CITY
 * --------------------------------
 * 2,691 of the 3,020 articles (89%) hold the name of a 1:100,000 geological
 * index-map sheet in `| شهر =`, which the infobox prints under the label «شهر».
 * DarafshBot also wikilinked it, so 2,648 articles link a namesake: [[پرنگ]] is in
 * AUSTRIA, [[عشق آباد]] is the capital of Turkmenistan, [[مشکان]]/[[نوده]]/[[سنگان]]
 * are disambiguation pages. The row therefore labels the column
 * «برگ نقشهٔ ۱:۱۰۰٬۰۰۰» and emits the value UNLINKED. See
 * ../../../../scripts/andis-merge/README.md for how the grid was decoded.
 *
 * AND THE OTHER FIELDS ARE LINKED TO PAGES THAT DO NOT EXIST
 * ----------------------------------------------------------
 * Same defect, different column. The 2012 import wikilinked `نوع اندیس`, `نام ماده`,
 * `نوع ماده` and `ژنز` too, and of the 131 distinct targets 39 are red and one is a
 * disambiguation page — `[[رسوبی]]` in 444 articles, `[[سرب و روی]]` in 249,
 * `[[سنگ تزئینی]]` in 169, `[[دولومیت]]` (a dab) in 23. Copying a row across verbatim
 * carries the red link into the list, which `resolveLinks` prevents: a target in
 * `LINK_MAP` is re-pointed, an unresolvable one loses its brackets but keeps its text.
 * The VALUE always survives; only a link to nowhere does not.
 * lessons/persian-conventions/useful-redlink-repoint-not-strip.md
 */

/** Fields the bot-created infoboxes actually carry a value in, measured over all 3,020. */
export const FIELDS = [
  'نام اندیس', 'نوع اندیس', 'نام ماده', 'نوع ماده', 'نوع کانه', 'پاراژنز',
  'ژنز', 'سنگ میزبان', 'سن سنگ میزبان', 'فرمول شیمیایی', 'شکل', 'عیار',
  'استان', 'شهرستان', 'شهر', 'بخش', 'دهستان', 'ارتفاع',
  'ارتفاع بلندترین نقطه', 'وضعیت_لرزه', 'سابقه_زلزله',
  'تعداد نمونه گرفته شده', 'پتروگرافی', 'مقطع صیقلی', 'کانی سنگین', 'آنالیز',
  'توضیحات_معدن', 'توضیحات_سنگ', 'عرض‌جغرافیایی', 'طول‌جغرافیایی',
] as const;

export const INFOBOX = 'جعبه اطلاعات اندیس‌های ایران';

/**
 * Infobox field → template parameter. The order here is the column order in the table.
 *
 * Nine of these are the columns the 2024 lists already had; the rest are the populated
 * fields that merge dropped on the floor (شکل in 1,093 articles, سن سنگ میزبان in
 * 1,001, فرمول شیمیایی in 992, پاراژنز in 646 …). The نظرخواهی's stated purpose was
 * «اطلاعات در دسترس بمانند», so they are carried across rather than discarded.
 *
 * `نوع اندیس` and `نوع ماده` are two parameters but ONE rendered column: they hold the
 * same value in 2,944 of 2,993 articles (98%), so the template prints one of them and
 * falls back to «الف / ب» for the 49 that differ. A column that repeats its neighbour
 * on 98% of rows is width spent on nothing, and width is what made the first version
 * overflow the article.
 */
export const COLUMNS: { param: string; column: string; unlink?: boolean }[] = [
  { param: 'شهر', column: 'برگ نقشه', unlink: true },
  { param: 'نوع اندیس', column: 'نوع اندیس' },
  { param: 'نوع ماده', column: 'نوع ماده' },
  { param: 'نام ماده', column: 'ماده' },
  { param: 'نوع کانه', column: 'نوع کانه' },
  { param: 'پاراژنز', column: 'پاراژنز' },
  { param: 'ژنز', column: 'ژنز' },
  { param: 'سنگ میزبان', column: 'سنگ میزبان' },
  { param: 'سن سنگ میزبان', column: 'سن سنگ میزبان' },
  { param: 'فرمول شیمیایی', column: 'فرمول شیمیایی' },
  { param: 'شکل', column: 'شکل' },
  { param: 'وضعیت_لرزه', column: 'لرزه‌خیزی' },
];

/**
 * Link targets the 2012 import invented, and the fa article that was meant.
 *
 * Every key is red or a disambiguation page on fa.wikipedia; every value exists and is
 * about the same thing (checked individually). A target that is merely a REDIRECT is
 * left alone — `[[فلزی]]`→فلز and `[[آذرین]]`→سنگ آذرین are blue and go to the right
 * article, so rewriting them would be churn.
 */
export const LINK_MAP: Record<string, string> = {
  'رسوبی': 'سنگ رسوبی',
  'رسوبی آتشفشانی': 'سنگ آذرآواری',
  'دولومیت': 'دولومیت (سنگ)',
  'سنگ لاشه آهکی': 'سنگ‌لاشه',
  'قیر طبیعی': 'قیر',
  'بیتومن': 'قیر',
  'زغالسنگ': 'زغال‌سنگ',
  'ریوداسیت': 'داسیت',
  'سولفات کلسیم': 'گچ',
  // A misspelling of مگنتیت, not a different mineral: both articles that link it
  // give «مگنتیت» as their own نوع کانه. Re-pointed rather than unlinked, because a
  // correct blue link serves the reader better than bare text.
  'منیتیت': 'مگنتیت',
};

/**
 * Link targets with no fa article and no honest stand-in, so the brackets go and the
 * text stays. Listed by name rather than inferred, because an unexpected red target
 * should stop the run (see `unresolvedLinks`) instead of being silently unlinked.
 */
export const UNLINK: ReadonlySet<string> = new Set([
  'سرب و روی', 'سنگ تزئینی', 'چندفلزی', 'صدف آهکی', 'پلی متال',
  'سرب ومس', 'مواد اولیه سیمان', 'کانیهای سولفیدی', 'قلع وتنگستن',
  'عناصر فلزی', 'باکنتاکت، ماسه سنگ، آهک', 'آهک مارنی', 'آناتاس',
  'مونت موریلونیت', 'مس و منگنز', 'مس و سرب', 'مارن آهکی', 'لوکوکسن',
  'سیلیکات آلومینا', 'سیلت استون و توده‌های آذرین همراه با کانی مالاکیت وآزوریت',
  'سولفات سدیم', 'گل سرشو', 'گرانیتوئید-تورمالین پگماتیت', 'گرانیت قرمز',
  'گرانیت - شیست', 'کانی های رسی', 'کالک شیست', 'کارندوم', 'پودر آهک',
]);

/** Fields that have no column and must survive in the row's free-text note. */
export const NOTE_FIELDS = [
  'تعداد نمونه گرفته شده', 'پتروگرافی', 'مقطع صیقلی', 'کانی سنگین', 'آنالیز',
  'توضیحات_معدن', 'توضیحات_سنگ', 'سابقه_زلزله',
  // ارتفاع and ارتفاع بلندترین نقطه disagree in 562 of the 577 articles that carry
  // both — «۲۶۳۸ متر» beside «۱۵۰۰ متر» — and the source gives no way to tell which
  // is the اندیس itself. Printing one in a column as if it were the authority, next
  // to the other in the note, states a fact the data does not support. Both go in the
  // note, labelled, where the reader sees the pair and can judge.
  'ارتفاع', 'ارتفاع بلندترین نقطه',
  'شهرستان', 'بخش', 'دهستان',
  // عیار is filled in 5 articles out of 3,020. A column costs width on all 3,020.
  'عیار',
];

/** Fields deliberately dropped: they say nothing a reader needs in a list row. */
const IGNORED = new Set(['استان', 'عنوان', 'تصویر', 'اندازه تصویر', 'عنوان تصویر',
  'روی‌نقشه', 'نقشه', 'برچسب‌تصویر', 'اندازه‌تصویر', 'توضیح تصویر', 'نام‌رسمی',
  'فاصله تا فرودگاه', 'فاصله تا راه‌آهن', 'فاصله تا نزدیک‌ترین شهر',
  'فاصله تا نزدیک‌ترین روستا', 'فاصله تا مرکز استان', 'نام اندیس',
  'عرض‌جغرافیایی', 'طول‌جغرافیایی']);

export interface Parsed {
  fields: Record<string, string>;
  lead: string | null;
  leadName: string | null;
  isRedirect: boolean;
}

/**
 * Field → raw value for the one اندیس infobox on the page.
 *
 * Brace/bracket aware rather than a regex per field: a value may contain «|» inside
 * a wikilink (`سنگ میزبان = [[گرانیت|گرانیتی]]`), and a per-field regex that stops
 * at the first pipe truncates it silently.
 */
export function parseInfobox(text: string): Record<string, string> {
  const start = text.indexOf('{{' + INFOBOX);
  if (start < 0) return {};
  let depth = 0, i = start;
  while (i < text.length) {
    if (text.startsWith('{{', i)) { depth++; i += 2; continue; }
    if (text.startsWith('}}', i)) { depth--; i += 2; if (depth === 0) break; continue; }
    i++;
  }
  const body = text.slice(start + 2 + INFOBOX.length, i - 2);

  const fields: Record<string, string> = {};
  let buf = '', link = 0, tmpl = 0;
  const flush = () => {
    const eq = buf.indexOf('=');
    if (eq > 0) {
      const k = buf.slice(0, eq).trim();
      const v = buf.slice(eq + 1).trim();
      if (v) fields[k] = v;
    }
    buf = '';
  };
  for (const ch of body) {
    if (ch === '|' && link === 0 && tmpl === 0) { flush(); continue; }
    if (buf.endsWith('[') && ch === '[') link++;
    else if (buf.endsWith(']') && ch === ']') link = Math.max(0, link - 1);
    else if (buf.endsWith('{') && ch === '{') tmpl++;
    else if (buf.endsWith('}') && ch === '}') tmpl = Math.max(0, tmpl - 1);
    buf += ch;
  }
  flush();
  return fields;
}

const LEAD_RE = /^'''([^']+)'''\s*([\s\S]*?)(?=\n==|$)/m;

export function parse(text: string): Parsed {
  const isRedirect = /^\s*#(?:تغییر_?مسیر|REDIRECT)/i.test(text);
  const m = LEAD_RE.exec(text);
  let lead: string | null = null, leadName: string | null = null;
  if (m) {
    leadName = m[1].trim();
    lead = m[2]
      .replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '')
      .replace(/<ref[^>]*\/\s*>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return { fields: parseInfobox(text), lead, leadName, isRedirect };
}

/**
 * The anchor a redirect from `title` must use, and the name its row must carry.
 *
 * Title minus the «اندیس » prefix; a title without it (آنومالی فخرآباد,
 * سیاه‌کوه (اندیس)) keeps its own name minus any «(اندیس)» qualifier.
 */
export function anchorFor(title: string): string {
  let t = title;
  if (t.startsWith('اندیس ')) t = t.slice('اندیس '.length);
  return t.replace(/\s*\(اندیس\)\s*$/, '').trim();
}

/** «[[کانی|مادهٔ معدنی]]» → «مادهٔ معدنی». For comparison and for unlinked cells. */
export function stripLinks(v: string): string {
  return (v || '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Suffixes the 2012 import wrote with a full space where Persian takes a ZWNJ:
 * «رگه ای» (334 articles), «لایه ای» (300), «توده ای» (233), «گزارش شده» (108).
 *
 * Only the forms that are ALWAYS bound: the «ای» of a relative adjective, the plural
 * «ها», the comparative «تر»/«ترین», and the participial «شده»/«نشده». «می»/«نمی» are
 * left out on purpose — they attach to the verb that FOLLOWS, so the same rule
 * applied blindly would join the wrong pair.
 *
 * وپ:دستور خط asks for the ZWNJ in exactly these places.
 */
const ZWNJ_SUFFIX = /(\S) (ای|ها|های|هایی|تر|ترین|شده|نشده|اند)(?=$|[\s،؛.()\]|])/g;

/**
 * «غیر فعال» → «غیرفعال»: joined outright, with NO ZWNJ.
 *
 * `وضعیت_لرزه` holds «غیر فعال» in 1,450 articles and «غیرفعال» in 130 — one word,
 * one meaning, two spellings. That is not merely untidy: the column is SORTABLE, so
 * the two spellings sort as different values and a reader sorting by لرزه‌خیزی gets
 * the inactive اندیس‌ها in two blocks with the active ones in between.
 *
 * Joined, not ZWNJ-ed, and fa.wikipedia's own article titles are the evidence:
 * غیرنظامی, غیردولتی, غیرقانونی are all written solid. «غیر» is a bound prefix here,
 * unlike the suffixes above which take a ZWNJ — which is why this is a separate rule
 * with a separate replacement, and why the test asserts the two spellings end up
 * byte-identical rather than merely both "fixed".
 */
const GHEYR = /(^|[\s،؛(\]|])غیر (\S)/g;

/**
 * A value with its missing ZWNJs restored: «توده ای» → «توده‌ای».
 *
 * Runs on the DISPLAY text only; a link target is left exactly as written, because
 * `[[رگه ای]]` and `[[رگه‌ای]]` are different pages and silently retargeting a link
 * is how a blue link starts pointing somewhere else.
 */
export function fixZwnj(v: string): string {
  const fix = (s: string) => {
    let out = s, prev;
    // Twice over: «لایه ها ی» style chains overlap, and one pass leaves the second.
    do {
      prev = out;
      out = out.replace(ZWNJ_SUFFIX, '$1\u200c$2').replace(GHEYR, '$1غیر$2');
    } while (out !== prev);
    return out;
  };
  const parts = (v || '').split(/(\[\[[^\]]*\]\])/);
  return parts.map((p) => {
    if (!p.startsWith('[[')) return fix(p);
    const bar = p.indexOf('|');
    // Piped: the label is display text and is fixed; the target is not.
    return bar < 0 ? p : p.slice(0, bar + 1) + fix(p.slice(bar + 1));
  }).join('');
}

const LINK_RE = /\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g;

/** Every wikilink target in a value. */
export function linkTargets(v: string): string[] {
  return [...(v || '').matchAll(LINK_RE)].map(m => m[1].trim());
}

/**
 * A value with its dead links repaired: re-pointed via `LINK_MAP`, unlinked when
 * `UNLINK` says there is nothing to point at, otherwise untouched.
 *
 * The displayed text never changes, so no value is lost either way.
 */
export function resolveLinks(v: string): string {
  return (v || '').replace(LINK_RE, (whole, target: string, label?: string) => {
    const t = target.trim();
    const shown = (label ?? target).trim();
    const mapped = LINK_MAP[t];
    if (mapped) return `[[${mapped}|${shown}]]`;
    if (UNLINK.has(t)) return shown;
    return whole;
  });
}

/**
 * Link targets a row would carry that are neither known-good nor handled.
 *
 * A target that appears here is new since the survey: the run must stop on it rather
 * than ship a red link, because a red link in a table cell raises nothing.
 */
export function unresolvedLinks(fields: Record<string, string>, known: ReadonlySet<string>): string[] {
  const out = new Set<string>();
  const params = [...COLUMNS.filter(c => !c.unlink).map(c => c.param), ...NOTE_FIELDS];
  for (const param of params) {
    for (const t of linkTargets(fields[param] || '')) {
      if (LINK_MAP[t] || UNLINK.has(t) || known.has(t)) continue;
      out.add(t);
    }
  }
  return [...out];
}

/** Normalised for comparing two Persian names: ZWNJ, spacing, ي/ك, diacritics. */
/**
 * The text a reader sees, from a parse's HTML: tags out, entities back.
 *
 * Needed because a rendered value is not a contiguous string once any part of it is
 * linked. The row writes «کائولینیت - هیدرو میکا - [[کبالت]]» and the page returns
 * «کائولینیت - هیدرو میکا - <a href="/wiki/…" title="کبالت">کبالت</a>», so a search
 * for the value in raw HTML fails on an anchor tag sitting in the middle of it —
 * reporting data loss for a value that is present, correct, and plainly visible.
 *
 * `<style>` is removed whole and first: TemplateStyles is inlined into the page, and
 * its rule text would otherwise count as content that a search could match.
 */
export function htmlText(html: string): string {
  return (html || '')
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

export function normName(s: string): string {
  return (s || '')
    .replace(/\u200c/g, '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u0654/g, '')
    .replace(/\s+/g, '');
}

/**
 * The names that must agree: the title's, the infobox's and the lead's.
 * Returns the distinct ones when they do not, for a human to look at.
 */
export function nameClash(title: string, p: Parsed): string[] | null {
  const names = [anchorFor(title), (p.leadName || '').trim(),
                 stripLinks(p.fields['نام اندیس'] || '')].filter(Boolean);
  const distinct = [...new Set(names)];
  if (distinct.length < 2) return null;
  // Spelling-only differences are not a clash worth a human's time; the row shows
  // the title's spelling and the others are a redirect away.
  if (new Set(distinct.map(normName)).size === 1) return null;
  return distinct;
}

/**
 * The free-text note carrying every populated field with no column of its own,
 * so nothing is silently dropped.
 */
export function note(fields: Record<string, string>): string {
  const parts: string[] = [];
  for (const f of NOTE_FIELDS) {
    const v = fixZwnj(resolveLinks((fields[f] || '').trim()));
    if (v) parts.push(`${f.replace(/_/g, ' ')}: ${v}`);
  }
  return parts.join('؛ ');
}

/** Every populated field that neither a column nor the note would carry. */
export function orphanFields(fields: Record<string, string>): string[] {
  const carried = new Set([...COLUMNS.map(c => c.param), ...NOTE_FIELDS]);
  return Object.keys(fields).filter(k => !carried.has(k) && !IGNORED.has(k));
}

/**
 * Whether `نوع اندیس` and `نوع ماده` say the same thing, as a reader would read it.
 *
 * They agree in 2,944 of 2,993 articles, and most of the rest differ only in spacing
 * («غیرفلزی» / «غیر فلزی»), which is why the comparison folds ZWNJ and spaces.
 */
export function sameType(fields: Record<string, string>): boolean {
  return normName(stripLinks(fields['نوع اندیس'] || ''))
      === normName(stripLinks(fields['نوع ماده'] || ''));
}

/** One `{{مدخل جدول اندیس‌ها}}` call for an article. */
export function row(title: string, p: Parsed): string {
  const name = anchorFor(title);
  const out = [`{{مدخل جدول اندیس‌ها`, `| نام = ${name}`];
  // The template prints «نوع اندیس / نوع ماده» when the two differ. They differ only
  // by spelling in most of the 49 that are not identical — «غیرفلزی» vs «غیر فلزی» —
  // and «غیرفلزی / غیر فلزی» in a cell is noise, not information. Compare the way a
  // reader would and send one value when they agree.
  const same = sameType(p.fields);
  for (const { param, column, unlink } of COLUMNS) {
    if (param === 'نوع ماده' && same) continue;
    const raw = (p.fields[param] || '').trim();
    if (!raw) continue;
    out.push(`| ${column} = ${fixZwnj(unlink ? stripLinks(raw) : resolveLinks(raw))}`);
  }
  const n = note(p.fields);
  if (n) out.push(`| توضیحات = ${n}`);
  out.push('}}');
  return out.join('\n');
}

/** The redirect that replaces the article. */
export function redirect(title: string, listTitle: string, province: string): string {
  return `#تغییرمسیر [[${listTitle}#${anchorFor(title)}]]\n`
    + `{{تغییرمسیر به لنگر}}\n\n`
    + `[[رده:اندیس‌های استان ${province}]]\n`;
}

export const LIST_REF =
  '<ref name="ngdir">{{یادکرد وب|عنوان=اطلاعات اندیس‌های ایران'
  + '|نشانی=http://www.ngdir.ir/MiningInfo/PIndexInfo.asp'
  + '|ناشر=پایگاه ملی داده‌های علوم زمین کشور|تاریخ بازبینی=۲۲ تیر ۱۳۹۱'
  + '|پیوند بایگانی=https://web.archive.org/web/20121013024811/http://www.ngdir.ir/mininginfo/PIndexInfo.asp'
  + '|تاریخ بایگانی=۱۳ اکتبر ۲۰۱۲|چگونگی پیوند=مرده}}</ref>';

/**
 * A whole province list.
 *
 * `rows` must already be in the order they should appear; the caller sorts, because
 * sorting Persian correctly needs a collator and this module stays pure.
 */
/**
 * Every `{{مدخل جدول اندیس‌ها}}` call in a list, keyed by its `نام`.
 *
 * A province that mixes 2024 redirects with articles still to merge has to recover
 * the redirects' rows from the list already on the wiki, or their anchors die. That
 * used to be one regex per name:
 *
 *     /\{\{مدخل جدول اندیس‌ها[\s\S]*?\|\s*نام\s*=\s*NAME\s*[\s\S]*?\n\}\}/
 *
 * `[\s\S]*?` is lazy, but the match still STARTS at the first `{{مدخل` on the page.
 * Asking for the 26th row therefore returned rows 1–26 concatenated — the entire
 * table as a single "row" — and the plan built from it was 3,325 lines for a
 * 292-line list, every earlier row duplicated once per later name.
 *
 * Splitting the rows apart first cannot do that: a row is bounded by its own braces
 * before any name is compared.
 */
export function rowsByName(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of (text || '').matchAll(/\{\{مدخل جدول اندیس‌ها\n(?:\|[^\n]*\n)+\}\}/g)) {
    const name = /\|\s*نام\s*=\s*([^\n|]+)/.exec(m[0])?.[1]?.trim();
    if (name && !out.has(name)) out.set(name, m[0]);
  }
  return out;
}

export function list(province: string, rows: string[]): string {
  return [
    `این صفحه حاوی '''فهرست اندیس‌های معدنی [[استان ${province}]]''' است.${LIST_REF}`,
    'اندیس به معنی محدوده‌ای است که در آن آثار یک یا چند [[ماده معدنی]]، صرف نظر از'
      + ' اقتصادی بودن آن، مشاهده شده باشد و در صورت اقتصادی بودن، به آن [[معدن]]'
      + ' می‌گویند.<ref>{{یادکرد وب|عنوان=لغت‌نامهٔ فرانسوی، ورودی ب، معنی سوم'
      + '|نشانی=https://www.cnrtl.fr/definition/indice|وبگاه=www.cnrtl.fr'
      + '|بازبینی=۲۹ مارس ۲۰۲۱}}</ref>',
    '',
    'ستون «برگ نقشه» نام برگ نقشهٔ زمین‌شناسی ۱:۱۰۰٬۰۰۰ است که اندیس در آن قرار دارد،'
      + ' نه نام شهر.',
    '',
    '== فهرست ==',
    '{{بالای جدول اندیس‌ها}}',
    ...rows,
    '{{پایین جدول اندیس‌ها}}',
    '',
    '== منابع ==',
    '{{پانویس}}',
    '',
    '{{اندیس‌های ایران}}',
    '',
    `[[رده:فهرست‌های اندیس‌های ایران|${province}]]`,
    '',
  ].join('\n');
}

export const listTitleFor = (province: string) => `فهرست اندیس‌های معدنی استان ${province}`;

export const NAVBOX = 'الگو:اندیس‌های ایران';

/**
 * The navbox with `province` added, in the order of `all`.
 *
 * It used to link all 29 provinces at the pre-2024 titles, so ~27 red links rode
 * along on every page transcluding it. It now lists only the lists that exist, and
 * a province joins it AFTER its list is live — otherwise the first page this task
 * publishes carries a red link to the second.
 */
export function navboxWith(current: string, province: string, all: string[]): string {
  const have = new Set(
    [...current.matchAll(/\[\[فهرست اندیس‌های معدنی استان ([^\]|]+)/g)].map(m => m[1].trim()));
  have.add(province);
  const listed = all.filter(p => have.has(p));
  const rest = all.length - listed.length;
  return [
    '{{Navbox',
    '|name  = اندیس‌های ایران',
    '|state = {{{state|{{{حالت|autocollapse}}}}}}',
    '|title = [[:رده:فهرست‌های اندیس‌های ایران|اندیس‌های ایران بر پایهٔ استان]]',
    '|listclass = hlist',
    '|list1 = ',
    ...listed.map(p => `* [[${listTitleFor(p)}|${p}]]`),
    '',
    ...(rest > 0 ? ['| below = فهرست استان‌های دیگر هنوز ساخته نشده است.'] : []),
    '}}',
  ].join('\n');
}
