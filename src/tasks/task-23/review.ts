/**
 * وظیفهٔ ۲۳ — part 4: prose mentions wait for a person.
 *
 *   کاربر:MamouriBot/وظیفه ۲۳/بازبینی
 *
 * A row proposes ONE link: in article S, the first prose mention of the orphan O's name
 * becomes a link to O. The evidence is that S's en counterpart links O's en counterpart.
 * Only a reviewer's «بله» lets the bot write it; «نه» means never propose that pair again;
 * an empty answer means nothing at all, however long it stays empty.
 *
 * The page renders a store on disk (`$BOT_STATE_DIR/deorphan.review.json`) and is read
 * back before every rewrite, so an answer given on the wiki is merged into the store
 * before the page is regenerated (task ۱۹'s pattern, and task ۳'s lesson about a report
 * page that overwrote itself).
 */
import { createHash } from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';

export const REVIEW_PAGE = 'کاربر:MamouriBot/وظیفه ۲۳/بازبینی';
export const ROW_TEMPLATE_PAGE = `${REVIEW_PAGE}/سطر`;

export type Decision = '' | 'yes' | 'no';
/** `applied`: the link is in the article. `stale`: the sentence changed; not retried. */
export type State = 'open' | 'applied' | 'stale';

export interface Row {
  id: string;
  orphan: string;
  source: string;
  name: string;        // the words that will become the link
  context: string;     // the wikitext around them when proposed; must still match to apply
  enSource: string;
  enOrphan: string;
  decision: Decision;
  /** who answered, from the review page's history, filled when the bot acts on it */
  answeredBy?: string;
  state: State;
  added: number;
}

export const storePath = () => join(process.env.BOT_STATE_DIR ?? '.state', 'deorphan.review.json');
export const rowId = (orphan: string, source: string) =>
  createHash('sha1').update(`${orphan}\n${source}`).digest('hex').slice(0, 10);

export function loadStore(): Row[] {
  const p = storePath();
  if (!existsSync(p)) return [];
  const raw = JSON.parse(readFileSync(p, 'utf8'));
  if (!Array.isArray(raw?.rows)) throw new Error(`${p} is not a review store; refusing to overwrite it`);
  return raw.rows;
}
export function saveStore(rows: Row[]) {
  const p = storePath();
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify({ rows }, null, 1));
}

export function readDecisions(pageText: string): Map<string, Decision> {
  const out = new Map<string, Decision>();
  for (const m of pageText.matchAll(/\|\s*شناسه\s*=\s*([0-9a-f]{10})\s*\|\s*وضعیت\s*=\s*([^|}\n]*)/g)) {
    const v = m[2].trim();
    out.set(m[1], /^(?:بله|آری|yes|درست)$/i.test(v) ? 'yes' : /^(?:نه|خیر|no|نادرست)$/i.test(v) ? 'no' : '');
  }
  return out;
}

/** A decision on the page always wins over the store: the page is where people answer. */
export function mergeDecisions(rows: Row[], decisions: Map<string, Decision>): Row[] {
  return rows.map(r => decisions.has(r.id) ? { ...r, decision: decisions.get(r.id)! } : r);
}

/** Add fresh proposals, never one already rejected or already in the store. */
export function addRows(rows: Row[], fresh: Omit<Row, 'id' | 'decision' | 'state' | 'added'>[], now = Date.now()): Row[] {
  const have = new Set(rows.map(r => r.id));
  const out = [...rows];
  for (const f of fresh) {
    const id = rowId(f.orphan, f.source);
    if (have.has(id)) continue;
    have.add(id);
    out.push({ ...f, id, decision: '', state: 'open', added: now });
  }
  return out;
}

/** Rows the bot may act on now. */
export const approved = (rows: Row[]) => rows.filter(r => r.decision === 'yes' && r.state === 'open');
export const rejectedPairs = (rows: Row[]) => new Set(rows.filter(r => r.decision === 'no').map(r => r.id));

const faDigits = (n: number) => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

