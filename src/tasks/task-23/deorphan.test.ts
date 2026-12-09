/**
 * وظیفهٔ ۲۳ — offline tests for the plan, the transform and the review queue.
 *
 *   npx tsx src/tasks/task-23/deorphan.test.ts
 */
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { _reset, _seed, _setAliases, applyPlan, deorphanTask as task, parseQuota, shuffle, type Plan } from './deorphan.js';
import * as review from './review.js';
import { skeleton } from './wikitext.js';

process.env.BOT_STATE_DIR = mkdtempSync(join(tmpdir(), 't23-'));

let pass = 0;
const fails: string[] = [];
function ok(what: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${what}`); }
  else { fails.push(`${what}${detail ? ` — ${detail}` : ''}`); console.log(`  ✗ ${what}\n      ${detail}`); }
}
const eq = (what: string, a: unknown, b: unknown) =>
  ok(what, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

const TAG = new Set(['یتیم', 'مقاله یتیم', 'Orphan']);
_setAliases(TAG, new Map([['دوون شرقی', new Set(['دوون شرقی', 'East Devon'])]]));
const plan = (p: Partial<Plan>): Plan => ({ en: new Map(), red: new Map(), navbox: [], tag: false, mention: [], orphans: new Set(), ...p });

console.log('== quota and sampling ==');
{
  eq('quota parsed', [...parseQuota('en=20, red=5,tag=0')!], [['en', 20], ['red', 5], ['tag', 0]]);
  eq('no quota', parseQuota(''), null);
  let threw = false; try { parseQuota('links=3'); } catch { threw = true; }
  ok('unknown kind refused', threw);
  eq('shuffle is reproducible', shuffle([1, 2, 3, 4, 5, 6], 42), shuffle([1, 2, 3, 4, 5, 6], 42));
  ok('shuffle keeps every item', shuffle([1, 2, 3, 4, 5, 6], 7).sort().join() === '1,2,3,4,5,6');
}

console.log('== applyPlan: several kinds on one page ==');
{
  const before = '{{یتیم|تاریخ=مارس ۲۰۲۵}}\nاو در [[آبجو در هنگ کنگ]] و [[:en:Scapy|Scapy]] نوشت.\n\n[[رده:الف]]';
  const p = plan({
    en: new Map([['Scapy', 'اسکپی']]), red: new Map([['آبجو در هنگ کنگ', 'آبجو در هنگ‌کنگ']]),
    navbox: ['دوون شرقی'], tag: true, orphans: new Set(['اسکپی', 'آبجو در هنگ‌کنگ']),
  });
  const r = applyPlan(before, p);
  eq('all applied', r.text, 'او در [[آبجو در هنگ‌کنگ|آبجو در هنگ کنگ]] و [[اسکپی|Scapy]] نوشت.\n\n{{دوون شرقی}}\n[[رده:الف]]');
  const sk = { tagAliases: TAG, navboxes: new Set(['دوون شرقی', 'East Devon']) };
  eq('reader-visible text unchanged', skeleton(r.text, sk), skeleton(before, sk));
  const again = applyPlan(r.text, p);
  eq('applying twice changes nothing more (idempotent)', again.text, r.text);
}

console.log('== mention rows: applied only as the reviewer saw them ==');
{
  const text = 'فیلمی است با بازی جان بلوم و دیگران.';
  const row: review.Row = {
    id: review.rowId('جان بلوم (بازیگر)', 'هیولا'), orphan: 'جان بلوم (بازیگر)', source: 'هیولا', name: 'جان بلوم',
    context: text, enSource: 'Monster', enOrphan: 'John Bloom (actor)', decision: 'yes', state: 'open', added: 0,
  };
  let r = applyPlan(text, plan({ mention: [{ ...row }] }));
  eq('linked', r.text, 'فیلمی است با بازی [[جان بلوم (بازیگر)|جان بلوم]] و دیگران.');
  const changed = { ...row };
  r = applyPlan('فیلمی است با بازی جان بلوم و چند نفر دیگر.', plan({ mention: [changed] }));
  ok('the sentence changed → not applied', !r.changed);
  eq('…and the row is marked stale, never retried', changed.state, 'stale');
}

console.log('== transform ==');
{
  _reset();
  _seed('الف', { tag: true });
  let r = task.transform('{{یتیم}}\nمتن.', 'الف');
  ok('tag removed', r.changed && r.text === 'متن.', JSON.stringify(r));
  r = task.transform('{{حذف سریع|ب۱}}\n{{یتیم}}\nمتن.', 'الف');
  ok('a page in a deletion discussion is not edited', !r.changed);
  r = task.transform('متن.', 'بی‌برنامه');
  ok('no plan → no change, flagged for a person', !r.changed && r.manualReview === true);
  _seed('ب', { en: new Map([['Kolmanskop', 'کولمانسکوپ']]) });
  r = task.transform('[[کولمانس‌کوپ]] ([[:en:Kolmanskop|en]])', 'ب');
  ok('only a declined case on the page → no edit', !r.changed);
}

console.log('== the review queue ==');
{
  const page = '{{x|شناسه=0123456789|وضعیت=بله}} {{x|شناسه=abcdefabcd|وضعیت= نه }} {{x|شناسه=1111111111|وضعیت=}}';
  const d = review.readDecisions(page);
  eq('answers read', [...d], [['0123456789', 'yes'], ['abcdefabcd', 'no'], ['1111111111', '']]);
  const base = { orphan: 'الف', source: 'ب', name: 'الف', context: 'الف', enSource: 'A', enOrphan: 'B' };
  let rows = review.addRows([], [base, base]);
  eq('the same pair is added once', rows.length, 1);
  rows = review.mergeDecisions(rows, new Map([[rows[0].id, 'no']]));
  rows = review.addRows(rows, [base]);
  eq('a rejected pair is not proposed again', rows.length, 1);
  eq('…and nothing is approved', review.approved(rows).length, 0);
  const html = review.renderPage(review.addRows([], [{ ...base, context: 'متن [[x]] الف <ref>y</ref>' }]), 'امروز');
  ok('context is shown inert (nowiki), the name in bold', html.includes("'''<nowiki>الف</nowiki>'''") && html.includes('<nowiki>متن [[x]] </nowiki>'));
  ok('an empty answer is never approval', review.approved(review.addRows([], [base])).length === 0);
}

console.log(`\n${pass} گذشت، ${fails.length} شکست`);
if (fails.length) { for (const f of fails) console.log(`  ✗ ${f}`); process.exit(1); }
