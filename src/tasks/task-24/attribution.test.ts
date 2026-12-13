/**
 * وظیفهٔ ۲۴ — offline tests.
 *
 *   npx tsx src/tasks/task-24/attribution.test.ts
 *
 * Every wikitext fragment below is a real one, from the ۹ دسامبر ۲۰۲۶ survey of
 * «رده:مقاله‌های دارای الگوی یادکرد-ویکی» and of Arvin88's creations; the article each
 * came from is named beside it.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  addNotice, braceEnd, decide, notice, parse, shapeAt,
} from './attribution.js';
import {
  _reset, _seed, candidates, faDigits, todayFa, translationNoticeTask as task,
} from './translation-notice.js';

let pass = 0;
const fails: string[] = [];
function ok(what: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${what}`); }
  else { fails.push(`${what}${detail ? ` — ${detail}` : ''}`); console.log(`  ✗ ${what}\n      ${detail}`); }
}
const eq = (what: string, a: unknown, b: unknown) =>
  ok(what, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

const BULLET = (inner: string) => `== منابع ==\n{{پانویس|چپ‌چین=بله}}\n* {{یادکرد-ویکی|${inner}}}\n\n[[رده:زادگان ۱۹۵۴ (میلادی)]]`;

console.log('== parse: the source title comes from the permalink ==');
{
  // آلن کول‌ویکی
  const p = parse(BULLET('پیوند =//en.wikipedia.org/w/index.php?title=Alan_Kulwicki&oldid=1327721241|عنوان = Alan Kulwicki|زبان =انگلیسی|بازیابی =۱۹ دسامبر ۲۰۲۵'))!;
  eq('lang from the host', p.lang, 'en');
  eq('underscores become spaces', p.src, 'Alan Kulwicki');
  eq('oldid', p.oldid, '1327721241');
  eq('shape', p.shape, 'bullet');
  ok('isWiki', p.isWiki);
}
{
  // ائروپرو — percent-encoded non-ASCII title
  const p = parse(BULLET('پیوند =//en.wikipedia.org/w/index.php?title=Aerzoper%C3%BA&oldid=1361251659|عنوان = Aeroperú'))!;
  eq('percent-decoded', p.src, 'Aerzoperú');
}
{
  // آرچیبالد ریث لو — /wiki/ path form, no oldid
  const p = parse(BULLET('پیوند=https://en.wikipedia.org/wiki/Archibald_Reith_Low|عنوان=Archibald Reith Low'))!;
  eq('/wiki/ path', p.src, 'Archibald Reith Low');
  eq('no oldid is null, not a crash', p.oldid, null);
}
{
  // ترور ناموفق دیک چینی — «en:Title» pseudo-link
  const p = parse(BULLET('پیوند=en:Attempted assassination of Dick Cheney|عنوان=Attempted assassination of Dick Cheney'))!;
  eq('bare en: prefix gives the lang', p.lang, 'en');
  eq('…and the title', p.src, 'Attempted assassination of Dick Cheney');
  ok('…and counts as a wiki', p.isWiki);
}
eq('no template at all', parse('متن بی‌یادکرد.'), null);
{
  const p = parse(BULLET('عنوان=Foo|زبان=انگلیسی'))!;
  eq('no پیوند: falls back to عنوان', p.src, 'Foo');
  ok('…but is not provably a wiki', !p.isWiki);
}

console.log('\n== parse: a non-wiki URL is a real source in the wrong template ==');
{
  // سانحه سقوط ۱۹۸۶ سود اویاسیون کاراوله شرکت ائروویاس
  const p = parse(BULLET('پیوند =//aviation-safety.net/wikibase/327065|عنوان = Aerovias Guatemala Caravelle HC-BAE'))!;
  ok('aviation-safety.net is not a wiki', !p.isWiki);
  eq('host is kept for the report', p.host, 'aviation-safety.net');
}
ok('…and decide() refuses it',
  decide(BULLET('پیوند =//aviation-safety.net/wikibase/327065|عنوان = X')).act === false);

console.log('\n== shape: only a bullet under منابع means «this is a translation» ==');
{
  // آروی-۷ — inline ref mid-sentence, citing en for one sentence
  const t = `'''آروی-۷''' هواگرد دست‌ساز است.<ref>{{یادکرد-ویکی|پیوند=https://en.wikipedia.org/w/index.php?title=Van%27s_Aircraft_RV-7&oldid=1317730731|عنوان=Van's Aircraft RV-7}}</ref>\n\n== پانویس ==`;
  eq('a ref whose body is only the template', parse(t)!.shape, 'ref');
  const d = decide(t);
  eq('…is NOT stamped', d.act, false);
  ok('…and says why', !d.act && d.why.includes('پانویس'), JSON.stringify(d));
}
{
  // پرواز ۷۷۲ یوتی‌ای — the template is the LAST of several refs on one sentence
  const t = `متن.<ref name="a">{{cite web|url=https://example.com|title=A}}</ref><ref>{{یادکرد-ویکی|پیوند=https://en.wikipedia.org/w/index.php?title=UTA_Flight_772&oldid=1360438219|عنوان=UTA Flight 772}}</ref>\nبعدی.`;
  eq('a ref after another ref is still a ref', parse(t)!.shape, 'ref');
  eq('…not stamped', decide(t).act, false);
}
{
  // ماریان کلیدن — a ref on its own line, blank line above and below
  const t = `'''ماریان کلیدن''' طراح مد بود\n\n<ref>{{یادکرد-ویکی|پیوند=https://en.wikipedia.org/w/index.php?title=Marian_Clayden&oldid=1375592928|عنوان=Marian Clayden}}</ref>\n\n== جستارهای وابسته ==`;
  eq('a lone ref line is a ref, not a bullet', parse(t)!.shape, 'ref');
}
eq('bare template mid-prose is inline',
  parse('متن {{یادکرد-ویکی|پیوند=https://en.wikipedia.org/wiki/X|عنوان=X}} ادامه.')!.shape, 'inline');
eq('a bullet with two stars still counts',
  parse('== منابع ==\n** {{یادکرد-ویکی|پیوند=https://en.wikipedia.org/wiki/X|عنوان=X}}\n')!.shape, 'bullet');
eq('a bullet with trailing text after it is NOT a clean bullet',
  parse('* {{یادکرد-ویکی|پیوند=https://en.wikipedia.org/wiki/X|عنوان=X}} و نیز چیز دیگر\n')!.shape, 'inline');

console.log('\n== nested braces inside the call ==');
{
  const t = BULLET('پیوند=https://en.wikipedia.org/wiki/X|عنوان=X|بازیابی={{جا:تاریخ}}');
  const p = parse(t)!;
  eq('a nested {{جا:تاریخ}} does not end the call early', p.src, 'X');
  eq('…and the shape is still bullet', p.shape, 'bullet');
}
eq('braceEnd on an unbalanced call', braceEnd('{{یادکرد-ویکی|عنوان=X', 0), -1);
eq('decide() survives an unbalanced call',
  decide('* {{یادکرد-ویکی|عنوان=X').act, false);

console.log('\n== deletion discussions are left alone ==');
{
  // شن یی مینگ was tagged for speedy deletion while the sweep was being written
  const t = '{{حذف زمان‌دار/پیغام|۱=…}}\n' + BULLET('پیوند=https://en.wikipedia.org/wiki/Shen_Yi-ming|عنوان=Shen Yi-ming');
  const d = decide(t);
  eq('not stamped', d.act, false);
  ok('…because of the deletion tag', !d.act && d.why.includes('حذف'), JSON.stringify(d));
}

console.log('\n== the banner text ==');
eq('with an oldid', notice('en', 'Alan Kulwicki', '1327721241'),
  '{{صفحه ترجمه‌شده|en|Alan Kulwicki|نسخه=1327721241}}');
eq('without one — نسخه is omitted, not left empty',
  notice('en', 'Foo', null), '{{صفحه ترجمه‌شده|en|Foo}}');
ok('a title with a pipe-free bracket survives verbatim',
  notice('en', 'Battle of X (1920)', '1').includes('Battle of X (1920)'));

console.log('\n== addNotice: never clobber an existing talk page ==');
{
  const r = addNotice('', '{{T}}');
  eq('empty talk page', r.text, '{{T}}\n');
  ok('changed', r.changed);
}
{
  const cur = '{{ویکی‌پروژه هوانوردی|کلاس=خرد}}\n\n== یک بحث ==\nنظر من. ~~~~\n';
  const r = addNotice(cur, '{{T}}');
  eq('banner goes first', r.text, `{{T}}\n${cur}`);
  ok('every byte of the old page survives', r.text.endsWith(cur));
}
{
  const r = addNotice('{{صفحه ترجمه‌شده|en|X|نسخه=1}}\n', '{{T}}');
  eq('already attributed: no change', r.changed, false);
}
eq('the en name of the banner also counts as attributed',
  addNotice('{{Translated page|en|X}}\n', '{{T}}').changed, false);

console.log('\n== transform ==');
{
  _reset();
  _seed('بحث:آلن کول‌ویکی', { article: 'آلن کول‌ویکی', lang: 'en', src: 'Alan Kulwicki', oldid: '1327721241' });
  const r = task.transform('', 'بحث:آلن کول‌ویکی');
  ok('creates the notice', r.changed);
  eq('exact text', r.text, '{{صفحه ترجمه‌شده|en|Alan Kulwicki|نسخه=1327721241}}\n');
  const s = task.perPageSummary!('بحث:آلن کول‌ویکی');
  ok('summary names the source', !!s && s.includes('[[:en:Alan Kulwicki]]'), String(s));
  ok('summary names the language in Persian', !!s && s.includes('انگلیسی'), String(s));
  ok('summary is under 150 chars', (s ?? '').length < 150, String((s ?? '').length));
}
{
  _reset();
  const r = task.transform('', 'بحث:بی‌برنامه');
  eq('an unplanned page changes nothing', r.changed, false);
  ok('…and is flagged for review', r.manualReview === true);
}
{
  _reset();
  _seed('بحث:X', { article: 'X', lang: 'en', src: 'X', oldid: null });
  eq('an already-attributed talk page changes nothing',
    task.transform('{{صفحه ترجمه‌شده|en|X}}\n', 'بحث:X').changed, false);
}

console.log('\n== verify refuses a false assertion ==');
{
  _reset();
  _seed('بحث:X', { article: 'X', lang: 'en', src: 'X', oldid: '1' });
  const bot: any = { apiGet: async () => ({ query: { pages: [{ title: 'X', revisions: [{ slots: { main: { content: BULLET('پیوند=https://en.wikipedia.org/w/index.php?title=X&oldid=1|عنوان=X') } } }] }] } }) };
  const good = await task.verify!(bot, 'بحث:X', '', '{{صفحه ترجمه‌شده|en|X|نسخه=1}}\n');
  ok('a correct edit passes', good.ok, good.detail);

  const clobber = await task.verify!(bot, 'بحث:X', 'چیزی از قبل\n', '{{صفحه ترجمه‌شده|en|X|نسخه=1}}\n');
  ok('dropping existing talk text is refused', !clobber.ok, clobber.detail);

  const extra = await task.verify!(bot, 'بحث:X', '', '{{صفحه ترجمه‌شده|en|X|نسخه=1}}\n{{چیز دیگر}}\n');
  ok('adding anything else is refused', !extra.ok, extra.detail);

  const gone: any = { apiGet: async () => ({ query: { pages: [{ title: 'X', missing: true }] } }) };
  const r2 = await task.verify!(gone, 'بحث:X', '', '{{صفحه ترجمه‌شده|en|X|نسخه=1}}\n');
  ok('a deleted article is refused', !r2.ok, r2.detail);

  const cleaned: any = { apiGet: async () => ({ query: { pages: [{ title: 'X', revisions: [{ slots: { main: { content: 'متن بی‌یادکرد.' } } }] }] } }) };
  const r3 = await task.verify!(cleaned, 'بحث:X', '', '{{صفحه ترجمه‌شده|en|X|نسخه=1}}\n');
  ok('an article whose bullet is already gone is refused', !r3.ok, r3.detail);

  const moved: any = { apiGet: async () => ({ query: { pages: [{ title: 'X', revisions: [{ slots: { main: { content: BULLET('پیوند=https://en.wikipedia.org/w/index.php?title=Other&oldid=1|عنوان=Other') } } }] }] } }) };
  const r4 = await task.verify!(moved, 'بحث:X', '', '{{صفحه ترجمه‌شده|en|X|نسخه=1}}\n');
  ok('a changed source title is refused', !r4.ok, r4.detail);
}

console.log('\n== task wiring ==');
eq('task number', task.taskNumber, 24);
ok('creates missing pages', task.createsMissing === true);
ok('summary has no task number', !/وظیفه|۲۴/.test(task.summary), task.summary);
ok('summary is under 150 chars', task.summary.length < 150, String(task.summary.length));
eq('digits', faDigits(1234), '۱۲۳۴');
ok('todayFa looks Persian', /^[۰-۹]+ \S+ [۰-۹]{4}$/.test(todayFa(new Date('2026-12-09T00:00:00Z'))), todayFa());

console.log('\n== enumeration skips what the checkpoint already settled ==');
{
  // The wedge this guards: categorymembers returns the SAME first page of a 505,000-member
  // category every run. Collect that head blindly and the runner's isParked() filter drops
  // all of it, so the job reports «هدف‌ها: 0» with exit 0 and an empty stderr — forever.
  const members = Array.from({ length: 1200 }, (_, i) => `مقاله ${i}`);
  const pages = (from: number) => ({
    query: { categorymembers: members.slice(from, from + 500).map(title => ({ title })) },
    ...(from + 500 < members.length ? { continue: { cmcontinue: String(from + 500) } } : {}),
  });
  const bot: any = {
    apiGet: async (p: any) => pages(Number(p.cmcontinue ?? 0)),
    opts: { dryRun: true, limit: 0 },
  };

  const dir = mkdtempSync(join(tmpdir(), 't24-'));
  const prevDir = process.env.BOT_STATE_DIR;
  process.env.BOT_STATE_DIR = dir;
  try {
    const fresh = await candidates(bot, 60);
    eq('a fresh checkpoint takes the head of the category', fresh[0], 'مقاله 0');
    eq('…and fills the batch', fresh.length, 60);

    // The exact shape runTask writes: talk titles, keyed by the three buckets.
    const done: Record<string, number> = {};
    for (const a of members.slice(0, 700)) done[`بحث:${a}`] = Date.now();
    writeFileSync(join(dir, 'translation-notice.json'),
      JSON.stringify({ v: 3, done, deferred: {}, clean: {} }));

    const next = await candidates(bot, 60);
    ok('settled titles are skipped, not re-collected',
      !next.some(t => done[`بحث:${t}`] !== undefined), next.slice(0, 3).join(', '));
    eq('the frontier moves past them', next[0], 'مقاله 700');
    eq('a capped run still gets a FULL batch past the frontier', next.length, 60);
  } finally {
    if (prevDir === undefined) delete process.env.BOT_STATE_DIR;
    else process.env.BOT_STATE_DIR = prevDir;
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log('\n== positive control: the selector matches something real ==');
ok('a real bullet from the category IS selected', decide(BULLET('پیوند =//en.wikipedia.org/w/index.php?title=Alan_Kulwicki&oldid=1327721241|عنوان = Alan Kulwicki|زبان =انگلیسی')).act === true);

console.log(`\n${pass} گذراند، ${fails.length} ناکام`);
if (fails.length) { for (const f of fails) console.log(`  - ${f}`); process.exit(1); }
