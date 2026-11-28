/**
 * The interval between consecutive WRITES, measured. No network.
 *
 *   npx tsx src/write-interval.test.ts
 *
 * WHY THIS IS A BEHAVIOURAL TEST AND NOT A SOURCE GREP
 * ----------------------------------------------------
 * `--delay 15` is quoted in approved permission requests as the minimum time between two
 * edits («دست‌کم ۱۰ ثانیه»). The writer loop now runs the post-save verification — two
 * full page renders — INSIDE that interval rather than before it, which is where most of
 * the speed-up comes from. That is only legitimate if the interval itself is untouched.
 *
 * Getting it wrong produces the one class of defect this repository cannot clean up
 * afterwards: edits that went out too fast. They are already saved, and the evidence is
 * in everyone else's watchlist. A source-shape assertion (promises.test.ts) says the
 * arithmetic is present; this says the arithmetic is right.
 *
 * The run is driven with a tiny delay and a fake wiki so it takes a second, and the
 * post-write work is made deliberately SLOWER than the gap to prove the clamp holds in
 * the direction that matters.
 */
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Bot, type BotTask } from './core.js';

let pass = 0;
const fails: string[] = [];
function ok(what: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${what}`); }
  else { fails.push(`${what}${detail ? ` — ${detail}` : ''}`); console.log(`  ✗ ${what}\n      ${detail}`); }
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

const task: BotTask = {
  id: 'write-interval-probe',
  taskNumber: 0,
  summary: 'آزمون',
  description: 'probe',
  ignoreCheckpoint: true,
  async getTargets() { return ['الف', 'ب', 'ج', 'د']; },
  transform(text: string) { return { text: text + '!', changed: true }; },
};

/**
 * A Bot with the network replaced and the write timestamps recorded.
 *
 * `postWorkMs` is how long the post-save verification is made to take. The private
 * members are reached through a cast: `private` is erased at runtime, and the alternative
 * is widening the real class's surface purely to be testable, which is a worse trade than
 * one cast in one test.
 */
function probe(delayMs: number, postWorkMs: number) {
  const bot = new Bot({ dryRun: false, delayMs, limit: 0, maxlag: 5 });
  const writes: number[] = [];
  const b = bot as any;

  b.login = async () => { b.loggedIn = true; b.username = 'MamouriBot'; b.csrf = 'x'; };
  b.mustStop = async () => ({ stop: false });
  b.summaryFor = async () => 'آزمون';
  // Reads: the page content the transform runs on.
  b.apiGet = async () => ({
    query: { pages: [{ revisions: [{ revid: 1, timestamp: '2026-01-01T00:00:00Z', slots: { main: { content: 'متن' } } }] }] },
  });
  // The pre-save render guard.
  b.introducesRenderError = async () => ({ regressed: false, detail: '' });
  b.edit = async (title: string) => { writes.push(Date.now()); return { edit: { newrevid: writes.length + 100 } }; };
  // The post-save verification, made expensive on purpose.
  b.verifySaved = async () => { await sleep(postWorkMs); return { ok: true, detail: '' }; };
  // Keep the checkpoint off disk.
  b.runs = { beat: () => 1, close: () => {} };

  return { bot, writes };
}

/** Intervals between consecutive writes. */
const gaps = (ts: number[]) => ts.slice(1).map((t, i) => t - ts[i]);

// The checkpoint must not land in the real .state/, where it would park these fake titles
// and show up in a later real run's "previously processed" count.
const stateDir = mkdtempSync(join(tmpdir(), 'write-interval-'));
process.env.BOT_STATE_DIR = stateDir;

console.log('== post-write work is absorbed INTO the gap, not added to it ==');
{
  // Gap 400ms, verification 250ms. Old behaviour: 250 + 400 = ~650ms between writes.
  // Correct behaviour: ~400ms, with the verification hidden inside it.
  const { bot, writes } = probe(400, 250);
  await bot.runTask(task);
  const g = gaps(writes);
  ok('every write happened', writes.length === 4, String(writes.length));
  ok('no interval is shorter than the promised gap', g.every(x => x >= 395), JSON.stringify(g));
  ok('and the verification no longer adds to it', g.every(x => x < 600), JSON.stringify(g));
}

console.log('\n== work LONGER than the gap never shortens the interval ==');
{
  // Verification slower than the gap: the remainder is negative and must clamp to zero,
  // leaving the interval at the work's own length rather than racing ahead.
  const { bot, writes } = probe(200, 500);
  await bot.runTask(task);
  const g = gaps(writes);
  ok('the interval is at least the gap', g.every(x => x >= 195), JSON.stringify(g));
  ok('a negative remainder does not wrap into a fast write', g.every(x => x >= 490), JSON.stringify(g));
}

console.log('\n== with no post-write work the interval is exactly the gap ==');
{
  const { bot, writes } = probe(300, 0);
  await bot.runTask(task);
  const g = gaps(writes);
  ok('still never under the gap', g.every(x => x >= 295), JSON.stringify(g));
  ok('and not inflated', g.every(x => x < 450), JSON.stringify(g));
}

rmSync(stateDir, { recursive: true, force: true });

console.log(`\n${pass} گذشت، ${fails.length} افتاد`);
if (fails.length) { console.error('failing:\n  - ' + fails.join('\n  - ')); process.exit(1); }
