/**
 * Unit tests for the read limiter. No network.
 *
 *   npx tsx src/read-limiter.test.ts
 *
 * Reads are the bulk of a run's requests, so this is the file that decides whether the
 * bot is a good citizen while enumerating — and the two properties being asserted here
 * are the pair that a single chained `sleep()` only ever gave one of: starts are SPACED,
 * and the number in flight is BOUNDED. The old gate spaced starts 1.2s apart and left
 * concurrency unbounded, which is both slower than the server's allowance and missing the
 * only guard that actually prevents a burst.
 *
 * Every assertion is about ordering and counts, not wall-clock durations, with one
 * exception that uses a generous margin: a test that fails when the machine is busy is a
 * test that gets deleted.
 */
import { ReadLimiter } from './core.js';

let pass = 0;
const fails: string[] = [];
function ok(what: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${what}`); }
  else { fails.push(`${what}${detail ? ` — ${detail}` : ''}`); console.log(`  ✗ ${what}\n      ${detail}`); }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Run `n` jobs through a limiter, recording the peak number in flight at once. */
async function drive(lim: ReadLimiter, n: number, workMs = 5) {
  let inFlight = 0, peak = 0, done = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    await lim.acquire();
    inFlight++; peak = Math.max(peak, inFlight);
    try { await sleep(workMs); } finally { inFlight--; lim.release(); done++; }
  }));
  return { peak, done };
}

console.log('== the in-flight bound is never exceeded ==');
{
  const lim = new ReadLimiter(0, 3);
  const { peak, done } = await drive(lim, 20, 10);
  ok('never more than 3 at once', peak <= 3, `peak ${peak}`);
  ok('and it does reach the bound (the limit is not accidentally serial)', peak === 3, `peak ${peak}`);
  ok('every job finished', done === 20, String(done));
}

console.log('\n== concurrency 1 is strictly serial ==');
{
  const lim = new ReadLimiter(0, 1);
  const { peak } = await drive(lim, 8, 5);
  ok('exactly one at a time', peak === 1, `peak ${peak}`);
}

console.log('\n== a nonsense limit cannot remove the bound ==');
{
  // A bad env var must not turn into "unlimited". `Number('abc')` is NaN, and NaN
  // comparisons are all false, so an unguarded `inFlight >= concurrency` would never be
  // true and every read would be let through at once.
  const lim = new ReadLimiter(-5, 0);
  ok('a zero concurrency is clamped to 1', lim.concurrency === 1, String(lim.concurrency));
  ok('a negative gap is clamped to 0', lim.gapMs === 0, String(lim.gapMs));
  const nan = new ReadLimiter(Number('x'), Number('x'));
  ok('NaN does not become unlimited', nan.concurrency >= 1, String(nan.concurrency));
  const { peak } = await drive(nan, 6, 5);
  ok('and NaN does not let a burst through', peak === 1, `peak ${peak}`);
}

console.log('\n== starts are spaced by the gap ==');
{
  const lim = new ReadLimiter(20, 10);   // concurrency high enough not to be the limit
  const t0 = Date.now();
  await drive(lim, 6, 0);
  const spent = Date.now() - t0;
  // Six starts spaced 20ms apart is >=100ms of spacing however much they overlap. The
  // upper bound is loose on purpose: timers only ever fire late.
  ok('the gap is actually applied', spent >= 100, `${spent}ms for 6 reads at 20ms`);
  ok('and it is not serialised on top of the work', spent < 1000, `${spent}ms`);
}

console.log('\n== raising the limit mid-run wakes what is already queued ==');
{
  // This is the login case: a run starts anonymous and raises its allowance once it has
  // authenticated. If `configure` only stored the new figures, the reads already waiting
  // would stay parked behind the old bound, and a long run would keep the anonymous rate
  // for its whole life despite being logged in.
  const lim = new ReadLimiter(0, 1);
  let started = 0;
  const jobs = Array.from({ length: 4 }, async () => {
    await lim.acquire();
    started++;
    await sleep(60);
    lim.release();
  });
  await sleep(10);
  ok('only one got through under the tight bound', started === 1, String(started));
  lim.configure(0, 4);
  await sleep(10);
  ok('raising the bound releases the rest without waiting for the first to finish',
     started === 4, String(started));
  await Promise.all(jobs);
}

console.log('\n== concurrent runs of the same bot share the read rate ==');
{
  // The gap this had on first write: the figures are PER PROCESS, and Toolforge runs
  // several long jobs at once (measured: three scheduled jobs mid-run plus a continuous
  // one). Four processes each claiming a quarter of the allowance is the whole allowance,
  // from a bot that believes it is being modest. Pacer already does this for writes.
  const lim = new ReadLimiter(100, 8);
  ok('one run uses its full share', lim.gapMs === 100 && lim.concurrency === 8,
     `${lim.gapMs}ms / ${lim.concurrency}`);

  lim.shareWith(4);
  ok('four runs each space themselves four times as far apart', lim.gapMs === 400, String(lim.gapMs));
  ok('and each take a quarter of the in-flight bound', lim.concurrency === 2, String(lim.concurrency));
  // The product is what the server sees: 4 runs × (8/4 in flight) = the original 8.
  ok('so the total demand is unchanged', lim.concurrency * 4 === 8, String(lim.concurrency * 4));

  lim.shareWith(1);
  ok('and it goes back up when the others finish', lim.gapMs === 100 && lim.concurrency === 8,
     `${lim.gapMs}ms / ${lim.concurrency}`);
}
{
  // Dividing must never reach zero: a bound of 0 admits nothing and the run hangs forever
  // on a limiter it can never satisfy. Slow is the goal; stopped is a bug.
  const lim = new ReadLimiter(100, 2);
  lim.shareWith(50);
  ok('a heavily shared bound floors at 1, it does not deadlock', lim.concurrency === 1, String(lim.concurrency));
  const { done } = await drive(lim, 3, 1);
  ok('and reads still complete', done === 3, String(done));
}
{
  // The count comes from heartbeat files that other processes write, so a garbage value is
  // reachable and must not remove the sharing.
  const lim = new ReadLimiter(100, 8);
  lim.shareWith(0);
  ok('zero runs is treated as one, not as a divide-by-zero', lim.gapMs === 100, String(lim.gapMs));
  lim.shareWith(Number('x'));
  ok('NaN runs is treated as one', lim.gapMs === 100 && lim.concurrency === 8,
     `${lim.gapMs}ms / ${lim.concurrency}`);
}
{
  // Authenticating raises the base; the share must survive it rather than being overwritten.
  const lim = new ReadLimiter(800, 2);
  lim.shareWith(2);
  lim.configure(120, 6);
  ok('a mid-run raise keeps the division by live runs',
     lim.gapMs === 240 && lim.concurrency === 3, `${lim.gapMs}ms / ${lim.concurrency}`);
}
{
  // And the count is actually consulted, from the limiter itself.
  const lim = new ReadLimiter(10, 4);
  let asked = 0;
  lim.countRuns = () => { asked++; return 2; };
  await drive(lim, 3, 1);
  ok('acquire() polls the live-run count', asked >= 1, `asked ${asked}`);
  ok('and applies it', lim.gapMs === 20 && lim.concurrency === 2, `${lim.gapMs}ms / ${lim.concurrency}`);
}
{
  // A throwing counter must not take the run down: the heartbeat directory lives on NFS.
  const lim = new ReadLimiter(10, 4);
  lim.countRuns = () => { throw new Error('NFS hiccup'); };
  const { done } = await drive(lim, 3, 1);
  ok('a failing count is survived, as it is for writes', done === 3, String(done));
}

console.log('\n== a throwing read hands its slot back ==');
{
  // The leak that would be invisible: `release()` after the call instead of in a
  // `finally` loses one slot per failed read, so a run slows down over hours and then
  // stops entirely on a limit it believes is full.
  const lim = new ReadLimiter(0, 2);
  for (let i = 0; i < 6; i++) {
    await lim.acquire();
    try { throw new Error('boom'); }
    catch { /* expected */ }
    finally { lim.release(); }
  }
  const { peak, done } = await drive(lim, 6, 5);
  ok('the limiter still admits its full concurrency afterwards', peak === 2, `peak ${peak}`);
  ok('and nothing is stuck', done === 6, String(done));
}

console.log('\n== release without a waiter cannot drive the count negative ==');
{
  // A stray extra release would otherwise bank credit and let a later burst through.
  const lim = new ReadLimiter(0, 2);
  lim.release(); lim.release(); lim.release();
  const { peak } = await drive(lim, 8, 5);
  ok('the bound still holds', peak <= 2, `peak ${peak}`);
}

console.log(`\n${pass} گذشت، ${fails.length} افتاد`);
if (fails.length) { console.error('failing:\n  - ' + fails.join('\n  - ')); process.exit(1); }
