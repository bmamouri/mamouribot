/**
 * وظیفهٔ ۲۲ — offline tests.
 *
 *   npx tsx src/tasks/task-22/isbn.test.ts
 *
 * Values are real ones from the ۷ دسامبر ۲۰۲۶ survey of «رده:خطاهای یادکرد: شابک» and of
 * the pages that use «شابک نادرست»; the page each came from is named beside it.
 */
import { buildReport } from './isbn-cleanup.js';
import { engineCheck, fixCitation, fixPage, isValidIsmn, repair, reverseGroups, skeleton, tidy } from './isbn.js';

let pass = 0;
const fails: string[] = [];
function ok(what: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${what}`); }
  else { fails.push(`${what}${detail ? ` — ${detail}` : ''}`); console.log(`  ✗ ${what}\n      ${detail}`); }
}
const eq = (what: string, a: unknown, b: unknown) =>
  ok(what, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

console.log('== engineCheck matches the module ==');
eq('valid ISBN-10', engineCheck('0-306-40615-2'), 'ok');
eq('valid ISBN-10 in Persian digits', engineCheck('۹۶۴-۹۱۱۳۱-۵-۰'), 'ok');
eq('valid ISBN-10 in Arabic-Indic digits', engineCheck('٩٦٤-٩١١٣١-۵-٠'), 'ok');
eq('valid ISBN-13', engineCheck('978-0-486-23356-7'), 'ok');
eq('checksum failure (عارف قزوینی)', engineCheck('964-6409-17-5'), 'check');
eq('en dash is an invalid character', engineCheck('۹۷۸–۱۸۴۸۸۴۴۱۷۹'), 'char');
eq('lowercase x is an invalid character', engineCheck('964-405-380-x'), 'char');
eq('979-0 is the ISMN group', engineCheck('979-0-802605-02-2'), 'group');
eq('wrong prefix', engineCheck('987-964-8223-43-9'), 'prefix');
eq('wrong length', engineCheck('97896496431479'), 'length');
eq('X not last', engineCheck('X964-303-044'), 'form');
eq('630/631 is an ASIN', engineCheck('6300000001'), 'group');

console.log('\n== tidy: formatting only, never a digit ==');
eq('label and direction marks (باینگان)', tidy('شابک: {{چر}}ISBN 964-342-165-1{{رچ}}'), '964-342-165-1');
eq('en dash', tidy('۹۷۸–۱۸۴۸۸۴۴۱۷۹'), '۹۷۸-۱۸۴۸۸۴۴۱۷۹');
eq('trailing full stop', tidy('1-880619-09-1.'), '1-880619-09-1');
eq('leading ZWNJ', tidy('\u200c9644452739'), '9644452739');
eq('lowercase x', tidy('964-405-380-x'), '964-405-380-X');
eq('Persian digits stay Persian', tidy('شابک: ۹۶۴–۳۴۲–۱۶۵–۱'), '۹۶۴-۳۴۲-۱۶۵-۱');
eq('bidi embedding around the value', tidy('\u202b\u202d978-622-6983-96-9\u202c\u202c\u202c'), '978-622-6983-96-9');

console.log('\n== reversed groups ==');
eq('the dictionary citation repeated on 627 pages', reverseGroups('٠-۵-٩١١٣١-٩٦٤'), '٩٦٤-٩١١٣١-۵-٠');
eq('…and it then validates', engineCheck(reverseGroups('٠-۵-٩١١٣١-٩٦٤')!), 'ok');
eq('only when the last group is a registration prefix', reverseGroups('0-8128-2174-0'), null);
eq('reversed with en dashes (داوید ساسونی): reversal wins over tidy', repair('۰–۰۷۴۶-۰۶–۹۶۴'), { value: '۹۶۴-۰۶-۰۷۴۶-۰', fix: 'reversed' });
ok('…because a reversed ISBN-10 passes the checksum too', engineCheck('۰-۰۷۴۶-۰۶-۹۶۴') === 'ok' && engineCheck('۹۶۴-۰۶-۰۷۴۶-۰') === 'ok');
eq('two groups is not enough to tell', reverseGroups('91131-964'), null);

console.log('\n== repair ladder ==');
eq('valid value: nothing to do', repair('0-306-40615-2'), null);
eq('checksum failure is never guessed', repair('964-6409-17-5'), null);
eq('wrong check digit on a 978 is never guessed', repair('978-964-416-020-7'), null);
eq('transposable typo is never guessed', repair('99930-1-001-7'), null);
eq('tidy', repair('۹۷۸–۱۸۴۸۸۴۴۱۷۹'), { value: '۹۷۸-۱۸۴۸۸۴۴۱۷۹', fix: 'tidy' });
eq('reversed', repair('٠-۵-٩١١٣١-٩٦٤'), { value: '٩٦٤-٩١١٣١-۵-٠', fix: 'reversed' });
eq('same book twice (سپهر ذبیح)', repair('0-8179-8421-6, 9780817984212'), { value: '9780817984212', fix: 'dedupe' });
eq('two different books stay', repair('978-3-319-49512-5 - 978-3-319-49510-1'), null);
eq('formatnum', repair('{{formatnum:978-0-691-11610-5}}')?.fix, 'formatnum');
eq('ISMN in the ISBN field is not repaired', repair('979-0-802605-02-2'), null);
ok('the ISMN really is valid', isValidIsmn('979-0-802605-02-2'));

console.log('\n== the flag ==');
{
  const c = '{{یادکرد کتاب | نام خانوادگی = خالقی | عنوان = سرگذشت موسیقی ایران | سال = ۱۳۵۳ | شابک = 964-6409-17-5 | شابک نادرست = بله}}';
  eq('wrap and drop the flag (عارف قزوینی)', fixCitation(c).after,
     '{{یادکرد کتاب | نام خانوادگی = خالقی | عنوان = سرگذشت موسیقی ایران | سال = ۱۳۵۳ | شابک = ((964-6409-17-5))}}');
}
{
  const c = '{{یادکرد کتاب|عنوان=الف|شابک=۹۶۴-۰۳۴-۸۵۲-X|شابک نادرست=بله}}';
  eq('flag beside a valid ISBN: only the flag goes', fixCitation(c).after, '{{یادکرد کتاب|عنوان=الف|شابک=۹۶۴-۰۳۴-۸۵۲-X}}');
}
{
  const c = '{{یادکرد کتاب|عنوان=الف|شابک=|شابک نادرست=|access-date=۱۲ ژانویه ۲۰۲۴}}';
  eq('empty flag goes, empty ISBN stays (رجعت…)', fixCitation(c).after, '{{یادکرد کتاب|عنوان=الف|شابک=|access-date=۱۲ ژانویه ۲۰۲۴}}');
}
{
  const c = '{{یادکرد|فصل=الف|سال=۲۰۰۱|شابک نادرست=586031511}}';
  const r = fixCitation(c);
  eq('a number in the flag is left for a person (فیزیک پزشکی)', r.after, c);
  eq('…and reported', r.unresolved.map(u => u.reason), ['flag-value']);
}
{
  const c = '{{cite book|title=A|isbn=0-12-345678-0|ignore-isbn-error=true}}';
  eq('en flag', fixCitation(c).after, '{{cite book|title=A|isbn=((0-12-345678-0))}}');
}
{
  const c = '{{یادکرد کتاب|عنوان=الف|شابک=((964-6409-17-5))|شابک نادرست=بله}}';
  eq('never double-wrapped', fixCitation(c).after, '{{یادکرد کتاب|عنوان=الف|شابک=((964-6409-17-5))}}');
}
{
  const c = '{{یادکرد کتاب|عنوان=الف|شابک=٠-۵-٩١١٣١-٩٦٤|شابک نادرست=بله}}';
  eq('a flagged ISBN that a repair makes valid is repaired, not wrapped', fixCitation(c).after,
     '{{یادکرد کتاب|عنوان=الف|شابک=٩٦٤-٩١١٣١-۵-٠}}');
}
{
  const c = '{{یادکرد کتاب|عنوان=الف|شابک=964-6409-17-5|شابک نادرست=خیر}}';
  eq('negative flag: removed, nothing wrapped', fixCitation(c).after, '{{یادکرد کتاب|عنوان=الف|شابک=964-6409-17-5}}');
}
{
  const c = '{{یادکرد کتاب\n|عنوان=الف\n|شابک=964-6409-17-5\n|شابک نادرست=بله\n}}';
  eq('one-per-line layout kept', fixCitation(c).after, '{{یادکرد کتاب\n|عنوان=الف\n|شابک=((964-6409-17-5))\n}}');
}

console.log('\n== ISMN in the ISBN field: left for a person ==');
{
  const c = '{{یادکرد کتاب|عنوان=ردیف|شابک = 979-0-802605-02-2 }}';
  const r = fixCitation(c);
  eq('not moved (Huji: the book may have its own ISBN)', r.after, c);
  eq('…and reported as an ISMN', r.unresolved.map(u => u.reason), ['ismn']);
  const p = '{{یادکرد کتاب|عنوان=ردیف|شابک=۹۷۹۰۸۰۲۶۰۴۳۲۲}}';
  eq('Persian digits: also left', fixCitation(p).after, p);
  eq('…and reported as an ISMN', fixCitation(p).unresolved.map(u => u.reason), ['ismn']);
  const d = '{{یادکرد کتاب|عنوان=ردیف|شابک=979–0–802605–02–2}}';
  eq('not even tidied', fixCitation(d).after, d);
}
{
  const c = '{{یادکرد کتاب|عنوان=ردیف|شابک=979-0-802605-02-3}}';
  eq('an invalid 9790 number is reported by the module reason', fixCitation(c).unresolved.map(u => u.reason), ['group']);
}
{
  const c = '{{یادکرد کتاب|عنوان=ردیف|شابک=979-0-802605-02-2|شابک نادرست=بله}}';
  eq('under the flag it is wrapped like any other value', fixCitation(c).after, '{{یادکرد کتاب|عنوان=ردیف|شابک=((979-0-802605-02-2))}}');
}

console.log('\n== what must never change ==');
{
  const t = 'متن [https://example.com/isbn-9780815635741-hbk نشانی] و {{یادکرد وب|نشانی=https://x.org/isbn/964-6409-17-5|عنوان=الف}}';
  eq('ISBN-like text in URLs and prose', fixPage(t).changed, false);
}
{
  const t = '{{یادکرد کتاب|عنوان=الف|شابک=۹۶۴۹۱۱۳۱۵۰}}';
  eq('valid Persian-digit ISBN is not "normalised"', fixPage(t).changed, false);
}
{
  const t = '<!-- {{یادکرد کتاب|شابک=٠-۵-٩١١٣١-٩٦٤}} --><nowiki>{{یادکرد کتاب|شابک=٠-۵-٩١١٣١-٩٦٤}}</nowiki>';
  eq('comments and nowiki', fixPage(t).changed, false);
}
{
  const t = '{{جعبه اطلاعات کتاب|شابک=٠-۵-٩١١٣١-٩٦٤}}';
  eq('non-citation templates', fixPage(t).changed, false);
}
{
  const t = '{{یادکرد کتاب|عنوان=الف|شابک=978-1-58826-080-2 {{Please check ISBN|reason=x}}}}';
  const r = fixPage(t);
  eq('a value with another template in it is left', r.changed, false);
  eq('…and reported as markup', r.unresolved.map(u => u.reason), ['markup']);
}
{
  const t = '{{یادکرد کتاب|عنوان=الف|شابک=978-964-213-486-3}}';
  const r = fixPage(t);
  eq('Iranian checksum failure without a flag: untouched', r.changed, false);
  eq('…and reported', r.unresolved.map(u => u.reason), ['check']);
}

console.log('\n== skeleton: the proof that nothing else moved ==');
{
  const a = 'الف {{یادکرد کتاب|عنوان=ب|شابک=964-6409-17-5|شابک نادرست=بله}} پ';
  const r = fixPage(a);
  ok('the fix leaves the skeleton unchanged', skeleton(a) === skeleton(r.text));
  ok('a change to the title would not', skeleton(a) !== skeleton(r.text.replace('عنوان=ب', 'عنوان=ت')));
}

console.log('\n== idempotent ==');
{
  const t = '{{یادکرد کتاب|عنوان=الف|شابک=٠-۵-٩١١٣١-٩٦٤}}\n{{cite book|isbn=0-8179-8421-6, 9780817984212}}\n'
    + '{{یادکرد کتاب|شابک=964-6409-17-5|شابک نادرست=بله}}';
  const once = fixPage(t).text;
  eq('a second pass changes nothing', fixPage(once).changed, false);
}

console.log('\n== report ==');
{
  const txt = buildReport([{ title: 'الف', key: 'شابک', value: '964-6409-17-5', reason: 'check' }]);
  ok('lists the article', txt.includes('[[الف]]'));
  ok('values are nowiki-wrapped', txt.includes('<nowiki>964-6409-17-5</nowiki>'));
}
{
  const txt = buildReport([
    { title: 'الف', key: 'شابک', value: '964-6409-17-5', reason: 'check' },
    { title: 'ردیف', key: 'شابک', value: '979-0-802605-02-2', reason: 'ismn' },
  ]);
  const sec = txt.indexOf('== شابم در پارامتر شابک ==');
  ok('ISMNs get their own section', sec > 0);
  ok('…after the main table, and only there', txt.indexOf('[[ردیف]]') > sec && txt.indexOf('[[الف]]') < sec);
}

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('  ✗ ' + f); process.exit(1); }
