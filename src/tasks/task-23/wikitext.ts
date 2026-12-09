/**
 * وظیفهٔ ۲۳ — every change the task makes to wikitext, with no network.
 *
 * Five operations, each the smallest edit that does the job:
 *
 *   retargetEnLinks   `[[:en:X|L]]` → `[[Y|L]]`, where Y is the fa article on X's item
 *   retargetRedLinks  `[[X]]` → `[[Y|X]]`, where X is a near-miss spelling of Y (normalise.ts)
 *   addNavbox         one `{{Y}}` line inserted where navboxes go
 *   removeOrphanTag   `{{یتیم|…}}` removed
 *   linkMention       the first plain prose mention of Y → `[[Y]]` / `[[Y|mention]]`
 *
 * None of them changes a word a reader sees. `skeleton()` states that as a check: the page
 * with every link reduced to its label, the inserted navbox line and the removed tag taken
 * out, must be byte-identical before and after. `verify` in deorphan.ts runs it on every
 * edit before it is saved.
 */
import { linkRe } from '../task-12/detect.js';
import { insideTemplate } from '../task-12/rewrite.js';
import { canonicalTitle, normalKey } from './normalise.js';

type Span = [number, number];
const NAMESPACED = /^:?[^:\s]{1,20}:/;
const within = (xs: Span[], at: number) => xs.some(([s, e]) => s <= at && at < e);

/** Comments, nowiki, pre, source/syntaxhighlight, math: text there is never a link. */
export function opaqueSpans(text: string): Span[] {
  const out: Span[] = [];
  const re = /<!--[\s\S]*?(?:-->|$)|<(nowiki|pre|syntaxhighlight|source|math|code)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
  for (const m of text.matchAll(re)) out.push([m.index!, m.index! + m[0].length]);
  return out;
}

/** Labels of a link as MediaWiki shows it, for the skeleton check. */
function shownLabel(target: string, label: string | undefined): string {
  return label === undefined ? target.replace(/^:/, '') : label;
}

// ───────────────────────────── A: [[:en:X|L]] → [[Y|L]] ─────────────────────────────

/** Labels that mark a deliberate pointer to the English article, not a link to the subject. */
const MARKER_LABEL = /^\s*\(?\s*(?:en|EN|En|انگلیسی|English|ویکی‌پدیای انگلیسی|en\.wikipedia)\s*\)?\s*$/;

export interface Retarget { text: string; applied: number; declined: { at: string; why: string }[] }

/**
 * `map`: canonical en title → fa title. Only `[[:en:…]]` (leading colon, an inline link);
 * `[[en:X]]` without the colon is an interlanguage link in the sidebar and never touched.
 */
