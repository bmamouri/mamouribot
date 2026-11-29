/**
 * Does Brave's news index still reach back far enough to explain an old day?
 *
 *   npx tsx src/tasks/task-13/brave-freshness.trial.ts [YYYY-MM YYYY-MM …]
 *
 * `.trial.ts`, so `npm test` skips it: it needs the network and a key. It spends ONE query
 * per month probed (default: one per 2026 month), which is the point — a full-year backfill
 * is ~13,700 queries and tens of dollars, and it is worth a dozen queries to find out
 * whether the index can answer for January at all before paying for it.
 *
 * A news API's freshness window is not the same as its archive depth. If the index has
 * dropped most of early 2026, those days research to «نامشخص» and the money buys nothing
 * but a table of blank reasons.
 *
 * The query is deliberately a very common Persian word, so a zero result means "nothing
 * indexed in this window" rather than "no news about my rare subject".
 */
export {};   // top-level await needs this file to be a module

const BRAVE = 'https://api.search.brave.com/res/v1/news/search';
const key = process.env.BRAVE_API_KEY;
if (!key) { console.error('BRAVE_API_KEY نیست'); process.exit(1); }

const months = process.argv.slice(2).length ? process.argv.slice(2)
  : ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06',
     '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];

const lastDay = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

console.log('month    | results | dated in window | sample date');
for (const ym of months) {
  const from = `${ym}-01`, to = lastDay(ym);
  const qs = new URLSearchParams({ q: 'ایران', count: '10', freshness: `${from}to${to}`, safesearch: 'off' });
  let n = 0, inWindow = 0, sample = '—';
  try {
    const r = await fetch(`${BRAVE}?${qs}`, {
      headers: { 'X-Subscription-Token': key, Accept: 'application/json' },
      signal: AbortSignal.timeout(30000),
    });
    if (!r.ok) { console.log(`${ym}  | HTTP ${r.status}`); continue; }
    const j: any = await r.json();
    const res = j?.results ?? [];
    n = res.length;
    for (const x of res) {
      const d = typeof x.page_age === 'string' ? x.page_age.slice(0, 10) : '';
      if (d >= from && d <= to) { inWindow++; if (sample === '—') sample = d; }
    }
  } catch (e) {
    console.log(`${ym}  | خطا: ${(e as Error).message}`);
    continue;
  }
  const verdict = inWindow >= 5 ? 'ok' : inWindow > 0 ? 'thin' : 'EMPTY';
  console.log(`${ym}  |   ${String(n).padStart(2)}    |       ${String(inWindow).padStart(2)}        | ${sample}  ${verdict}`);
  await new Promise(r => setTimeout(r, 1200));
}
console.log('\n«EMPTY» یا «thin» برای ماه‌های کهنه یعنی پرکردن آن روزها بیشتر «نامشخص» می‌دهد.');