/** Wikitext shown to the reviewer: the sentence, the name in bold, markup made inert. */
export function showContext(row: Row): string {
  // Only the line the name is on, and inside a table row only its cell: table and list
  // markup around it tells a reviewer nothing (the first dry run showed whole squad rows).
  const at = row.context.indexOf(row.name);
  if (at >= 0) {
    let s = row.context.lastIndexOf('\n', at) + 1;
    let e = row.context.indexOf('\n', at + row.name.length);
    if (e < 0) e = row.context.length;
    const cellS = row.context.lastIndexOf('||', at), cellE = row.context.indexOf('||', at + row.name.length);
    if (cellS >= s) s = cellS + 2;
    if (cellE >= 0 && cellE < e) e = cellE;
    const line = row.context.slice(s, e).replace(/^[\s|!*#:;-]+/, '');
    if (line.includes(row.name)) row = { ...row, context: line };
  }
  const i = row.context.indexOf(row.name);
  // Refs are shown as a marker, not as text: the publish gate reads `<ref name=…/>` even
  // inside <nowiki> as a reuse with no definition, and a reviewer gains nothing from them.
  const esc = (s: string) => {
    const x = s.replace(/<ref\b[^>]*\/>|<ref\b[^>]*>[\s\S]*?(?:<\/ref\s*>|$)|^[\s\S]*?<\/ref\s*>|<ref\b[^>]*$/gi, '')
      .replace(/\n/g, ' ').replace(/<\/?nowiki>/g, '').replace(/\|/g, '&#124;');
    return x.trim() ? `<nowiki>${x}</nowiki>` : '';
  };
  if (i < 0) return esc(row.context);
  return `…${esc(row.context.slice(0, i))}'''${esc(row.name)}'''${esc(row.context.slice(i + row.name.length))}…`;
}

/**
 * Open rows, oldest first, at most `pageSize` of them; answered rows stay listed until the
 * bot has acted on them, so a reviewer sees their answer was taken.
 */
export function renderPage(rows: Row[], today: string, pageSize = 200): string {
  const open = rows.filter(r => r.state === 'open' && r.decision !== 'no');
  const shown = open.slice().sort((a, b) => a.added - b.added || a.id.localeCompare(b.id)).slice(0, pageSize);
  const waiting = open.filter(r => r.decision === '').length;
  const out = [
    'در هر سطر، نام مقاله‌ای که هیچ مقالهٔ دیگری به آن پیوند نمی‌دهد در متن مقالهٔ دیگری آمده است، '
      + 'و نسخهٔ انگلیسی همان دو مقاله به هم پیوند دارند. اگر واژهٔ پررنگ در آن جمله به همان مقاله '
      + 'اشاره دارد، «وضعیت» را «بله» کنید تا همان واژه به مقاله پیوند داده شود؛ اگر نه، «نه» بنویسید '
      + 'تا دیگر پیشنهاد نشود. سطر بی‌پاسخ هرگز اعمال نمی‌شود.',
    '',
    `آخرین به‌روزرسانی: ${today}؛ ${faDigits(waiting)} مورد در انتظار پاسخ.`,
    '',
  ];
  if (!shown.length) { out.push('در حال حاضر پیشنهادی برای بازبینی نیست.'); return out.join('\n') + '\n'; }
  out.push('{| class="wikitable"', '! مقالهٔ یتیم !! در مقالهٔ !! جمله !! شاهد (ویکی‌پدیای انگلیسی) !! وضعیت');
  for (const r of shown) {
    out.push('|-');
    out.push(`| [[${r.orphan}]] || [[${r.source}]] || ${showContext(r)} || `
      + `[[:en:${r.enSource}|${r.enSource}]] ← [[:en:${r.enOrphan}|${r.enOrphan}]] || `
      + `{{${ROW_TEMPLATE_PAGE}|شناسه=${r.id}|وضعیت=${r.decision === 'yes' ? 'بله' : ''}}}`);
  }
  out.push('|}');
  return out.join('\n') + '\n';
}

export const ROW_TEMPLATE = `<includeonly>{{#switch:{{{وضعیت|}}}|بله=<span style="color:#14866d">✔ تأیید شد؛ پیوند داده می‌شود</span>|نه=<span style="color:#d33">✘ رد شد</span>|#default=<span style="color:#72777d">در انتظار پاسخ («بله» یا «نه»)</span>}}</includeonly><noinclude>سطر صفحهٔ [[کاربر:MamouriBot/وظیفه ۲۳/بازبینی]].</noinclude>`;
