/**
 * وظیفهٔ ۲۳ — what the replica knows: the orphans, and the evidence for linking them.
 *
 * Every query here was timed on the analytics replica on ۹ دسامبر ۲۰۲۶ over the ssh backend:
 *
 *   orphans()        ~2 min, 255,883 rows
 *   enLinkPairs()    ~15 s, 159,213 rows (of which 1,209 orphans)
 *   redLinks()       chunked by lt_id; the unchunked scan returned 2.04M rows, too many to
 *                    hold in a 512Mi Toolforge job alongside everything else
 *   navboxLinks()    ~2.5 min
 *
 * The replicas refuse `CREATE TEMPORARY TABLE` (ERROR 1044), so every query is one SELECT
 * with NOT EXISTS. The ssh backend writes each query to the same file on the bastion: run
 * them one after another, never concurrently.
 */
import { queryRows, type Backend } from '../../lib/replica.js';
import { canonicalTitle, normalKey } from './normalise.js';

const t = (s: string) => s.replace(/_/g, ' ');

/** A link from a non-redirect, non-disambiguation article counts; nothing else does. */
const COUNTING_SOURCE = `src.page_is_redirect = 0
      AND NOT EXISTS (SELECT 1 FROM page_props sp WHERE sp.pp_page = src.page_id AND sp.pp_propname = 'disambiguation')`;

export const ORPHANS_SQL = `
SELECT p.page_title AS title,
  (SELECT ll_title FROM langlinks WHERE ll_from = p.page_id AND ll_lang = 'en' LIMIT 1) AS en,
  (SELECT pp_value FROM page_props WHERE pp_page = p.page_id AND pp_propname = 'wikibase_item') AS item
FROM page p
WHERE p.page_namespace = 0 AND p.page_is_redirect = 0
  AND NOT EXISTS (SELECT 1 FROM page_props dp WHERE dp.pp_page = p.page_id AND dp.pp_propname = 'disambiguation')
  AND NOT EXISTS (
    SELECT 1 FROM linktarget lt
    JOIN pagelinks pl ON pl.pl_target_id = lt.lt_id AND pl.pl_from_namespace = 0
    JOIN page src ON src.page_id = pl.pl_from
    WHERE lt.lt_namespace = 0 AND lt.lt_title = p.page_title AND src.page_id <> p.page_id
      AND ${COUNTING_SOURCE})
  AND NOT EXISTS (
    SELECT 1 FROM redirect rd
    JOIN page r ON r.page_id = rd.rd_from AND r.page_namespace = 0
    JOIN linktarget lt ON lt.lt_namespace = 0 AND lt.lt_title = r.page_title
    JOIN pagelinks pl ON pl.pl_target_id = lt.lt_id AND pl.pl_from_namespace = 0
    JOIN page src ON src.page_id = pl.pl_from
    WHERE rd.rd_namespace = 0 AND rd.rd_title = p.page_title AND src.page_id <> p.page_id
      AND ${COUNTING_SOURCE})`;

export interface Orphan { title: string; en: string | null; item: string | null }

export async function orphans(mode: Backend = 'auto'): Promise<Map<string, Orphan>> {
  const rows = await queryRows(ORPHANS_SQL, { mode });
  // A wiki with no orphans at all would be extraordinary; an empty answer is a failure.
  if (rows.length < 1000) throw new Error(`replica gave only ${rows.length} orphans — refusing to trust that`);
  return new Map(rows.map(r => [t(r.title), { title: t(r.title), en: r.en || null, item: r.item || null }]));
}

/**
 * A: an article with `[[:en:X|…]]` where X's fa article (by the fa page's own langlink) is
 * an orphan. The join is on `langlinks` of the ORPHAN, so the fa↔en pair is the one fa
 * itself records — the same pair Wikidata gives, read from the fa side.
 */
