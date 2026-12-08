/**
 * وظیفهٔ ۲۲ — the pure part: ISBN validation (a port of the fa CS1 module's own check), the
 * repair ladder, and the per-citation rewrite. No network; `isbn-cleanup.ts` wires it in.
 *
 * WHAT THE MODULE DOES (پودمان:Citation/CS1/fa + /Identifiers + /Utilities, read ۷ دسامبر ۲۰۲۶)
 *
 *  - `((…))` around an identifier is CS1's accept-as-written markup. `has_accept_as_written`
 *    strips it, and `isbn()` then skips every test (checksum, length, characters, the
 *    ISBN/date test) but still adds «نگهداری یادکرد:خطاهای شابک چشم‌پوشی‌شده».
 *  - `|شابک نادرست=` / `|ignore-isbn-error=` is a fa-only compat block in the main module: on
 *    an affirmative value it wraps every ISBN parameter in `((…))`, and on ANY value it
 *    consumes the flag so it is not reported as unknown. So replacing the flag with the
 *    markup renders byte-identically; this was checked by rendering both.
 *  - Persian and Arabic-Indic digits are converted before the check and shown as Persian
 *    either way, so they are never an error and never something to change.
 *
 * `engineCheck` below is that `isbn()` function, minus the ISBN/date test (which depends on
 * the citation's year and which no repair here can change).
 */
import { citationKind, inSpans, opaqueSpans, parseParams, templateSpans, type Param } from '../task-19/wikitext.js';

export type Reason = 'ok' | 'char' | 'length' | 'form' | 'check' | 'group' | 'prefix';

const WESTERN: Record<string, string> = {};
'۰۱۲۳۴۵۶۷۸۹'.split('').forEach((c, i) => { WESTERN[c] = String(i); });
'٠١٢٣٤٥٦٧٨٩'.split('').forEach((c, i) => { WESTERN[c] = String(i); });
export const toWestern = (s: string) => s.replace(/[۰-۹٠-٩]/g, c => WESTERN[c]);

/** Lua `%s` in Scribunto's byte-string library: ASCII whitespace only. */
const LUA_SPACE = ' \\t\\n\\r\\f\\v';
const BAD_CHAR = new RegExp(`[^${LUA_SPACE}\\-0-9X]`);
const STRIP = new RegExp(`[${LUA_SPACE}-]`, 'g');

function validIsxn10(id: string): boolean {
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (10 - i) * (id[i] === 'X' ? 10 : Number(id[i]));
  return sum % 11 === 0;
}
function validIsxn13(id: string): boolean {
  let sum = 0;
  for (let i = 0; i < 13; i++) sum += (i % 2 === 0 ? 1 : 3) * Number(id[i]);
  return sum % 10 === 0;
}

/** The module's verdict on an ISBN value, as `Identifiers.isbn()` computes it. */
export function engineCheck(value: string): Reason {
  const s = toWestern(value);
  if (BAD_CHAR.test(s)) return 'char';
  const id = s.replace(STRIP, '');
  if (id.length !== 10 && id.length !== 13) return 'length';
  if (id.length === 10) {
    if (!/^\d*X?$/.test(id)) return 'form';
    if (!validIsxn10(id)) return 'check';
    if (/^63[01]/.test(id)) return 'group';
    return 'ok';
  }
  if (!/^\d+$/.test(id)) return 'char';
  if (!/^97[89]/.test(id)) return 'prefix';
  if (/^9790/.test(id)) return 'group';
  return validIsxn13(id) ? 'ok' : 'check';
}

/**
 * `Identifiers.ismn()`: 13 digits, 9790 prefix, ISBN-13 checksum. Unlike `isbn()` it does
 * NOT convert Persian digits first, so `|ismn=۹۷۹۰…` is an error on the live module
 * (rendered ۷ دسامبر ۲۰۲۶) even though it displays the same as `|ismn=9790…`.
 */
export function isValidIsmn(value: string): boolean {
  const id = value.replace(STRIP, '');
  return /^9790\d{9}$/.test(id) && validIsxn13(id);
}

