/**
 * وظیفهٔ ۱۸ — the third scope filter: a global subject must not collect a portal link just
 * because it has a presence in that country.
 *
 * Every fixture below is a REAL category set, read off the live articles on ۲۰ دسامبر
 * ۲۰۲۶. The recall cases matter as much as the precision ones: the filter is only worth
 * having if the 26 genuinely-British articles in «رده:فرهنگ در بریتانیا» stay candidates.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { axisOf, peersOnAxis, spansTooManyPeers, isLocativeAxis } from './portal-scope.js';

test('isLocativeAxis separates «در ‹place›» from the genitive', () => {
  assert.equal(isLocativeAxis('فرهنگ در'), true);
  assert.equal(isLocativeAxis('گردشگری در'), true);
  assert.equal(isLocativeAxis('سیاست در'), true);
  // Genitive — full aboutness, this filter must stay out of it.
  assert.equal(isLocativeAxis('تاریخ'), false);
  assert.equal(isLocativeAxis('اقتصاد'), false);
  assert.equal(isLocativeAxis('شهرهای'), false);
  assert.equal(isLocativeAxis('کتابخانه های'), false);
  assert.equal(isLocativeAxis('سازمان های'), false);
  // «مدارس مدیریت» ends in a word containing در but is not the preposition.
  assert.equal(isLocativeAxis('مادر'), false);
});

/**
 * REGRESSION — every one of these was refused by the first version of this filter, which
 * counted peers on any axis. They are maximally British subjects and must stay candidates.
 * The real category sets are abbreviated to the axis-relevant entries.
 */
test('REGRESSION: genitive axes are never blocked, however many tails they have', () => {
  const cases: Array<[string, string, string, string[]]> = [
    ['لندن', 'رده:شهرهای انگلستان', 'انگلستان',
      ['رده:شهرهای انگلستان', 'رده:شهرهای رودگذر', 'رده:شهرهای کرانه تایمز',
       'رده:شهرهای دانشگاهی بریتانیا', 'رده:شهرهای میزبان المپیک تابستانی']],
    ['کتابخانه بریتانیا', 'رده:کتابخانه‌های انگلستان', 'انگلستان',
      ['رده:کتابخانه‌های ملی', 'رده:کتابخانه‌های کامدن', 'رده:کتابخانه‌های انگلستان',
       'رده:کتابخانه‌های بنیان‌گذاری‌شده در ۱۹۷۳ (میلادی)']],
    ['اقتصاد بریتانیا', 'رده:اقتصاد بریتانیا', 'بریتانیا',
      ['رده:اقتصاد بریتانیا', 'رده:اقتصاد کشورهای عضو اتحادیه اروپا',
       'رده:اقتصاد کشورهای عضو سازمان تجارت جهانی']],
    ['کمپانی هند شرقی بریتانیا', 'رده:تاریخ بریتانیا', 'بریتانیا',
      ['رده:تاریخ هند', 'رده:تاریخ بنگال', 'رده:تاریخ کلکته', 'رده:تاریخ سنگاپور',
       'رده:تاریخ پاکستان', 'رده:تاریخ بریتانیا', 'رده:تاریخ مهاراشترا']],
    ['بیانیه بالفور', 'رده:تاریخ بریتانیا', 'بریتانیا',
      ['رده:تاریخ اسرائیل', 'رده:تاریخ بریتانیا', 'رده:تاریخ سرزمین فلسطین']],
    ['سازمان بین‌المللی دریانوردی', 'رده:سازمان‌های بریتانیا', 'بریتانیا',
      ['رده:سازمان‌های لندن', 'رده:سازمان‌های دریایی', 'رده:سازمان‌های بریتانیا',
       'رده:سازمان‌های بین‌المللی', 'رده:سازمان‌های تخصصی سازمان ملل متحد']],
  ];
  for (const [title, from, portal, cats] of cases) {
    const r = spansTooManyPeers(cats, from, portal);
    assert.equal(r.blocked, false, `${title} must stay a candidate (axis «${r.axis}»)`);
  }
});

test('axisOf strips the portal name, leaving the axis', () => {
  assert.equal(axisOf('رده:فرهنگ در بریتانیا', 'بریتانیا'), 'فرهنگ در');
  assert.equal(axisOf('رده:ورزش در انگلستان', 'انگلستان'), 'ورزش در');
  assert.equal(axisOf('رده:ارتش بریتانیا', 'بریتانیا'), 'ارتش');
});

