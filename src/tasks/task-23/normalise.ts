/**
 * وظیفهٔ ۲۳ — the near-miss normal form (signal R1).
 *
 * Two titles are "the same title typed differently" when they differ ONLY in:
 *   - ZWNJ versus a space (or nothing between the two parts being a space on one side
 *     and a ZWNJ on the other)
 *   - Arabic letter forms: ي→ی, ك→ک, ة→ه, ۀ→ه, أ/إ→ا
 *   - digit script: Latin and Arabic-Indic digits → Persian
 *   - `_` versus a space, and the case of a Latin first letter (MediaWiki's own rule)
 *
 * Deliberately NOT included: removing a space altogether. Measured ۹ دسامبر ۲۰۲۶, a red link
 * that matches an orphan only once its space is dropped was right about half the time:
 * `[[شی را]]` (She-Ra) on «کلیمانجارو» would have become «شیرا», and `[[نیو برگ]]` on
 * «دانشگاه جرج فاکس» a Dutch village. ZWNJ↔space is safe because Persian uses the two
 * interchangeably inside one word; dropping a space joins two words into a different one.
 */

const LETTERS: Record<string, string> = {
  'ي': 'ی', 'ى': 'ی', 'ك': 'ک', 'ة': 'ه', 'ۀ': 'ه', 'أ': 'ا', 'إ': 'ا',
};
const DIGITS_FA = '۰۱۲۳۴۵۶۷۸۹';

/** MediaWiki's title form: `_` is a space, runs of spaces collapse, Latin first letter upper. */
export function canonicalTitle(t: string): string {
  const s = t.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function normalKey(title: string): string {
  let s = canonicalTitle(title);
  s = s.replace(/[يىكةۀأإ]/g, c => LETTERS[c]);
  s = s.replace(/[0-9]/g, d => DIGITS_FA[Number(d)]);
  s = s.replace(/[٠-٩]/g, d => DIGITS_FA[d.charCodeAt(0) - 0x660]);
  // ZWNJ and space are one separator. Other invisible marks (ZWJ, LRM, RLM) are dropped:
  // they never distinguish two titles a reader could tell apart.
  s = s.replace(/[\u200d\u200e\u200f]/g, '').replace(/\u200c/g, ' ').replace(/ +/g, ' ').trim();
  return s;
}

/**
 * True when `red` is a near-miss of `orphan` under exactly the rules above, and the two
 * are not already the same title (then the link would be blue, not red).
 */
export function isNearMiss(red: string, orphan: string): boolean {
  return canonicalTitle(red) !== canonicalTitle(orphan) && normalKey(red) === normalKey(orphan);
}