export const EN_PAIRS_SQL = `
SELECT src.page_title AS src, src.page_namespace AS ns, o.page_title AS orphan, iwl_title AS en
FROM iwlinks
JOIN page src ON src.page_id = iwl_from AND src.page_namespace IN (0, 10) AND src.page_is_redirect = 0
JOIN langlinks ll ON ll.ll_lang = 'en' AND ll.ll_title = REPLACE(iwl_title, '_', ' ')
JOIN page o ON o.page_id = ll.ll_from AND o.page_namespace = 0 AND o.page_is_redirect = 0
WHERE iwl_prefix = 'en' AND o.page_id <> src.page_id
  AND NOT EXISTS (SELECT 1 FROM page_props WHERE pp_page = src.page_id AND pp_propname = 'disambiguation')`;

export interface EnPair { src: string; orphan: string; en: string }

export async function enLinkPairs(orphanSet: Map<string, Orphan>, mode: Backend = 'auto'): Promise<EnPair[]> {
  const rows = await queryRows(EN_PAIRS_SQL, { mode });
  return rows
    .map(r => ({ src: (r.ns === '10' ? 'الگو:' : '') + t(r.src), orphan: t(r.orphan), en: canonicalTitle(r.en) }))
    .filter(r => orphanSet.has(r.orphan));
}

/**
 * R1: red link titles (no page of that name in ns0) that link from an article or template,
 * in `lt_id` chunks. Only titles whose normal form matches exactly ONE orphan are kept, so
 * the 2M-row result never sits in memory at once.
 */
export async function nearMissRedLinks(
  orphanSet: Map<string, Orphan>, mode: Backend = 'auto', chunk = 3_000_000,
): Promise<{ red: string; orphan: string; ambiguous?: string[] }[]> {
  const byKey = new Map<string, string[]>();
  for (const o of orphanSet.keys()) {
    const k = normalKey(o);
    byKey.set(k, [...(byKey.get(k) ?? []), o]);
  }
  const max = Number((await queryRows('SELECT MAX(lt_id) AS m FROM linktarget', { mode }))[0].m);
  const out: { red: string; orphan: string; ambiguous?: string[] }[] = [];
  for (let lo = 0; lo <= max; lo += chunk) {
    const rows = await queryRows(`
SELECT lt.lt_title AS red
FROM linktarget lt
WHERE lt.lt_namespace = 0 AND lt.lt_id >= ${lo} AND lt.lt_id < ${lo + chunk}
  AND EXISTS (SELECT 1 FROM pagelinks pl WHERE pl.pl_target_id = lt.lt_id AND pl.pl_from_namespace IN (0, 10))
  AND NOT EXISTS (SELECT 1 FROM page p WHERE p.page_namespace = 0 AND p.page_title = lt.lt_title)`,
    { mode, allowEmpty: true });
    for (const r of rows) {
      const red = t(r.red);
      const hit = byKey.get(normalKey(red));
      if (!hit) continue;
      if (hit.length === 1) { if (canonicalTitle(red) !== hit[0]) out.push({ red, orphan: hit[0] }); }
      else out.push({ red, orphan: '', ambiguous: hit });
    }
  }
  return out;
}

/**
 * M: for orphans with an en article, the en articles that link to it (directly or through
 * a redirect) and those articles' fa counterparts, from the en replica. One query per
 * `batch` orphans: the API way (backlinks, then langlinks, per orphan) took an hour for a
 * dozen proposals in the first dry run.
 */