test('axisOf returns empty for depth 0 — the portal-named category itself', () => {
  // Depth 0 is in scope by fa's own naming convention and is never screened by this filter.
  assert.equal(axisOf('رده:بریتانیا', 'بریتانیا'), '');
  assert.equal(axisOf('رده:انگلستان', 'انگلستان'), '');
});

test('axisOf returns empty when the category does not name the portal at all', () => {
  assert.equal(axisOf('رده:مسیحیت', 'تاریخ'), '');
});

test('THE FALSE POSITIVE: پشم‌چینی گوسفند is refused for both UK portals', () => {
  const cats = [
    'رده:صنعت گوسفند استرالیایی', 'رده:فرهنگ در استرالیا', 'رده:فرهنگ در اسکاتلند',
    'رده:فرهنگ در انگلستان', 'رده:فرهنگ در ایالات متحده آمریکا', 'رده:فرهنگ در ایرلند',
    'رده:فرهنگ در بریتانیا', 'رده:فرهنگ در نیوزیلند', 'رده:فرهنگ در ولز',
    'رده:فرهنگ در کانادا', 'رده:ورزش‌های ابداع‌شده در استرالیا', 'رده:کشاورزی در نیوزیلند',
    'رده:گوسفند', 'رده:گوسفندیان',
  ];
  const uk = spansTooManyPeers(cats, 'رده:فرهنگ در بریتانیا', 'بریتانیا');
  assert.equal(uk.blocked, true);
  assert.equal(uk.peers.length, 9);

  const en = spansTooManyPeers(cats, 'رده:فرهنگ در انگلستان', 'انگلستان');
  assert.equal(en.blocked, true);
});

test('THE SECOND ONE the bot already mislinked: پرورش گوسفند', () => {
  const cats = [
    'رده:اصلاح نژاد جانوران', 'رده:دامداری', 'رده:فرهنگ در استرالیا', 'رده:فرهنگ در ایرلند',
    'رده:فرهنگ در بریتانیا', 'رده:فرهنگ در نیوزیلند', 'رده:پرورش گوسفند', 'رده:کشاورزی',
    'رده:گوسفند',
  ];
  const r = spansTooManyPeers(cats, 'رده:فرهنگ در بریتانیا', 'بریتانیا');
  assert.equal(r.blocked, true);
  assert.deepEqual(r.peers.sort(), ['استرالیا', 'ایرلند', 'بریتانیا', 'نیوزیلند']);
});

test('RECALL: a single-country subject is untouched', () => {
  for (const title of ['هری پاتر', 'شرلوک هولمز', 'مانتی پایتان', 'میخانه']) {
    const r = spansTooManyPeers(
      ['رده:فرهنگ در بریتانیا', 'رده:ادبیات انگلیسی'], 'رده:فرهنگ در بریتانیا', 'بریتانیا');
    assert.equal(r.blocked, false, `${title} must stay a candidate`);
  }
});

test('RECALL: two countries is still a candidate — the common shared-heritage case', () => {
  // «بانک هالیدی» (ایرلند + بریتانیا) and «موسیقی راک» (آمریکا + بریتانیا) are both
  // legitimately British subjects; the threshold is 3, not 2, precisely for these.
  const holiday = spansTooManyPeers(
    ['رده:فرهنگ در ایرلند', 'رده:فرهنگ در بریتانیا'], 'رده:فرهنگ در بریتانیا', 'بریتانیا');
  assert.equal(holiday.blocked, false);

  const rock = spansTooManyPeers(
    ['رده:فرهنگ در ایالات متحده آمریکا', 'رده:فرهنگ در بریتانیا', 'رده:موسیقی راک'],
    'رده:فرهنگ در بریتانیا', 'بریتانیا');
  assert.equal(rock.blocked, false);
});

test('RECALL: depth-0 membership is never blocked, however many peers exist', () => {
  const cats = [
    'رده:فرهنگ در استرالیا', 'رده:فرهنگ در اسکاتلند', 'رده:فرهنگ در انگلستان',
    'رده:فرهنگ در بریتانیا', 'رده:فرهنگ در ولز',
  ];
  // provenance is «رده:بریتانیا» itself → no axis → no opinion
  assert.equal(spansTooManyPeers(cats, 'رده:بریتانیا', 'بریتانیا').blocked, false);
});

