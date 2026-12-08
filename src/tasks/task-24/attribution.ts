/**
 * وظیفهٔ ۲۴ — the pure parser: read a {{یادکرد-ویکی}} call and decide whether the
 * article it sits in is a TRANSLATION that needs {{صفحه ترجمه‌شده}} on its talk page.
 *
 * No network, no wiki objects — everything here is testable offline.
 *
 * The task is additive: it only ever creates or prepends to a TALK page. It never
 * touches an article, and in particular it does NOT remove the یادکرد-ویکی bullet.
 * Removing it is a separate, contested question (it would leave ~54% of these
 * articles with no source at all) and needs a نظرخواهی first, not a BRFA.
 */

/** Every name الگو:یادکرد-ویکی answers to, including its میانبرها. */
const NAMES = [
  'یادکرد-ویکی', 'یادکرد ویکی', 'یادکرد ویکی‌پدیا', 'یادکرد-ویکی۲', 'یادکرد وپ',
];
const NAME_RE = NAMES.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
export const YKW_RE = new RegExp(`\\{\\{\\s*(?:${NAME_RE})\\s*[|}]`);

/** fa name of a wiki language code, for the edit summary. */
export const LANG_FA: Record<string, string> = {
  en: 'انگلیسی', de: 'آلمانی', fr: 'فرانسوی', ar: 'عربی', es: 'اسپانیایی',
  it: 'ایتالیایی', ru: 'روسی', tr: 'ترکی', ja: 'ژاپنی', zh: 'چینی', pt: 'پرتغالی',
  nl: 'هلندی', he: 'عبری', sv: 'سوئدی', pl: 'لهستانی', uk: 'اوکراینی', ko: 'کره‌ای',
  az: 'آذربایجانی', ku: 'کردی', ur: 'اردو', hi: 'هندی', ckb: 'کردی سورانی',
};

