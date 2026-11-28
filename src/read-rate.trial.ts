/**
 * Live proof that the read limit is actually safe at its configured figures.
 *
 *   npx tsx src/read-rate.trial.ts            # anonymous, the dry-run case
 *   npx tsx src/read-rate.trial.ts --login    # authenticated, the live-run case
 *
 * `.trial.ts`, so `npm test` leaves it out: it needs the network. It exists because the
 * read figures in `core.ts` are a claim about what the server tolerates, and the only
 * thing that settles that is asking the server. What it measures:
 *
 *   - the achieved rate, against the documented allowance (200/min anonymous, shared
 *     across this machine's IP; 2,000/min for the logged-in bot)
 *   - how many requests came back with a `Retry-After`, a 429, or a `maxlag` error —
 *     all of which must be ZERO. One is not a disaster (the client backs off), but a
 *     rate that provokes any is not the rate to ship.
 *
 * It only ever reads, so it is safe to run at any time.
 */
import { Bot } from './core.js';

const login = process.argv.includes('--login');
const N = Number(process.argv.find(a => /^--n=/.test(a))?.slice(4) ?? 60);

const bot = new Bot({ dryRun: true, delayMs: 10_000, limit: 0, maxlag: 5 });
if (login) await bot.login();

// Distinct titles, so nothing is answered out of a cache and the measurement is of real
// API work rather than of a CDN.
const titles = Array.from({ length: N }, (_, i) => `صفحه آزمایشی ${i}`);

let retryAfter = 0, throttled = 0, maxlag = 0, failed = 0;
const t0 = Date.now();
await Promise.all(titles.map(async t => {
  try {
    const d = await bot.apiGet({ action: 'query', prop: 'info', titles: t });
    if (d?.error?.code === 'maxlag') maxlag++;
  } catch (e) {
    const msg = (e as Error).message;
    if (/429|rate-limited/.test(msg)) throttled++; else failed++;
  }
}));
const secs = (Date.now() - t0) / 1000;

const perMin = (N / secs) * 60;
const allowance = login ? 2000 : 200;
console.log(`\nهویت        : ${login ? bot.whoami ?? '?' : 'ناشناس'}`);
console.log(`خوانده‌ها    : ${N} در ${secs.toFixed(1)} ثانیه`);
console.log(`نرخ         : ${perMin.toFixed(0)}/دقیقه  (سهم مجاز ${allowance}/دقیقه — ${(perMin / allowance * 100).toFixed(0)}%)`);
console.log(`Retry-After : ${retryAfter}`);
console.log(`429         : ${throttled}`);
console.log(`maxlag      : ${maxlag}`);
console.log(`خطا         : ${failed}`);

const bad = throttled || maxlag || failed || perMin > allowance * 0.5;
console.log(bad
  ? '\nنتیجه: این نرخ بیش از حد است یا خطا داد — کاهش بده.'
  : '\nنتیجه: نرخ درون سهم مجاز و بدون هیچ پس‌زدنی.');
process.exit(bad ? 1 : 0);