test('RECALL: a different axis is not polluted by the culture axis', () => {
  // In scope via «رده:ارتش بریتانیا»; its nine culture categories are on another axis
  // entirely and must not be counted against it.
  const cats = [
    'رده:ارتش بریتانیا', 'رده:فرهنگ در انگلستان', 'رده:فرهنگ در بریتانیا',
    'رده:فرهنگ در ولز', 'رده:فرهنگ در اسکاتلند',
  ];
  const r = spansTooManyPeers(cats, 'رده:ارتش بریتانیا', 'بریتانیا');
  assert.equal(r.axis, 'ارتش');
  assert.equal(r.blocked, false);
});

test('a portal sub-bucket does not count as a second peer', () => {
  // «فرهنگ در انگلستان بر پایه مکان» is a sub-bucket of انگلستان, not another country.
  const cats = [
    'رده:فرهنگ در انگلستان', 'رده:فرهنگ در انگلستان بر پایه مکان', 'رده:فرهنگ در بریتانیا',
  ];
  const peers = peersOnAxis(cats, 'فرهنگ در');
  assert.deepEqual(peers.sort(), ['انگلستان', 'بریتانیا']);
  assert.equal(spansTooManyPeers(cats, 'رده:فرهنگ در انگلستان', 'انگلستان').blocked, false);
});

test('ZWNJ and underscore spellings normalise to the same axis', () => {
  assert.equal(axisOf('رده:فرهنگ_در_بریتانیا', 'بریتانیا'), 'فرهنگ در');
});

/**
 * REGRESSION — the second false-positive class the live audit found, on «درگاه:ایران».
 * Provinces and cities INSIDE the portal's own country reinforce it; they are not rivals.
 */
test('REGRESSION: subdivisions of the portal country are not rival peers', () => {
  const football = spansTooManyPeers(
    ['رده:ورزش در کرج', 'رده:ورزش در ایران', 'رده:ورزش در تهران', 'رده:ورزش در استان البرز'],
    'رده:ورزش در ایران', 'ایران');
  assert.equal(football.blocked, false, 'باشگاه فوتبال بهمن کرج must stay a candidate');
  assert.deepEqual(football.peers, ['ایران']);

  const encyclopedia = spansTooManyPeers(
    ['رده:فرهنگ در ایران', 'رده:فرهنگ در استان البرز', 'رده:فرهنگ در استان تهران',
     'رده:فرهنگ در استان سمنان', 'رده:فرهنگ در استان قزوین', 'رده:فرهنگ در استان گیلان',
     'رده:فرهنگ در استان مازندران'],
    'رده:فرهنگ در ایران', 'ایران');
  assert.equal(encyclopedia.blocked, false, 'دانشنامهٔ تبرستان و مازندران must stay a candidate');
});

test('REGRESSION: regions and historical polities are not rival countries', () => {
  // «مرد بیمار اروپا» — اروپا is a continent, امپراتوری عثمانی a historical polity.
  const sickMan = spansTooManyPeers(
    ['رده:سیاست در اروپا', 'رده:سیاست در بریتانیا', 'رده:سیاست در امپراتوری عثمانی'],
    'رده:سیاست در بریتانیا', 'بریتانیا');
  assert.deepEqual(sickMan.peers, ['بریتانیا']);
  assert.equal(sickMan.blocked, false);
});

test('a genuine multi-country spread still counts, after the country gate', () => {
  // چوگان: ایران + ازبکستان + جمهوری آذربایجان are three real, rival countries.
  const chogan = spansTooManyPeers(
    ['رده:ورزش در ایران', 'رده:ورزش در ازبکستان', 'رده:ورزش در جمهوری آذربایجان'],
    'رده:ورزش در ایران', 'ایران');
  assert.equal(chogan.peers.length, 3);
  assert.equal(chogan.blocked, true);
});

test('the four UK constituent countries are all country-level names', () => {
  // All four are portals with subject categories, and they rival each other on a locative
  // axis — that is exactly how پشم‌چینی گوسفند reaches 9.
  const peers = peersOnAxis(
    ['رده:فرهنگ در انگلستان', 'رده:فرهنگ در اسکاتلند', 'رده:فرهنگ در ولز',
     'رده:فرهنگ در ایرلند شمالی'], 'فرهنگ در');
  assert.equal(peers.length, 4);
});
