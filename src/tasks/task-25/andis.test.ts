/**
 * Tests for وظیفهٔ ۲۵. No network.
 *
 * The inputs are real article wikitext, copied verbatim from the wiki rather than
 * retyped, because the defects this task exists to avoid are all defects of real
 * data: an unlinked value next to a linked one, a pipe inside a wikilink, a name
 * that differs from the title by one ZWNJ.
 */
import {
  anchorFor, fixZwnj, htmlText, linkTargets, list, nameClash, navboxWith,
  normName, note, orphanFields, parse, parseInfobox, redirect, resolveLinks,
  row, rowsByName, stripLinks, unresolvedLinks, COLUMNS, LINK_MAP, NOTE_FIELDS,
  UNLINK,
} from './andis.js';

let failures = 0;
function check(what: string, cond: boolean, detail = '') {
  if (!cond) { failures++; console.error(`✗ ${what}${detail ? ` — ${detail}` : ''}`); }
  else console.log(`✓ ${what}`);
}
const eq = (what: string, got: unknown, want: unknown) =>
  check(what, JSON.stringify(got) === JSON.stringify(want),
        `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

// ── اندیس آقامیرا ۲, the article whose data the 2024 merge demonstrably lost ──
const AQAMIRA = `{{جعبه اطلاعات اندیس‌های ایران
| عنوان        = آقامیرا ۲
| تصویر        = 
| روی‌نقشه      = آری
|استان =استان آذربایجان شرقی
|شهر= ورزقان
| نام اندیس=آقامیرا ۲
|نوع اندیس=[[فلزی]]
| نام ماده=[[مس]]
| نوع ماده=[[فلزی]]
|فرمول شیمیایی=Cu۲S
| نوع کانه=کالکوسیت
| پاراژنز=طلا ، نقره
|ژنز=[[رسوبی]]
|سنگ میزبان=آهک
|شکل =رگه ای
|وضعیت_لرزه=غیر فعال
}}

'''آقامیرا ۲''' یک [[اندیس (معدن)|اندیس]] فلزی است که در حوالی شهر [[ورزقان]] [[استان آذربایجان شرقی]] قرار دارد و [[کانی|مادهٔ معدنی]] موجود در آن، [[مس]] است.سنگ میزبان این اندیس آهک است<ref>{{یادکرد وب|عنوان=اطلاعات اندیس‌های ایران}}</ref>

== جستارهای وابسته ==
* [[فهرست اندیس‌های استان آذربایجان شرقی]]

== منابع ==
{{پانویس}}

[[رده:اندیس‌های استان آذربایجان شرقی]]`;

const aq = parse(AQAMIRA);

eq('infobox: نام اندیس', aq.fields['نام اندیس'], 'آقامیرا ۲');
eq('infobox: linked value kept whole', aq.fields['نوع اندیس'], '[[فلزی]]');
eq('infobox: Latin+Persian digits', aq.fields['فرمول شیمیایی'], 'Cu۲S');
eq('infobox: empty field omitted', aq.fields['تصویر'], undefined);
eq('lead name', aq.leadName, 'آقامیرا ۲');
check('lead has the ref stripped', !(aq.lead || '').includes('<ref'));

// The three values the 2024 merge dropped must all reach the row.
const aqRow = row('اندیس آقامیرا ۲', aq);
// «رگه ای» arrives as «رگه‌ای»: the value is carried, its orthography repaired.
for (const v of ['Cu۲S', 'طلا ، نقره', 'رگه\u200cای']) {
  check(`row carries «${v}» (lost in 2024)`, aqRow.includes(v));
}
eq('row name comes from the title', /\| نام = (.*)/.exec(aqRow)?.[1], 'آقامیرا ۲');
check('row drops استان (the page is the province)', !aqRow.includes('استان آذربایجان'));

// ── «شهر» is a map sheet: the value must appear, UNLINKED ──
const SHEET = AQAMIRA.replace('|شهر= ورزقان', '|شهر= [[ورزقان]]');
const sheetRow = row('اندیس آقامیرا ۲', parse(SHEET));
check('sheet value present', sheetRow.includes('برگ نقشه = ورزقان'));
check('sheet value NOT linked', !/برگ نقشه = .*\[\[/.test(sheetRow));
check('other values keep their links', sheetRow.includes('[[مس]]'));

// ── the anchor rule: derived from the title, never from the infobox ──
eq('anchor strips the اندیس prefix', anchorFor('اندیس بالا کوه'), 'بالا کوه');
eq('anchor keeps a non-prefixed title', anchorFor('آنومالی نازلو ۲'), 'آنومالی نازلو ۲');
eq('anchor strips the (اندیس) qualifier', anchorFor('سیاه‌کوه (اندیس)'), 'سیاه‌کوه');
eq('anchor keeps internal parentheses', anchorFor('اندیس آستمال (چمقان)'), 'آستمال (چمقان)');

// The seven dead anchors of April 2024: each must now come out right.
const DEAD: [string, string][] = [
  ['آنومالی نازلو ۲', 'آنومالی نازلو ۲'],        // was #نارلو ۲
  ['اندیس چمتان', 'چمتان'],                      // was #جمتان
  ['اندیس گدار معدن‌ها', 'گدار معدن‌ها'],         // was #گلدار معدن‌ها
  ['اندیس قارنی یارخ ۲', 'قارنی یارخ ۲'],        // was #یارخ ۲ (truncated)
  ['اندیس آستمال (چمقان)', 'آستمال (چمقان)'],
  ['اندیس آستمال چمتقان', 'آستمال چمتقان'],
  ['اندیس خانه شیر ۱', 'خانه شیر ۱'],
];
for (const [title, want] of DEAD) eq(`dead anchor fixed: ${title}`, anchorFor(title), want);

// The row's name and the redirect's anchor are the same string, by construction.
for (const [title] of DEAD) {
  const r = redirect(title, 'فهرست اندیس‌های معدنی استان اردبیل', 'اردبیل');
  const anchor = /\[\[[^#\]]+#([^\]]+)\]\]/.exec(r)?.[1];
  const rowName = /\| نام = (.*)/.exec(row(title, aq))?.[1];
  check(`anchor === row name: ${title}`, anchor === rowName, `${anchor} vs ${rowName}`);
}

const red = redirect('اندیس بالا کوه', 'فهرست اندیس‌های معدنی استان اردبیل', 'اردبیل');
check('redirect targets the anchor', red.includes('#بالا کوه]]'));
check('redirect carries تغییرمسیر به لنگر', red.includes('{{تغییرمسیر به لنگر}}'));
check('redirect keeps the province category', red.includes('[[رده:اندیس‌های استان اردبیل]]'));

// ── nothing populated may be dropped ──
eq('no orphan fields for a real article', orphanFields(aq.fields), []);
const WIDE = parse(AQAMIRA.replace('|وضعیت_لرزه=غیر فعال',
  '|وضعیت_لرزه=غیر فعال\n|کانی سنگین=مگنتیت\n|آنالیز=XRD\n|پتروگرافی=دارد\n|شهرستان=اهر'));
eq('still no orphans with note-only fields', orphanFields(WIDE.fields), []);
const n = note(WIDE.fields);
for (const v of ['مگنتیت', 'XRD', 'دارد', 'اهر']) {
  check(`note carries «${v}»`, n.includes(v));
}
check('note label has no underscore', !n.includes('_'));
const wideRow = row('اندیس آقامیرا ۲', WIDE);
check('wide row emits the note', wideRow.includes('| توضیحات = '));

// An unknown field is reported rather than silently dropped.
eq('an unmapped field is an orphan',
   orphanFields({ 'یک چیز تازه': 'مقدار' }), ['یک چیز تازه']);

// Every column and note field is accounted for in exactly one place.
const dup = COLUMNS.map(c => c.param).filter(p => NOTE_FIELDS.includes(p));
eq('no field is both a column and a note', dup, []);

// ── name clashes: cosmetic ones are not a human's problem, real ones are ──
const mk = (infobox: string, lead: string) =>
  parse(`{{جعبه اطلاعات اندیس‌های ایران\n| نام اندیس=${infobox}\n}}\n\n'''${lead}''' یک اندیس است.`);
eq('ZWNJ-only difference is not a clash',
   nameClash('اندیس حسین‌آباد', mk('حسین‌آباد', 'حسین آباد')), null);
eq('spacing-only difference is not a clash',
   nameClash('اندیس آنومالی اسدآباد', mk('آنومالی اسد آباد', 'آنومالی اسدآباد')), null);
eq('ي/ك difference is not a clash',
   nameClash('اندیس كوه', mk('کوه', 'كوه')), null);
check('a real difference IS a clash',
      (nameClash('اندیس جهان‌آباد', mk('جهان آباد (B۱-B۲)', 'جهان‌آباد')) || []).length > 1);
check('a layer code is a clash',
      (nameClash('اندیس معمولان۲', mk('معمولان۲(ML2)', 'معمولان۲')) || []).length > 1);
eq('identical names are not a clash',
   nameClash('اندیس بالا کوه', mk('بالا کوه', 'بالا کوه')), null);

eq('normName folds ZWNJ and ي/ك', normName('حسين‌آباد'), normName('حسین آباد'));
eq('stripLinks takes the display side', stripLinks('[[کانی|مادهٔ معدنی]]'), 'مادهٔ معدنی');
eq('stripLinks on a plain link', stripLinks('[[مس]]'), 'مس');
eq('stripLinks leaves plain text', stripLinks('آهک ماسه‌ای'), 'آهک ماسه‌ای');

// ── a pipe inside a wikilink must not truncate the value ──
const PIPED = parse(`{{جعبه اطلاعات اندیس‌های ایران
| نام اندیس=نمونه
|سنگ میزبان=[[سنگ آهک|آهک]] و [[مارن]]
|نوع ماده=فلزی
}}`);
eq('piped link survives whole', PIPED.fields['سنگ میزبان'], '[[سنگ آهک|آهک]] و [[مارن]]');
eq('the field after it is still read', PIPED.fields['نوع ماده'], 'فلزی');

// ── dead links in the field VALUES: 39 of the 131 targets the 2012 import wrote
//    are red and one is a disambiguation page, and a red table cell raises nothing ──
eq('a red target is re-pointed, display text kept',
   resolveLinks('[[رسوبی]]'), '[[سنگ رسوبی|رسوبی]]');
eq('a dab target is re-pointed to the right sense',
   resolveLinks('[[دولومیت]]'), '[[دولومیت (سنگ)|دولومیت]]');
eq('an unresolvable target loses the brackets, not the text',
   resolveLinks('[[سرب و روی]]'), 'سرب و روی');
eq('an unresolvable PIPED target keeps the DISPLAY text',
   resolveLinks('[[سنگ تزئینی|سنگ‌های تزئینی]]'), 'سنگ‌های تزئینی');
eq('a good target is untouched', resolveLinks('[[مس]]'), '[[مس]]');
eq('a redirect target is untouched — blue and lands right',
   resolveLinks('[[فلزی]]'), '[[فلزی]]');
eq('several links in one value are each handled',
   resolveLinks('[[رسوبی]] و [[سرب و روی]] و [[طلا]]'),
   '[[سنگ رسوبی|رسوبی]] و سرب و روی و [[طلا]]');
eq('plain text is untouched', resolveLinks('آهک ماسه‌ای'), 'آهک ماسه‌ای');
eq('resolveLinks never drops a character of display text',
   stripLinks(resolveLinks('[[رسوبی]] و [[سرب و روی]]')),
   stripLinks('[[رسوبی]] و [[سرب و روی]]'));

eq('linkTargets reads the target, not the label',
   linkTargets('[[سنگ آهک|آهک]] و [[مارن]]'), ['سنگ آهک', 'مارن']);

// Every key of LINK_MAP and every member of UNLINK is a target this task has
// already decided about, so neither may ever be reported as unresolved.
for (const t of [...Object.keys(LINK_MAP), ...UNLINK]) {
  if (unresolvedLinks({ 'نام ماده': `[[${t}]]` }, new Set()).length) {
    check(`«${t}» is handled, not reported unresolved`, false);
  }
}
check('every known dead target is handled', true);
eq('a target NOT in either table is reported',
   unresolvedLinks({ 'نام ماده': '[[چیزی که نیست]]' }, new Set()), ['چیزی که نیست']);
eq('a target the wiki says exists is accepted',
   unresolvedLinks({ 'نام ماده': '[[مس]]' }, new Set(['مس'])), []);
eq('the map-sheet column is not checked — it is unlinked anyway',
   unresolvedLinks({ 'شهر': '[[پرنگ]]' }, new Set()), []);
eq('a dead link in a NOTE field is reported too',
   unresolvedLinks({ 'پتروگرافی': '[[چیزی که نیست]]' }, new Set()), ['چیزی که نیست']);

eq('row() repairs the links it writes',
   row('اندیس نمونه', parse(`{{جعبه اطلاعات اندیس‌های ایران
| نام اندیس=نمونه
| نام ماده=[[سرب و روی]]
| ژنز=[[رسوبی]]
}}`)),
   '{{مدخل جدول اندیس‌ها\n| نام = نمونه\n| ماده = سرب و روی\n'
   + '| ژنز = [[سنگ رسوبی|رسوبی]]\n}}');
eq('note() repairs links too',
   note({ 'پتروگرافی': '[[رسوبی]]' }), 'پتروگرافی: [[سنگ رسوبی|رسوبی]]');

// ── a redirect is recognised, so the task never re-processes one ──
check('redirect detected',
      parse('#تغییرمسیر [[فهرست اندیس‌های معدنی استان اردبیل#بالا کوه]]').isRedirect);
check('an article is not a redirect', !aq.isRedirect);
check('«تغییر_مسیر» spelling detected',
      parse('#تغییر_مسیر [[فهرست اندیس‌های معدنی استان اردبیل#بالا کوه]]').isRedirect);

// ── the list page ──
const page = list('اردبیل', [row('اندیس آقامیرا ۲', aq)]);
check('list names its own province', page.includes("[[استان اردبیل]]'''"));
check('list opens the sortable table', page.includes('{{بالای جدول اندیس‌ها}}'));
check('list closes with the EXISTING closer', page.includes('{{پایین جدول اندیس‌ها}}'));
check('list does NOT use the nonexistent ۲ closer', !page.includes('پایین جدول اندیس‌ها ۲'));
check('list has a references section', page.includes('{{پانویس}}'));
check('list is categorised with a sort key', page.includes('[[رده:فهرست‌های اندیس‌های ایران|اردبیل]]'));
check('list explains the sheet column', page.includes('نه نام شهر'));
check('list carries the navbox', page.includes('{{اندیس‌های ایران}}'));
// The 2024 lists got this wrong: اردبیل's lead said آذربایجان شرقی.
check('list does not name another province', !/استان (?!اردبیل)[^\]]*\]\]'''/.test(page));

// ── the table must fit the article: a column is only worth its width ──
check('نوع اندیس and نوع ماده are separate params…',
      COLUMNS.some(c => c.param === 'نوع اندیس') && COLUMNS.some(c => c.param === 'نوع ماده'));
check('…but adjacent, because the template renders them as ONE column',
      Math.abs(COLUMNS.findIndex(c => c.param === 'نوع اندیس')
               - COLUMNS.findIndex(c => c.param === 'نوع ماده')) === 1);
check('عیار (5 articles of 3,020) costs no column',
      !COLUMNS.some(c => c.param === 'عیار') && NOTE_FIELDS.includes('عیار'));
check('عیار still reaches the reader, in the note',
      note({ 'عیار': '۱٫۲ درصد' }).includes('۱٫۲ درصد'));
eq('12 parameters, 11 rendered columns besides the name', COLUMNS.length, 12);

// ارتفاع and ارتفاع بلندترین نقطه disagree in 562 of the 577 articles holding both,
// and nothing says which is the اندیس. Neither gets a column; both are labelled in
// the note, so the reader sees the pair instead of one presented as the answer.
check('ارتفاع has no column of its own',
      !COLUMNS.some(c => c.param === 'ارتفاع'));
const heights = note({ 'ارتفاع': '۲۶۳۸ متر', 'ارتفاع بلندترین نقطه': '۱۵۰۰ متر' });
check('both heights survive, labelled',
      heights.includes('ارتفاع: ۲۶۳۸ متر')
      && heights.includes('ارتفاع بلندترین نقطه: ۱۵۰۰ متر'));

// ── ZWNJ: «توده ای» is not a word, «توده‌ای» is ──
eq('relative ای is bound', fixZwnj('رگه ای'), 'رگه\u200cای');
eq('…and the other two commonest', fixZwnj('توده ای و لایه ای'),
   'توده\u200cای و لایه\u200cای');
eq('participial شده is bound', fixZwnj('گزارش شده'), 'گزارش\u200cشده');
eq('plural ها is bound', fixZwnj('کانی ها'), 'کانی\u200cها');
eq('comparative تر is bound', fixZwnj('بزرگ تر'), 'بزرگ\u200cتر');
eq('a ZWNJ already there is left alone', fixZwnj('رگه\u200cای'), 'رگه\u200cای');
eq('a bare word is untouched', fixZwnj('آهک'), 'آهک');
// «ای» also opens a vocative and «ها» can stand alone; neither appears in this data,
// but the rule must not fire on a word that merely STARTS a value.
eq('a leading ای is not bound to nothing', fixZwnj('ای'), 'ای');
// The target of a link is a PAGE NAME. Rewriting it would silently repoint the link.
eq('a link target is never touched', fixZwnj('[[رگه ای]]'), '[[رگه ای]]');
eq('…but a piped label is', fixZwnj('[[رگه ای|رگه ای]]'), '[[رگه ای|رگه\u200cای]]');
eq('text around a link is fixed', fixZwnj('توده ای از [[مس]] لایه ای'),
   'توده\u200cای از [[مس]] لایه\u200cای');
check('row() repairs orthography in the note too',
      note({ 'توضیحات_سنگ': 'در نمونه گزارش شده' }).includes('گزارش\u200cشده'));

// «غیر» is a bound prefix and joins SOLID — no ZWNJ. fa's own titles are the
// evidence: غیرنظامی, غیردولتی, غیرقانونی. The payoff is sorting: وضعیت_لرزه is
// «غیر فعال» in 1,450 articles and «غیرفعال» in 130, and the column is sortable, so
// two spellings split one value into two blocks with the active rows in between.
eq('غیر joins the word after it', fixZwnj('غیر فعال'), 'غیرفعال');
eq('…so the two spellings become the SAME string', fixZwnj('غیر فعال'), fixZwnj('غیرفعال'));
eq('no ZWNJ is inserted', fixZwnj('غیر فعال').includes('\u200c'), false);
eq('غیر mid-value too', fixZwnj('وضعیت: غیر فعال'), 'وضعیت: غیرفعال');
eq('غیر فلزی, the other one that differed', fixZwnj('غیر فلزی'), 'غیرفلزی');
eq('a trailing غیر joins nothing', fixZwnj('غیر'), 'غیر');
eq('a link target keeps its spacing', fixZwnj('[[غیر فلزی]]'), '[[غیر فلزی]]');

const typeRow = (andis: string, madde: string) =>
  row('اندیس نمونه', parse(`{{جعبه اطلاعات اندیس‌های ایران
| نام اندیس=نمونه
| نوع اندیس=${andis}
| نوع ماده=${madde}
}}`));
check('identical types are sent once',
      !typeRow('فلزی', 'فلزی').includes('| نوع ماده ='));
check('types differing only by spacing are sent once — «غیرفلزی / غیر فلزی» is noise',
      !typeRow('غیرفلزی', 'غیر فلزی').includes('| نوع ماده ='));
check('types that really differ are BOTH sent, so the template can show the pair',
      typeRow('چندفلزی', 'فلزی').includes('| نوع ماده = فلزی'));
check('a link does not hide that the two agree',
      !typeRow('[[فلزی]]', 'فلزی').includes('| نوع ماده ='));

// ── the navbox: a province joins it only after its list is live ──
const NB_ALL = ['آذربایجان شرقی', 'اردبیل', 'زنجان', 'قم'];
const NB_NOW = `{{Navbox
|name  = اندیس‌های ایران
|list1 = 
* [[فهرست اندیس‌های معدنی استان آذربایجان شرقی|آذربایجان شرقی]]
* [[فهرست اندیس‌های معدنی استان اردبیل|اردبیل]]

| below = فهرست استان‌های دیگر هنوز ساخته نشده است.
}}`;
const NB_NEXT = navboxWith(NB_NOW, 'زنجان', NB_ALL);
check('navbox keeps the provinces already listed',
      NB_NEXT.includes('استان اردبیل|اردبیل]]')
      && NB_NEXT.includes('استان آذربایجان شرقی|آذربایجان شرقی]]'));
check('navbox gains the new province', NB_NEXT.includes('استان زنجان|زنجان]]'));
check('navbox does NOT gain one whose list is not built',
      !NB_NEXT.includes('استان قم|قم]]'));
check('navbox links the real «…معدنی…» titles, not the pre-2024 ones',
      !/\[\[فهرست اندیس‌های استان /.test(NB_NEXT));
check('navbox keeps the «others not built yet» note while any are missing',
      NB_NEXT.includes('هنوز ساخته نشده'));
check('navbox drops that note once every province is listed',
      !navboxWith(NB_NEXT, 'قم', NB_ALL).includes('هنوز ساخته نشده'));
check('navbox title link is not the red «فهرست فهرست‌ها» page',
      !NB_NEXT.includes('فهرست فهرست‌های اندیس‌های ایران'));
eq('navbox is idempotent', navboxWith(NB_NEXT, 'زنجان', NB_ALL), NB_NEXT);

// ── recovering a 2024 redirect's row from the list already on the wiki ──
// The regex this replaced started at the FIRST «{{مدخل» on the page however late
// the wanted name appeared, so asking for the last row handed back the whole table.
const BUILT = list('تهران', [
  '{{مدخل جدول اندیس‌ها\n| نام = الهیار\n| ماده = [[گرانیت]]\n}}',
  '{{مدخل جدول اندیس‌ها\n| نام = بادرود\n| ماده = [[سنگ آهک]]\n}}',
  '{{مدخل جدول اندیس‌ها\n| نام = جناسک\n| ماده = [[مس]]\n}}',
]);
const BY_NAME = rowsByName(BUILT);
eq('every row is found', BY_NAME.size, 3);
check('a row is just itself', BY_NAME.get('جناسک') ===
      '{{مدخل جدول اندیس‌ها\n| نام = جناسک\n| ماده = [[مس]]\n}}');
check('the LAST row does not drag the earlier ones in with it',
      !BY_NAME.get('جناسک')!.includes('الهیار')
      && !BY_NAME.get('جناسک')!.includes('بادرود'));
check('a middle row does not drag the first one in either',
      !BY_NAME.get('بادرود')!.includes('الهیار'));
eq('exactly one template call per row',
   [...BY_NAME.values()].every(r => r.split('مدخل جدول').length === 2), true);
check('a name that is not there is absent, not approximated',
      BY_NAME.get('هرانده') === undefined);
eq('empty text yields nothing', rowsByName('').size, 0);

// ── a different infobox is unmergeable, and must not look like work left ──
// اندیس آبلو carries {{جعبه اطلاعات معدن‌های ایران}}, so parse() finds no fields
// and the merge loop refuses it forever. A province picker that asks only «is
// this a redirect?» keeps choosing that province, returns no targets, and exits
// 0 — مازندران repeated that hourly for a day while 2,668 articles waited behind
// it. The picker must ask what the merge loop asks: are there FIELDS?
const OTHER_INFOBOX = `{{جعبه اطلاعات معدن‌های ایران
| عنوان = آبلو
|استان =مازندران
| نام ماده=سنگ آهک
}}

'''آبلو''' معدنی در نزدیکی روستای [[آبلو]] است.`;
check('a non-redirect article can still be unmergeable',
      !parse(OTHER_INFOBOX).isRedirect);
eq('a different infobox yields no fields',
   Object.keys(parse(OTHER_INFOBOX).fields).length, 0);
check('…while the اندیس infobox does yield fields',
      Object.keys(parse(`{{جعبه اطلاعات اندیس‌های ایران
| عنوان = آبلو
|استان =استان مازندران
| نام ماده=[[سنگ آهک]]
}}`).fields).length > 0);

// ── verify compares against rendered TEXT, not raw HTML ──
// A value is not a contiguous string in the HTML once any part of it is linked, so
// searching the markup refuses a value that is present and correct. گلیداغ was
// deferred every run over «کائولینیت - هیدرو میکا - [[کبالت]]».
const CELL = 'کائولینیت - هیدرو میکا - <a href="/wiki/%DA%A9" title="کبالت">کبالت</a>';
const WANT = 'کائولینیت - هیدرو میکا - کبالت';
check('a linked value is NOT findable in raw HTML',
      !normName(CELL).includes(normName(WANT)));
check('…but is once the tags are out',
      normName(htmlText(CELL)).includes(normName(WANT)));
eq('tags go, text stays', htmlText('<td>آهک</td>'), 'آهک');
eq('entities come back', htmlText('<td>A&amp;B</td>'), 'A&B');
eq('a numeric entity too', htmlText('&#1705;'), 'ک');
// TemplateStyles is inlined into every parse; its rule text is not page content.
check('an inlined stylesheet is not treated as content',
      !htmlText('<style>.andis-wrap td{word-break:normal}</style><td>مس</td>')
        .includes('word-break'));
eq('…and the real cell survives it',
   htmlText('<style>.x{color:red}</style><td>مس</td>'), 'مس');

if (failures) { console.error(`\n${failures} آزمون ناموفق`); process.exit(1); }
console.log('\nهمهٔ آزمون‌ها موفق');