/** Already attributed? Both the fa name and the en name redirect to the same banner. */
export const HAS_NOTICE = /\{\{\s*(?:صفحه ترجمه‌شده|صفحهٔ ترجمه‌شده|Translated page)\s*[|}]/;

/**
 * A deletion discussion in progress — leave the page to it.
 *
 * The subpage form is the one that actually appears in articles
 * (`{{حذف زمان‌دار/پیغام|۱=…}}` on شن یی مینگ), so `/…` must be allowed; matching only
 * `حذف زمان‌دار` followed by a pipe misses every real tagging.
 */
export const DELETION_RE =
  /\{\{\s*(?:جا:)?\s*(?:حذف زمان‌دار|حذف سریع|نظرخواهی برای حذف|حذف|درخواست حذف|درخاست حذف)(?:\/[^|}\n]*)?\s*[|}]/;

/** Index just past the {{…}} opening at `s`, honouring nesting. -1 if unbalanced. */
export function braceEnd(t: string, s: number): number {
  let d = 0, j = s;
  while (j < t.length) {
    if (t.startsWith('{{', j)) { d++; j += 2; }
    else if (t.startsWith('}}', j)) { d--; j += 2; if (d === 0) return j; }
    else j++;
  }
  return -1;
}

/** Split a template call's body on top-level pipes only (nested calls survive). */
function topLevelParams(body: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = '', brk = 0;
  for (let i = 0; i < body.length; i++) {
    if (body.startsWith('{{', i) || body.startsWith('{|', i)) { depth++; cur += body.slice(i, i + 2); i++; continue; }
    if (body.startsWith('}}', i) || body.startsWith('|}', i)) { depth--; cur += body.slice(i, i + 2); i++; continue; }
    if (body.startsWith('[[', i)) { brk++; cur += '[['; i++; continue; }
    if (body.startsWith(']]', i)) { brk--; cur += ']]'; i++; continue; }
    if (body[i] === '|' && depth <= 1 && brk <= 0) { out.push(cur); cur = ''; continue; }
    cur += body[i];
  }
  out.push(cur);
  return out.slice(1);
}

function param(body: string, names: string[]): string | null {
  for (const p of topLevelParams(body)) {
    const eq = p.indexOf('=');
    if (eq < 0) continue;
    const k = p.slice(0, eq).trim();
    if (names.includes(k)) return p.slice(eq + 1).trim();
  }
  return null;
}

export type Shape = 'bullet' | 'ref' | 'inline';
export type Parsed = {
  lang: string | null;
  src: string | null;
  oldid: string | null;
  url: string;
  host: string;
  /** does پیوند actually point at a Wikipedia? */
  isWiki: boolean;
  shape: Shape;
};

/** Where in the article does this call sit? That is what tells us what it MEANS. */
export function shapeAt(text: string, s: number, e: number): Shape {
  const refOpen = text.lastIndexOf('<ref', s);
  if (refOpen >= 0) {
    const gt = text.indexOf('>', refOpen);
    const close = text.indexOf('</ref>', e);
    if (gt >= 0 && gt < s && close >= 0
        && !text.slice(gt + 1, s).trim() && !text.slice(e, close).trim()
        && !text.slice(gt + 1, s).includes('<ref')) return 'ref';
  }
  const ls = text.lastIndexOf('\n', s - 1) + 1;
  const before = text.slice(ls, s);
  const le = text.indexOf('\n', e) < 0 ? text.length : text.indexOf('\n', e);
  const after = text.slice(e, le);
  if (/^\*+\s*$/.test(before) && !after.trim()) return 'bullet';
  return 'inline';
}

/**
 * Parse the FIRST یادکرد-ویکی call in `text`. null when there is none.
 *
 * The source title comes from the permalink's `title=` when there is one, because
 * `|عنوان=` is sometimes the fa title or is missing; `|عنوان=` is the fallback.
 */
export function parse(text: string): Parsed | null {
  const m = YKW_RE.exec(text);
  if (!m) return null;
  const s = m.index;
  const e = braceEnd(text, s);
  if (e < 0) return null;
  const body = text.slice(s, e);
  const shape = shapeAt(text, s, e);

  const raw = (param(body, ['پیوند', 'نشانی', 'url', 'URL']) ?? '').trim();
  const titleParam = param(body, ['عنوان', 'title']);
  let lang: string | null = null, src: string | null = null, host = '', isWiki = false;

  // «en:Title» typed as a pseudo-link instead of a permanent link.
  const bare = /^([a-z]{2,3}(?:-[a-z]+)?)\s*:\s*(.+)$/i.exec(raw);
  if (bare && !raw.includes('/')) {
    lang = bare[1].toLowerCase();
    src = bare[2].trim();
    isWiki = true;
  } else if (raw) {
    try {
      const u = new URL(raw.startsWith('//') ? 'https:' + raw : (/^https?:/i.test(raw) ? raw : 'https://' + raw));
      host = u.host;
      const qTitle = u.searchParams.get('title');
      if (qTitle) src = decodeURIComponent(qTitle);
      else if (u.pathname.includes('/wiki/')) src = decodeURIComponent(u.pathname.split('/wiki/')[1] ?? '');
      const hm = /^([a-z0-9-]+)\.(?:m\.)?wikipedia\.org$/i.exec(host);
      if (hm) { lang = hm[1].toLowerCase(); isWiki = true; }
    } catch { /* unparseable پیوند: handled below */ }
  }
  if (!src && titleParam) src = titleParam;
  if (src) src = src.replace(/_/g, ' ').trim();
  if (src === '') src = null;

  const oldid = /[?&]oldid=(\d+)/.exec(raw)?.[1] ?? null;
  return { lang, src, oldid, url: raw, host, isWiki, shape };
}

export type Decision =
  | { act: false; why: string }
  | { act: true; lang: string; src: string; oldid: string | null; shape: Shape };

/**
 * Should this article's talk page get {{صفحه ترجمه‌شده}}?
 *
 * Only the BULLET shape qualifies. A `* {{یادکرد-ویکی}}` under «منابع» is the
 * convention for «this article is a translation of that one». An inline `<ref>`
 * mid-sentence may be citing a wiki for a single fact, which does NOT make the
 * article a translation — stamping the banner there would assert something false,
 * so those are reported for a human instead.
 */
export function decide(text: string): Decision {
  if (DELETION_RE.test(text)) return { act: false, why: 'در حال بحث حذف' };
  const p = parse(text);
  if (!p) return { act: false, why: 'الگوی یادکرد-ویکی ندارد' };
  if (!p.isWiki) {
    return { act: false, why: `پیوند به ویکی‌پدیا نیست (${p.host || p.url || '—'})` };
  }
  if (!p.src) return { act: false, why: 'عنوان مبدأ پیدا نشد' };
  if (p.shape !== 'bullet') {
    return { act: false, why: `یادکرد درون‌متنی (${p.shape === 'ref' ? 'پانویس' : 'میان متن'})` };
  }
  return { act: true, lang: p.lang ?? 'en', src: p.src, oldid: p.oldid, shape: p.shape };
}

/** The banner, exactly as a human would type it. */
export function notice(lang: string, src: string, oldid: string | null): string {
  return `{{صفحه ترجمه‌شده|${lang}|${src}` + (oldid ? `|نسخه=${oldid}` : '') + '}}';
}

/**
 * Prepend the banner to a talk page, keeping whatever is already there.
 *
 * A banner must come before the first thread, and WikiProject banners and
 * {{مقاله خوب}}-style boxes conventionally sit at the very top together, so the
 * notice goes first and the existing text follows after one newline.
 */
export function addNotice(talk: string, tag: string): { text: string; changed: boolean; why?: string } {
  if (HAS_NOTICE.test(talk)) return { text: talk, changed: false, why: 'از قبل یادداشت ترجمه دارد' };
  const cur = talk.replace(/^\uFEFF/, '');
  return { text: cur.trim() ? `${tag}\n${cur}` : `${tag}\n`, changed: true };
}
