/**
 * وظیفهٔ ۲۳ — offline tests for the wikitext layer.
 *
 *   npx tsx src/tasks/task-23/wikitext.test.ts
 *
 * Fragments are taken from the ۹ دسامبر ۲۰۲۶ survey; the source article is named beside each.
 */
import { canonicalTitle, isNearMiss, normalKey } from './normalise.js';
import {
  addNavbox, findMention, linkMention, linkTargets, removeOrphanTag, retargetEnLinks,
  retargetRedLinks, skeleton,
} from './wikitext.js';

let pass = 0;
const fails: string[] = [];
function ok(what: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${what}`); }
  else { fails.push(`${what}${detail ? ` — ${detail}` : ''}`); console.log(`  ✗ ${what}\n      ${detail}`); }
}
const eq = (what: string, a: unknown, b: unknown) =>
  ok(what, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

const TAG = new Set(['یتیم', 'مقاله یتیم', 'Orphan']);

console.log('== normalise: what counts as the same title ==');
{
  ok('ZWNJ ↔ space', isNearMiss('آبجو در هنگ کنگ', 'آبجو در هنگ‌کنگ'));
  ok('Arabic yeh', isNearMiss('مرشديه', 'مرشدیه'));
  ok('Arabic teh marbuta', isNearMiss('فاطمة عبدالرحیم', 'فاطمه عبدالرحیم'));
  ok('Latin digits', isNearMiss('جاده ملی 3 استونی', 'جاده ملی ۳ استونی'));
  ok('Latin digits in a year', isNearMiss('خانه اپرای بوستون (1909)', 'خانه اپرای بوستون (۱۹۰۹)'));
  ok('underscores are spaces', isNearMiss('آب_بخشان_(شازند)', 'آب‌بخشان (شازند)'));
  // Dropping a space joins two words into another one: «کلیمانجارو» linked She-Ra this way.
  ok('a dropped space is NOT a near-miss (شی را / شیرا)', !isNearMiss('شی را', 'شیرا'));
  ok('a dropped space is NOT a near-miss (نیو برگ / نیوبرگ)', !isNearMiss('نیو برگ', 'نیوبرگ'));
  ok('the same title is not a near-miss (it would be blue)', !isNearMiss('تهران', 'تهران'));
  ok('first Latin letter case is MediaWiki\'s, not a difference', !isNearMiss('scapy', 'Scapy'));
  eq('ZWJ/RLM dropped, ZWNJ is a space', normalKey('آب\u200fانبار\u200cهارون'), 'آبانبار هارون');
  eq('canonical title', canonicalTitle('  a__b  '), 'A b');
}

console.log('== A: [[:en:X|L]] → the fa article ==');
{
  const map = new Map([
    ['Cross-race effect', 'اثر نژاد متقابل'],
    ['Naomi Kusumi', 'نائومی کوسومی'],
    ['Scapy', 'اسکپی'],
    ['Kolmanskop', 'کولمانسکوپ'],
    ['Alan Bullock', 'آلن بولاک'],
    ['Volzhsky District, Samara Oblast', 'شهرستان وولژسکی (استان سامارا)'],
    ['Inter-war period', 'دوره میان‌جنگ ۱۹۱۸'],
  ]);
  // فهرست سوگیری‌های شناختی
  let r = retargetEnLinks('| [[:en:Cross-race effect|اثر نژاد متقابل]] || x', map);
  eq('label equal to the title drops the pipe', r.text, '| [[اثر نژاد متقابل]] || x');
  // کیاس؛هد
  r = retargetEnLinks('{{anime voices|[[:en:Naomi Kusumi|نائومی کوسومی]]}}', map);
  eq('inside a template it still works', r.text, '{{anime voices|[[نائومی کوسومی]]}}');
  // تزریق بسته
  r = retargetEnLinks('* [[:en:Scapy|Scapy]]', map);
  eq('a Latin label is kept as the editor wrote it', r.text, '* [[اسکپی|Scapy]]');
  // بیابان نامیب: [[کولمانس‌کوپ]] ([[:en:Kolmanskop|en]])
  const nam = '[[کولمانس‌کوپ]] ([[:en:Kolmanskop|en]]) در بیابان';
  r = retargetEnLinks(nam, map);
  eq('a deliberate "(en)" marker is left alone', r.text, nam);
  eq('…and recorded as declined', r.declined.length, 1);
  r = retargetEnLinks('[[:en:Kolmanskop]]', map);
  eq('a label-less [[:en:X]] is left alone (the reader would see an English title)', r.text, '[[:en:Kolmanskop]]');
  r = retargetEnLinks('[[en:Scapy]]', map);
  eq('[[en:X]] without the colon is a sidebar interlanguage link, never touched', r.text, '[[en:Scapy]]');
  r = retargetEnLinks('[[:en:Scapy#History|تاریخچه]]', map);
  eq('a link into an en section is left alone', r.text, '[[:en:Scapy#History|تاریخچه]]');
  r = retargetEnLinks('<!-- [[:en:Scapy|Scapy]] -->', map);
  eq('inside a comment: untouched', r.text, '<!-- [[:en:Scapy|Scapy]] -->');
  r = retargetEnLinks('{{cite book|title=[[:en:Inter-war period|x]]}}', map);
  eq('a Persian-digit title inside a template is refused (an en cite makes it red)', r.text, '{{cite book|title=[[:en:Inter-war period|x]]}}');
  r = retargetEnLinks('[[:en:Volzhsky District, Samara Oblast|Volzhsky District]] (۹۹۰)', map);
  eq('label kept, target fa', r.text, '[[شهرستان وولژسکی (استان سامارا)|Volzhsky District]] (۹۹۰)');
  r = retargetEnLinks('[[:en:Unknown thing|چیز]]', map);
  eq('a target not in the map is untouched', r.text, '[[:en:Unknown thing|چیز]]');
  eq('…and counted as nothing', r.applied, 0);
  r = retargetEnLinks('[[:EN: Scapy |Scapy]]', map);
  eq('prefix case and spaces tolerated', r.text, '[[اسکپی|Scapy]]');
}

console.log('== R1: a near-miss red link → the orphan ==');
{
  const map = new Map([
    ['آبجو در هنگ کنگ', 'آبجو در هنگ‌کنگ'],
    ['مرشديه', 'مرشدیه'],
    ['خانه اپرای بوستون (1909)', 'خانه اپرای بوستون (۱۹۰۹)'],
  ]);
  let r = retargetRedLinks('در [[آبجو در هنگ کنگ]] آمده', map);
  eq('the reader keeps seeing the same words', r.text, 'در [[آبجو در هنگ‌کنگ|آبجو در هنگ کنگ]] آمده');
  r = retargetRedLinks('[[مرشديه|مرشدیه]]', map);
  eq('label equal to the new title drops the pipe', r.text, '[[مرشدیه]]');
  r = retargetRedLinks('[[آبجو_در_هنگ_کنگ#تاریخ|تاریخ]]', map);
  eq('fragment kept, label kept', r.text, '[[آبجو در هنگ‌کنگ#تاریخ|تاریخ]]');
  r = retargetRedLinks('{{x|[[خانه اپرای بوستون (1909)]]}}', map);
  eq('Persian-digit target inside a template refused', r.text, '{{x|[[خانه اپرای بوستون (1909)]]}}');
  r = retargetRedLinks('[[رده:آبجو در هنگ کنگ]] [[:en:مرشديه]]', map);
  eq('category and interwiki links are never near-misses', r.text, '[[رده:آبجو در هنگ کنگ]] [[:en:مرشديه]]');
  r = retargetRedLinks('<nowiki>[[مرشديه]]</nowiki>', map);
  eq('nowiki untouched', r.text, '<nowiki>[[مرشديه]]</nowiki>');
}

console.log('== T: where the navbox goes ==');
{
  const present = new Set(['دوون شرقی', 'East Devon']);
  const art = 'متن مقاله.\n\n== منابع ==\n{{پانویس}}\n\n{{داده‌های کتابخانه‌ای}}\n[[رده:روستاهای دوون]]\n{{دوون-خرد}}';
  let r = addNavbox(art, 'دوون شرقی', present);
  ok('inserted', 'text' in r);
  if ('text' in r) eq('above authority control', r.text, 'متن مقاله.\n\n== منابع ==\n{{پانویس}}\n\n{{دوون شرقی}}\n{{داده‌های کتابخانه‌ای}}\n[[رده:روستاهای دوون]]\n{{دوون-خرد}}');
  r = addNavbox('متن.\n{{نوار درگاه|انگلستان}}\n[[رده:الف]]', 'دوون شرقی', present);
  if ('text' in r) eq('above the portal bar', r.text, 'متن.\n{{دوون شرقی}}\n{{نوار درگاه|انگلستان}}\n[[رده:الف]]');
  else ok('above the portal bar', false, r.why);
  r = addNavbox('متن.\n{{دوون شمالی}}\n\n[[رده:الف]]', 'دوون شرقی', present);
  if ('text' in r) eq('after the existing navboxes', r.text, 'متن.\n{{دوون شمالی}}\n\n{{دوون شرقی}}\n[[رده:الف]]');
  else ok('after the existing navboxes', false, r.why);
  r = addNavbox('متن.\n{{East Devon}}\n[[رده:الف]]', 'دوون شرقی', present);
  ok('already there under a redirect name → refused', 'why' in r);
  r = addNavbox('متن بدون رده.', 'دوون شرقی', present);
  ok('no categories → refused', 'why' in r);
  r = addNavbox('متن.\n<!--\n[[رده:الف]]\n-->', 'دوون شرقی', present);
  ok('categories only inside a comment → refused', 'why' in r);
  r = addNavbox('متن.\n{{DEFAULTSORT:الف}}\n[[رده:الف]]', 'دوون شرقی', present);
  if ('text' in r) eq('above DEFAULTSORT', r.text, 'متن.\n{{دوون شرقی}}\n{{DEFAULTSORT:الف}}\n[[رده:الف]]');
  else ok('above DEFAULTSORT', false, r.why);
}

console.log('== the orphan tag ==');
{
  let r = removeOrphanTag('{{یتیم|تاریخ=مارس ۲۰۲۵}}\n{{جعبه اطلاعات}}\nمتن', TAG);
  eq('the whole line goes', 'text' in r ? r.text : r.why, '{{جعبه اطلاعات}}\nمتن');
  r = removeOrphanTag('{{بدون منبع}}{{یتیم|date=2025}}\nمتن', TAG);
  eq('beside another tag: only the call goes', 'text' in r ? r.text : r.why, '{{بدون منبع}}\nمتن');
  r = removeOrphanTag('{{Orphan|date=May 2020}}\nمتن', TAG);
  eq('the English redirect name', 'text' in r ? r.text : r.why, 'متن');
  r = removeOrphanTag('{{مشکلات متعدد|\n{{یتیم|تاریخ=۲۰۲۲}}\n{{بدون منبع}}\n}}\nمتن', TAG);
  ok('nested inside مشکلات متعدد → refused, for a person', 'why' in r);
  r = removeOrphanTag('متن بدون الگو', TAG);
  ok('no tag → nothing to do', 'why' in r);
  r = removeOrphanTag('<!-- {{یتیم}} -->\nمتن', TAG);
  ok('a commented-out tag is not a tag', 'why' in r);
  r = removeOrphanTag('{{یتیم}}\n{{مقاله یتیم|تاریخ=x}}\nمتن', TAG);
  eq('two copies, both go', 'text' in r ? r.text : r.why, 'متن');
  // کیم کیمون
  r = removeOrphanTag('{{یتیم|تاریخ=۲۰۲۲}}\n\n{{جعبه اطلاعات}}\nمتن', TAG);
  eq('first line: the blank line under it goes too', 'text' in r ? r.text : r.why, '{{جعبه اطلاعات}}\nمتن');
  r = removeOrphanTag('بند یک.\n\n{{یتیم}}\n\nبند دو.', TAG);
  eq('between paragraphs: one blank line stays', 'text' in r ? r.text : r.why, 'بند یک.\n\nبند دو.');
  r = removeOrphanTag('{{خرد}}\n{{یتیم}}\nمتن', TAG);
  eq('between two lines: only the tag line goes', 'text' in r ? r.text : r.why, '{{خرد}}\nمتن');
}

console.log('== M: the first prose mention ==');
{
  const art = [
    '{{جعبه اطلاعات شخص|نام=هیولای فرانکنشتاین}}',
    'فیلمی است با بازی جان بلوم و دیگران.',
    'بعدها جان بلوم بازنشسته شد.',
    '== منابع ==',
    '* جان بلوم، کتاب.',
  ].join('\n');
  const m = findMention(art, ['جان بلوم']);
  ok('found', !!m);
  if (m) {
    eq('in the first prose line, not the infobox', art.slice(0, m.at).split('\n').length, 2);
    eq('linked as the title', linkMention(art, m, 'جان بلوم (بازیگر)').split('\n')[1],
      'فیلمی است با بازی [[جان بلوم (بازیگر)|جان بلوم]] و دیگران.');
  }
  ok('not a substring of a longer word (تهرانی ≠ تهران)', findMention('مردی تهرانی بود.', ['تهران']) === null);
  ok('not glued by ZWNJ (تهران‌شناسی)', findMention('در تهران‌شناسی آمده.', ['تهران']) === null);
  ok('first mention in a heading → give up, do not link a later one',
    findMention('== جان بلوم ==\nجان بلوم بازیگر بود.', ['جان بلوم']) === null);
  ok('first mention inside a ref → give up',
    findMention('متن<ref>جان بلوم، ۲۰۰۱</ref> و جان بلوم.', ['جان بلوم']) === null);
  ok('first mention already a link → give up',
    findMention('[[جان بلوم (بازیگر)|جان بلوم]] و جان بلوم.', ['جان بلوم']) === null);
  ok('only in the bibliography section → nothing',
    findMention('متن.\n== منابع ==\n* جان بلوم، کتاب.', ['جان بلوم']) === null);
  ok('inside a quotation template → nothing',
    findMention('{{نقل قول|جان بلوم گفت}}', ['جان بلوم']) === null);
  ok('names shorter than 3 letters are never matched', findMention('آب و آب', ['آب']) === null);
  ok('«،» after the name still ends the word', findMention('بازی جان بلوم، و دیگران', ['جان بلوم']) !== null);
  // آپنبورگ-وینترفلد
  ok('half of a hyphenated name is not a mention',
    findMention("'''آپنبورگ-وینترفلد''' یک منطقه است.", ['وینترفلد']) === null);
  ok('a name inside bold is still a mention (linking inside bold is fine)',
    findMention("فیلم '''برادران در بهشت''' را ساخت.", ['برادران در بهشت']) !== null);
  const two = findMention('اول بلوم آمد، سپس جان بلوم.', ['جان بلوم', 'بلوم']);
  eq('the earliest of several names wins', two?.name, 'بلوم');
}

console.log('== skeleton: what a reader sees is unchanged ==');
{
  const o = { tagAliases: TAG, navboxes: new Set(['دوون شرقی']) };
  const before = '{{یتیم|تاریخ=۲۰۲۵}}\nدر [[آبجو در هنگ کنگ]] و [[:en:Scapy|Scapy]].\n[[رده:الف]]';
  const after = 'در [[آبجو در هنگ‌کنگ|آبجو در هنگ کنگ]] و [[اسکپی|Scapy]].\n{{دوون شرقی}}\n[[رده:الف]]';
  eq('retarget + tag removal + navbox: same skeleton', skeleton(after, o), skeleton(before, o));
  ok('a changed word changes the skeleton',
    skeleton('در [[الف|ب]] ج', o) !== skeleton('در [[الف|ب]] د', o));
  ok('a changed label changes the skeleton',
    skeleton('[[الف|ب]]', o) !== skeleton('[[الف|پ]]', o));
  eq('linkTargets', [...linkTargets('[[الف|x]] [[ب#c]] [[رده:د]] [[:en:e|f]]')], ['الف', 'ب']);
}

console.log(`\n${pass} گذشت، ${fails.length} شکست`);
if (fails.length) { for (const f of fails) console.log(`  ✗ ${f}`); process.exit(1); }