export async function enBacklinkPairs(
  enTitles: string[], mode: Backend = 'auto', batch = 400,
): Promise<{ enOrphan: string; enSource: string; faSource: string }[]> {
  const out: { enOrphan: string; enSource: string; faSource: string }[] = [];
  const q = (s: string) => `'${s.replace(/ /g, '_').replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  for (let i = 0; i < enTitles.length; i += batch) {
    const list = enTitles.slice(i, i + batch).map(q).join(',');
    const sql = `
SELECT o.page_title AS en_orphan, src.page_title AS en_src, ll.ll_title AS fa_src
FROM page o
JOIN linktarget lt ON lt.lt_namespace = 0 AND lt.lt_title = o.page_title
JOIN pagelinks pl ON pl.pl_target_id = lt.lt_id AND pl.pl_from_namespace = 0
JOIN page src ON src.page_id = pl.pl_from AND src.page_is_redirect = 0
JOIN langlinks ll ON ll.ll_from = src.page_id AND ll.ll_lang = 'fa'
WHERE o.page_namespace = 0 AND o.page_title IN (${list}) AND src.page_id <> o.page_id
UNION
SELECT o.page_title, src.page_title, ll.ll_title
FROM page o
JOIN redirect rd ON rd.rd_namespace = 0 AND rd.rd_title = o.page_title
JOIN page r ON r.page_id = rd.rd_from AND r.page_namespace = 0
JOIN linktarget lt ON lt.lt_namespace = 0 AND lt.lt_title = r.page_title
JOIN pagelinks pl ON pl.pl_target_id = lt.lt_id AND pl.pl_from_namespace = 0
JOIN page src ON src.page_id = pl.pl_from AND src.page_is_redirect = 0
JOIN langlinks ll ON ll.ll_from = src.page_id AND ll.ll_lang = 'fa'
WHERE o.page_namespace = 0 AND o.page_title IN (${list}) AND src.page_id <> o.page_id`;
    for (const r of await queryRows(sql, { wiki: 'en', mode, allowEmpty: true })) {
      out.push({ enOrphan: t(r.en_orphan), enSource: t(r.en_src), faSource: r.fa_src });
    }
  }
  return out;
}

/**
 * T: navboxes (a category whose name has «ناوبری») that NO article transcludes, with every
 * article they link. Pairs with a used navbox are returned separately for the report: the
 * link already reaches its members, so adding the box again would change nothing.
 */
export const NAVBOX_SQL = `
SELECT t.page_title AS tpl, lt.lt_title AS target,
  (SELECT COUNT(*) FROM templatelinks tl JOIN linktarget x ON x.lt_id = tl.tl_target_id
          WHERE x.lt_namespace = 10 AND x.lt_title = t.page_title AND tl.tl_from_namespace = 0) AS uses
FROM page t
JOIN pagelinks pl ON pl.pl_from = t.page_id
JOIN linktarget lt ON lt.lt_id = pl.pl_target_id AND lt.lt_namespace = 0
WHERE t.page_namespace = 10 AND t.page_is_redirect = 0 AND t.page_title NOT LIKE '%/%'
  AND EXISTS (SELECT 1 FROM categorylinks cl JOIN linktarget c ON c.lt_id = cl.cl_target_id
              WHERE cl.cl_from = t.page_id AND c.lt_namespace = 14 AND c.lt_title LIKE '%ناوبری%')`;

export interface NavboxPlan { name: string; members: string[]; orphans: string[]; uses: number }

/**
 * A navbox is a candidate when it is used in FEWER articles than it lists. Measured
 * ۹ دسامبر ۲۰۲۶: of 69 "used" navboxes listing an orphan, 63 were transcluded in exactly one
 * article — usually the orphan itself, and a page's link to itself does not count. A box
 * used as widely as it lists (`uses ≥ members`) already sits where it belongs, and its
 * link to the orphan does not reach it for another reason (`<noinclude>`, a parameter):
 * that goes on the report.
 */
export async function navboxes(orphanSet: Map<string, Orphan>, mode: Backend = 'auto'): Promise<{
  candidates: NavboxPlan[]; saturated: { name: string; orphans: string[] }[];
}> {
  const rows = await queryRows(NAVBOX_SQL, { mode });
  const all = new Map<string, { uses: number; members: Set<string> }>();
  for (const r of rows) {
    const name = t(r.tpl);
    const e = all.get(name) ?? { uses: Number(r.uses), members: new Set<string>() };
    e.members.add(t(r.target));
    all.set(name, e);
  }
  const candidates: NavboxPlan[] = [], saturated: { name: string; orphans: string[] }[] = [];
  for (const [name, e] of all) {
    const os = [...e.members].filter(m => orphanSet.has(m));
    if (!os.length) continue;
    if (e.uses * 2 >= e.members.size) saturated.push({ name, orphans: os });
    else candidates.push({ name, members: [...e.members], orphans: os, uses: e.uses });
  }
  return { candidates, saturated };
}