/** The digits of a valid ISBN as ISBN-13, so the two forms of one book compare equal. */
export function asIsbn13(value: string): string | null {
  if (engineCheck(value) !== 'ok') return null;
  const id = toWestern(value).replace(STRIP, '');
  if (id.length === 13) return id;
  const d12 = '978' + id.slice(0, 9);
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += (i % 2 === 0 ? 1 : 3) * Number(d12[i]);
  return d12 + String((10 - (sum % 10)) % 10);
}

// ---------------------------------------------------------------------------
// Repairs. Each returns a candidate; the ladder accepts it only if the module would.
// ---------------------------------------------------------------------------

const BIDI = /[\u200c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const DASHES = /[\u2010-\u2015\u2212\ufe58\ufe63\uff0d]/g;
const ODD_SPACE = /[\u00a0\u2007\u2009\u202f]/g;
const LABEL_HEAD = /^\s*(?:ISBN|isbn|Isbn|شابک)(?:[-\s]?1[03])?\s*[:：]?\s*/;
const LABEL_TAIL = /\s*[:：]?\s*(?:ISBN|isbn|شابک)\s*$/;
const DIR_TEMPLATES = /\{\{\s*(?:چر|رچ)\s*\}\}/g;

/**
 * Formatting only: what was typed around or between the digits. Never adds, removes or
 * reorders a digit, and keeps the digit script (Persian stays Persian).
 */
export function tidy(value: string): string {
  let v = value.replace(DIR_TEMPLATES, '').replace(BIDI, '');
  for (let i = 0; i < 3; i++) {
    const before = v;
    v = v.replace(LABEL_HEAD, '').replace(LABEL_TAIL, '');
    if (v === before) break;
  }
  v = v.replace(DASHES, '-').replace(ODD_SPACE, '-').replace(/٬/g, '-');
  v = v.replace(/[.,،;؛]+\s*$/, '').trim();
  v = v.replace(/x$/, 'X');
  return v;
}

/** `{{formatnum:978…}}`, which turns the ISBN into a grouped number before the module sees it. */
export function unwrapFormatnum(value: string): string | null {
  const m = /^\{\{\s*formatnum\s*:\s*([^{}|]*?)\s*\}\}$/i.exec(value.trim());
  return m ? m[1] : null;
}

/** Registration-group prefixes whose appearance at the END is the mark of a reversed ISBN. */
const PREFIX_GROUPS = new Set(['964', '600', '622', '978', '979']);

/**
 * Groups typed in reverse order, as happens when an ISBN is typed into a right-to-left
 * field: `٠-۵-٩١١٣١-٩٦٤` for `۹۶۴-۹۱۱۳۱-۵-۰`. Only tried when the LAST group is a known
 * prefix (964/600/622, or 978/979). A reversed group order that happens to checksum
 * without that signal would be a guess.
 */
export function reverseGroups(value: string): string | null {
  const groups = value.split(/\s*-\s*/);
  if (groups.length < 3 || groups.some(g => !/^[0-9۰-۹٠-٩]+[Xx]?$|^[Xx]$/.test(g))) return null;
  if (!PREFIX_GROUPS.has(toWestern(groups[groups.length - 1]))) return null;
  return [...groups].reverse().join('-');
}

/** Two forms of the same book in one field (`0-8179-8421-6, 9780817984212`): the ISBN-13 one. */
export function dedupeSameBook(value: string): string | null {
  const v = value.replace(DIR_TEMPLATES, '').replace(BIDI, '');
  const parts = v.split(/\s*[,،;؛/]\s*|\s+(?:و|and|or|یا)\s+/).map(p => tidy(p)).filter(Boolean);
  if (parts.length < 2) return null;
  const keys = parts.map(asIsbn13);
  if (keys.some(k => k === null) || new Set(keys).size !== 1) return null;
  return parts.find(p => toWestern(p).replace(STRIP, '').length === 13) ?? parts[0];
}

export type Fix = 'tidy' | 'formatnum' | 'reversed' | 'dedupe' | 'wrap';

export interface Repair { value: string; fix: Fix }

/**
 * The ladder. `null` = nothing safe to do. Rungs are ordered from the least change to
 * the most, and each result must pass `engineCheck`.
 */
export function repair(value: string): Repair | null {
  const v = value.trim();
  if (engineCheck(v) === 'ok') return null;
  const fn = unwrapFormatnum(v);
  if (fn !== null) {
    const t = tidy(fn);
    if (engineCheck(t) === 'ok') return { value: t, fix: 'formatnum' };
    const d = dedupeSameBook(fn);
    if (d) return { value: d, fix: 'formatnum' };
    return null;
  }
  const t = tidy(v);
  // Reversal first. An ISBN-10's checksum does not change when its digits are reversed
  // (Σ(i+1)dᵢ = 11·Σdᵢ − Σ(10−i)dᵢ), so `۰-۰۷۴۶-۰۶-۹۶۴` passes the module's check once its
  // dashes are fixed, while still being backwards. A last group of three digits cannot
  // be a check digit, so when reversal yields a valid ISBN it is the right reading.
  const r = reverseGroups(t);
  if (r && engineCheck(r) === 'ok') return { value: r, fix: 'reversed' };
  if (t !== v && engineCheck(t) === 'ok') return { value: t, fix: 'tidy' };
  const d = dedupeSameBook(v);
  if (d) return { value: d, fix: 'dedupe' };
  return null;
}

/**
 * A valid ISMN typed into the ISBN field. Left as it is and reported: the citation is of a
 * book, and the book may carry an ISBN of its own, which only a person can look up
 * (Huji, BRFA ۸ دسامبر ۲۰۲۶).
 */
export function looksLikeIsmn(value: string): boolean {
  return isValidIsmn(toWestern(tidy(value)));
}

// ---------------------------------------------------------------------------
// Citations
// ---------------------------------------------------------------------------

/** The ISBN parameter names, exactly as the module's compat block and Configuration list them. */
export const ISBN_KEYS = new Set(['شابک', 'شابک13', 'isbn', 'ISBN', 'isbn13', 'ISBN13']);
export const FLAG_KEYS = new Set(['شابک نادرست', 'ignore-isbn-error']);
const ISMN_KEYS = new Set(['ismn', 'ISMN', 'شام']);
/** `mw.ustring.lower(trim(v))` compared against this list in the compat block. */
const AFFIRMATIVE = new Set(['بله', 'آری', 'درست', 'yes', 'true', 'y', '1']);

const keyOf = (p: Param) => (p.key ?? '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();

export interface Unresolved { key: string; value: string; reason: Reason | 'flag-value' | 'markup' | 'ismn' }

export interface CiteChange { before: string; after: string; fixes: (Fix | 'flag')[] }

export interface PageResult {
  text: string;
  changed: boolean;
  changes: CiteChange[];
  unresolved: Unresolved[];
  /** citations left alone because they contain another citation */
  nested: number;
}

function hasOtherMarkup(v: string): boolean {
  return /<!--|<ref|\[\[|\{\{(?!\s*(?:(?:چر|رچ)\s*\}\}|formatnum\s*:))/i.test(v);
}

/** Rewrite one citation call. Returns null when nothing changes. */
export function fixCitation(call: string): { after: string; fixes: (Fix | 'flag')[]; unresolved: Unresolved[] } {
  const params = parseParams(call);
  const fixes: (Fix | 'flag')[] = [];
  const unresolved: Unresolved[] = [];
  const flags = params.filter(p => FLAG_KEYS.has(keyOf(p)));
  const affirmative = flags.some(p => AFFIRMATIVE.has(p.value.toLowerCase()));

  // Edits as [start, end, replacement] on `call`, applied right to left.
  const edits: [number, number, string][] = [];

  for (const p of params) {
    if (!ISBN_KEYS.has(keyOf(p)) || p.value === '') continue;
    const v = p.value;
    if (/^\(\(.+\)\)$/s.test(v)) continue;
    if (hasOtherMarkup(v)) {
      if (engineCheck(v) !== 'ok') unresolved.push({ key: keyOf(p), value: v, reason: 'markup' });
      continue;
    }
    // Under an affirmative flag an ISMN is wrapped like any other value: the flag already
    // hid its error, so the wrap renders the same.
    if (!affirmative && looksLikeIsmn(v)) {
      unresolved.push({ key: keyOf(p), value: v, reason: 'ismn' });
      continue;
    }
    const r = repair(v);
    if (r) {
      edits.push([p.vStart, p.vEnd, r.value]);
      fixes.push(r.fix);
    } else if (affirmative && engineCheck(v) !== 'ok') {
      edits.push([p.vStart, p.vEnd, `((${v}))`]);
      fixes.push('wrap');
    } else if (engineCheck(v) !== 'ok') {
      unresolved.push({ key: keyOf(p), value: v, reason: engineCheck(v) });
    }
  }

  for (const f of flags) {
    // A number in the flag is an ISBN typed into the wrong field. Removing the flag
    // would lose it, so it is left for a person.
    if (!AFFIRMATIVE.has(f.value.toLowerCase()) && /[0-9۰-۹٠-٩]/.test(f.value)) {
      unresolved.push({ key: keyOf(f), value: f.value, reason: 'flag-value' });
      continue;
    }
    const segEnd = f.at + 1 + f.raw.length;
    const idx = params.indexOf(f);
    if (idx === params.length - 1) {
      // The last parameter: what closed the call (`بله}}`, `بله\n}}`) closes it after the
      // removal too, instead of the previous parameter's trailing space.
      const tail = f.raw.length - f.raw.trimEnd().length;
      const from = idx > 0 ? params[idx - 1].vEnd : f.at;
      edits.push([from, segEnd - tail, '']);
    } else {
      edits.push([f.at, segEnd, '']);
    }
    fixes.push('flag');
  }

  if (!edits.length) return { after: call, fixes: [], unresolved };
  edits.sort((a, b) => b[0] - a[0]);
  let out = call;
  for (const [s, e, rep] of edits) out = out.slice(0, s) + rep + out.slice(e);
  return { after: out, fixes, unresolved };
}

/** Top-level citation calls with no citation inside them, outside comments and `<nowiki>`. */
export function citationCalls(text: string): { leaves: [number, number][]; nested: number } {
  const opaque = opaqueSpans(text);
  const { calls } = templateSpans(text, opaque);
  const cites = calls.filter(c => citationKind(c.name) !== null && !inSpans(opaque, c.start));
  const leaves: [number, number][] = [];
  let nested = 0;
  for (const c of cites) {
    const inner = cites.some(o => o !== c && o.start > c.start && o.end <= c.end);
    if (inner) { nested++; continue; }
    leaves.push([c.start, c.end]);
  }
  // A leaf inside a non-leaf citation is still safe to edit: only the non-leaf is skipped,
  // and leaves never overlap one another.
  return { leaves: leaves.sort((a, b) => a[0] - b[0]), nested };
}

export function fixPage(text: string): PageResult {
  const { leaves, nested } = citationCalls(text);
  const changes: CiteChange[] = [];
  const unresolved: Unresolved[] = [];
  let out = '', last = 0;
  for (const [s, e] of leaves) {
    const call = text.slice(s, e);
    const r = fixCitation(call);
    unresolved.push(...r.unresolved);
    out += text.slice(last, s) + r.after;
    last = e;
    if (r.after !== call) changes.push({ before: call, after: r.after, fixes: r.fixes });
  }
  out += text.slice(last);
  return { text: out, changed: out !== text, changes, unresolved, nested };
}

/**
 * The page with every ISBN, ISMN and flag parameter of every citation removed. An edit by
 * this task must leave it byte-identical: that is the proof nothing else was touched.
 */
export function skeleton(text: string): string {
  const { leaves } = citationCalls(text);
  let out = '', last = 0;
  for (const [s, e] of leaves) {
    const call = text.slice(s, e);
    const params = parseParams(call);
    let c = call;
    const cut = params.filter(p => {
      const k = keyOf(p);
      return ISBN_KEYS.has(k) || ISMN_KEYS.has(k) || FLAG_KEYS.has(k);
    }).sort((a, b) => b.at - a.at);
    for (const p of cut) c = c.slice(0, p.at) + c.slice(p.at + 1 + p.raw.length);
    out += text.slice(last, s) + c.replace(/\s+(?=\}\}$)/, '');
    last = e;
  }
  return out + text.slice(last);
}