export function retargetEnLinks(text: string, map: Map<string, string>): Retarget {
  const opaque = opaqueSpans(text);
  const declined: Retarget['declined'] = [];
  let applied = 0;
  const out = text.replace(linkRe(), (whole, rawTarget: string, label: string | undefined, at: number) => {
    const m = /^\s*:\s*en\s*:\s*(.+?)\s*$/i.exec(rawTarget);
    if (!m) return whole;
    const en = canonicalTitle(m[1]);
    const fa = map.get(en.replace(/#.*$/, ''));
    if (!fa) return whole;
    if (within(opaque, at)) return whole;
    if (en.includes('#')) { declined.push({ at: whole, why: 'پیوند به بخشی از مقالهٔ انگلیسی' }); return whole; }
    if (label === undefined || !label.trim()) { declined.push({ at: whole, why: 'پیوند بدون برچسب' }); return whole; }
    if (MARKER_LABEL.test(label)) { declined.push({ at: whole, why: 'برچسب نشانهٔ ارجاع به ویکی انگلیسی است' }); return whole; }
    // An English {{cite …}} turns Persian digits in its parameters Latin — link targets
    // included — so a Persian-digit title inside a template renders red (task ۱۲).
    if (/[۰-۹]/.test(fa) && insideTemplate(text, at)) {
      declined.push({ at: whole, why: 'عنوان با رقم فارسی درون الگو' }); return whole;
    }
    applied++;
    return canonicalTitle(label) === canonicalTitle(fa) && label.trim() === label ? `[[${label}]]` : `[[${fa}|${label}]]`;
  });
  return { text: out, applied, declined };
}

// ───────────────────────────── R1: [[X]] → [[Y|X]] ─────────────────────────────

/**
 * `map`: canonical red title → fa title. The label the editor typed is kept exactly; a
 * link that had none gets the old target as its label, so the reader sees the same words.
 */
export function retargetRedLinks(text: string, map: Map<string, string>): Retarget {
  const opaque = opaqueSpans(text);
  const declined: Retarget['declined'] = [];
  let applied = 0;
  const out = text.replace(linkRe(), (whole, rawTarget: string, label: string | undefined, at: number) => {
    const t = rawTarget.trim();
    // Namespaced or interwiki (`رده:`, `:en:`, `File:`): never an article near-miss. A
    // prefix with a space in it is part of a title («جک و لوبیای سحرآمیز: داستان واقعی»).
    if (NAMESPACED.test(t)) return whole;
    const hash = t.indexOf('#');
    const base = hash >= 0 ? t.slice(0, hash) : t;
    const fa = map.get(canonicalTitle(base));
    if (!fa) return whole;
    if (within(opaque, at)) return whole;
    if (normalKey(base) !== normalKey(fa)) return whole;           // belt and braces
    if (/[۰-۹]/.test(fa) && insideTemplate(text, at)) {
      declined.push({ at: whole, why: 'عنوان با رقم فارسی درون الگو' }); return whole;
    }
    const shown = label ?? t;
    const newTarget = hash >= 0 ? fa + t.slice(hash) : fa;
    applied++;
    return shown === newTarget ? `[[${newTarget}]]` : `[[${newTarget}|${shown}]]`;
  });
  return { text: out, applied, declined };
}

// ───────────────────────────── T: add a navbox ─────────────────────────────

/**
 * Lines that belong to an article's footer AFTER the navboxes, in fa/en order:
 * authority control, portal bar, sort key, categories, stub templates, interwikis.
 * A navbox goes immediately above the first of these.
 */
const AFTER_NAVBOX = [
  /^\{\{\s*(?:داده‌های کتابخانه‌ای|Authority control|کنترل مستندات)\s*[|}]/i,
  /^\{\{\s*(?:نوار درگاه|درگاه|Portal bar|Portal)\s*[|}]/i,
  /^\{\{\s*(?:DEFAULTSORT|ترتیب پیش‌فرض|ترتیب‌پیش‌فرض)\s*[:|}]/i,
  /^\[\[\s*(?:رده|Category)\s*:/i,
  /^\{\{[^{}|]*(?:-خرد|خرد-|-stub)\s*(?:\|[^{}]*)?\}\}\s*$/i,
  /^\[\[[a-z-]{2,12}:[^\]]+\]\]\s*$/,
];
/** Lines allowed inside the trailing footer block without ending it. */
const FOOTER_LINE = /^\s*$|^<!--.*-->\s*$|^\{\{[^{}]*\}\}\s*$|^\[\[[^\]]+\]\]\s*$|^__[A-Z]+__\s*$/;

export type NavboxResult = { text: string } | { why: string };

/**
 * Insert `{{name}}` on its own line above the first footer anchor. The article must have a
 * footer (at least one category): a page without one is not a finished article, and
 * guessing where its end is would put the box in the middle of a list.
 *
 * `present`: every name the navbox answers to (the template and its redirects), compared
 * after canonicalTitle. A page already calling any of them is left alone.
 */
export function addNavbox(text: string, name: string, present: Set<string>): NavboxResult {
  for (const m of text.matchAll(/\{\{\s*([^{}|\n]+?)\s*(?:\|[^{}]*)?\}\}/g)) {
    const n = canonicalTitle(m[1].replace(/^(?:الگو|Template)\s*:/i, ''));
    if (present.has(n)) return { why: 'جعبهٔ ناوبری از پیش در صفحه هست' };
  }
  const lines = text.split('\n');
  let start = lines.length;
  while (start > 0 && FOOTER_LINE.test(lines[start - 1])) start--;
  let anchor = -1;
  for (let i = start; i < lines.length; i++) {
    if (AFTER_NAVBOX.some(r => r.test(lines[i].trim()))) { anchor = i; break; }
  }
  if (anchor < 0) return { why: 'پایان مقاله (رده‌ها) پیدا نشد' };
  if (!lines.slice(anchor).some(l => /^\[\[\s*(?:رده|Category)\s*:/i.test(l.trim()))) {
    return { why: 'مقاله رده ندارد' };
  }
  const opaque = opaqueSpans(text);
  const offset = lines.slice(0, anchor).reduce((n, l) => n + l.length + 1, 0);
  if (within(opaque, offset)) return { why: 'پایان مقاله درون توضیح پنهان است' };
  lines.splice(anchor, 0, `{{${name}}}`);
  return { text: lines.join('\n') };
}

// ───────────────────────────── the orphan tag ─────────────────────────────

/**
 * Remove every top-level `{{یتیم|…}}` (under any of `aliases`), with its line if nothing
 * else is on that line. A call nested inside another template («مشکلات متعدد») is left for
 * a person: null with a reason.
 */
export function removeOrphanTag(text: string, aliases: Set<string>): { text: string } | { why: string } {
  const opaque = opaqueSpans(text);
  let found = 0, nested = 0;
  const re = /\{\{\s*([^{}|\n]+?)\s*(\|[^{}]*)?\}\}/g;
  const cuts: Span[] = [];
  for (const m of text.matchAll(re)) {
    const n = canonicalTitle(m[1].replace(/^(?:الگو|Template)\s*:/i, ''));
    if (!aliases.has(n)) continue;
    const at = m.index!;
    if (within(opaque, at)) continue;
    if (insideTemplate(text, at)) { nested++; continue; }
    found++;
    let s = at, e = at + m[0].length;
    const ls = text.lastIndexOf('\n', s - 1) + 1;
    const le0 = text.indexOf('\n', e);
    const le = le0 < 0 ? text.length : le0;
    if (!text.slice(ls, s).trim() && !text.slice(e, le).trim()) { s = ls; e = le0 < 0 ? le : le + 1; }
    cuts.push([s, e]);
  }
  if (nested && !found) return { why: 'الگوی یتیم درون الگوی دیگری است' };
  if (!found) return { why: 'الگوی یتیم در متن نیست' };
  let out = text;
  for (const [s, e] of cuts.reverse()) {
    let end = e;
    // A tag on the first line usually has a blank line under it; removing only the tag
    // would leave the page starting with that blank line (the publish gate's
    // whitespace_tail, «کیم کیمون», ۹ دسامبر ۲۰۲۶). Likewise, never leave two blank lines
    // where the tag stood between two paragraphs.
    const prevBlank = s === 0 || out.slice(0, s).endsWith('\n\n');
    if (prevBlank && out.slice(0, s).trim() === '') while (out[end] === '\n') end++;
    else if (prevBlank && out[end] === '\n') end++;
    out = out.slice(0, s) + out.slice(end);
  }
  return { text: out };
}

// ───────────────────────────── M: a prose mention ─────────────────────────────

/**
 * A character that continues a word. Unicode classes, not the Arabic block: «،» and «؛» sit
 * in U+0600–U+06FF too, and treating them as letters skipped «جان بلوم،» as not a whole word.
 * Combining marks (harakat) continue a word as well.
 */
const PERSIAN_OR_WORD = /[\p{L}\p{N}\p{M}\u200c\-‐‑]/u;
/** Sections whose text is bibliography or navigation, never prose to link in. */
const NON_PROSE_SECTION = /^(?:منابع|پانویس|پانوشت|یادداشت|کتاب‌شناسی|کتابشناسی|پیوند به بیرون|پیوند(?:\s|‌)?های بیرونی|جستارهای وابسته|منبع|برای مطالعهٔ بیشتر|برای مطالعه بیشتر|مطالعهٔ بیشتر)/;

/**
 * Regions of `text` where a mention may NOT be linked: templates (infoboxes, citations,
 * quotations), refs, links, headings, files and galleries, tables' header cells, comments,
 * blockquotes, bold-italic markup's interior is fine. Plus whole bibliography sections.
 */
export function noLinkSpans(text: string): Span[] {
  const out: Span[] = [...opaqueSpans(text)];
  // templates, brace-balanced
  let depth = 0, start = -1;
  for (let i = 0; i < text.length - 1; i++) {
    const two = text[i] + text[i + 1];
    if (two === '{{') { if (!depth) start = i; depth++; i++; }
    else if (two === '}}' && depth) { depth--; i++; if (!depth) out.push([start, i + 1]); }
  }
  if (depth) out.push([start, text.length]);
  for (const m of text.matchAll(/<ref\b[^>]*\/>|<ref\b[^>]*>[\s\S]*?<\/ref\s*>|<(blockquote|gallery|poem|timeline|imagemap)\b[^>]*>[\s\S]*?<\/\1\s*>|\[\[[^\]]*\]\]|^=+[^\n]*=+\s*$|^!.*$/gim)) {
    out.push([m.index!, m.index! + m[0].length]);
  }
  // bibliography and navigation sections, to the next heading of the same or higher level
  for (const m of text.matchAll(/^(=+)\s*([^=\n]+?)\s*\1\s*$/gm)) {
    if (!NON_PROSE_SECTION.test(m[2].trim())) continue;
    const lvl = m[1].length;
    const rest = text.slice(m.index! + m[0].length);
    const next = new RegExp(`^={1,${lvl}}[^=]`, 'm').exec(rest);
    out.push([m.index!, next ? m.index! + m[0].length + next.index : text.length]);
  }
  return out;
}

export interface Mention { at: number; length: number; name: string; context: string }

/**
 * The FIRST occurrence of any of `names` in linkable prose, as a whole word: the character
 * before and after must not be a letter, digit or ZWNJ («تهرانی» is not «تهران»). Null when
 * there is none, or when the first occurrence of the name is somewhere a link cannot go —
 * the rule is «link at first mention» (lessons/persian-conventions/person-link-must-be-at-
 * first-mention.md), and a link further down would not be at the first mention.
 */
export function findMention(text: string, names: string[]): Mention | null {
  const blocked = noLinkSpans(text);
  let best: Mention | null = null;
  for (const name of names) {
    if (name.length < 3) continue;
    let from = 0;
    for (;;) {
      const at = text.indexOf(name, from);
      if (at < 0) break;
      from = at + 1;
      const before = at > 0 ? text[at - 1] : ' ';
      const after = text[at + name.length] ?? ' ';
      if (PERSIAN_OR_WORD.test(before) || PERSIAN_OR_WORD.test(after)) continue;
      if (within(blocked, at)) break;     // first whole-word mention is unlinkable: give up on this name
      if (!best || at < best.at) best = { at, length: name.length, name, context: contextAround(text, at, name.length) };
      break;
    }
  }
  return best;
}

/** ~60 characters either side, for checking at apply time that the sentence is unchanged. */
export function contextAround(text: string, at: number, len: number): string {
  return text.slice(Math.max(0, at - 60), Math.min(text.length, at + len + 60));
}

export function linkMention(text: string, m: Mention, target: string): string {
  const shown = text.slice(m.at, m.at + m.length);
  const link = canonicalTitle(shown) === canonicalTitle(target) ? `[[${shown}]]` : `[[${target}|${shown}]]`;
  return text.slice(0, m.at) + link + text.slice(m.at + m.length);
}

// ───────────────────────────── the invariant ─────────────────────────────

/**
 * What a reader sees, roughly: links reduced to their labels, the orphan tag and the
 * inserted navbox lines removed. Two texts with the same skeleton differ only in link
 * targets and in those two lines.
 */
export function skeleton(text: string, opts: { tagAliases: Set<string>; navboxes: Set<string> }): string {
  let s = text.replace(linkRe(), (_w, t: string, l: string | undefined) => shownLabel(t.trim(), l));
  s = s.split('\n').filter(line => {
    const m = /^\s*\{\{\s*([^{}|\n]+?)\s*(?:\|[^{}]*)?\}\}\s*$/.exec(line);
    if (!m) return true;
    const n = canonicalTitle(m[1].replace(/^(?:الگو|Template)\s*:/i, ''));
    return !opts.navboxes.has(n) && !opts.tagAliases.has(n);
  }).join('\n');
  s = s.replace(/\{\{\s*([^{}|\n]+?)\s*(\|[^{}]*)?\}\}/g, (w, n: string) =>
    opts.tagAliases.has(canonicalTitle(n.replace(/^(?:الگو|Template)\s*:/i, ''))) ? '' : w);
  return s;
}

/** Article-namespace link targets in `text`, canonical, without fragments. */
export function linkTargets(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(linkRe())) {
    const t = m[1].trim();
    if (NAMESPACED.test(t)) continue;
    out.add(canonicalTitle(t.replace(/#.*$/, '')));
  }
  out.delete('');
  return out;
}
