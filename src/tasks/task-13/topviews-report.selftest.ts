/**
 * The network-free half of «واکاوی بازدید روزانه», in the shape the bundler gates.
 *
 * The gate on the model's reason is what keeps an invented source or an unconfirmed
 * death off the page, so most of the cases are about what it must refuse.
 */
import { checkWikitext } from '../../lib/gates.js';
import {
  UNKNOWN_REASON, addDays, checkReason, classify, dayTitle, faGreg, faJalali, mergeRefresh,
  nameVariants, parseFaGreg, readCells, reformatNumberCells, renderDay, renderHeader, renderIndex, renderIndexTail,
  type NewsResult, type Row,
} from './topviews-report.js';

export function selfTest(): string {
  const fail = (m: string) => `SELFTEST FAILED (topviews): ${m}`;

  // Dates. ۲۱ اکتبر ۲۰۲۶ is ۲۹ مهر ۱۴۰۵ (Sunfyre's caption); ۲۱ مارس ۲۰۲۶ is نوروز ۱۴۰۵.
  if (faJalali('2026-10-21') !== '۲۹ مهر ۱۴۰۵') return fail(`jalali ${faJalali('2026-10-21')}`);
  if (faJalali('2026-03-21') !== '۱ فروردین ۱۴۰۵') return fail(`nowruz ${faJalali('2026-03-21')}`);
  if (faJalali('2026-11-28') !== '۷ آذر ۱۴۰۵') return fail(`azar ${faJalali('2026-11-28')}`);
  if (addDays('2026-10-31', 1) !== '2026-11-01') return fail('addDays');
  if (parseFaGreg(faGreg('2026-11-05')) !== '2026-11-05') return fail('parseFaGreg round trip');
  if (!dayTitle('2026-10-24').endsWith('/واکاوی بازدید روزانه/۲۴ اکتبر ۲۰۲۶')) return fail(dayTitle('2026-10-24'));

  // Classification.
  if (classify(9000, 9500, ['رده:کنش‌های جنسی']) !== 'group') return fail('adult not grouped');
  if (classify(4000, 3800, ['رده:کشورها']) !== 'steady') return fail('steady');
  if (classify(300000, 600, []) !== 'research') return fail('spike');
  if (classify(4000, 0, []) !== 'research') return fail('new entry');
  if (classify(9000, 100, ['رده:وبگاه‌های پورنوگرافی و شهوانی']) !== 'group') return fail('porn site not grouped');
  // Substring must not match: «رده:کنش‌های جنسی در هنر» is not on the list.
  if (classify(300000, 600, ['رده:کنش‌های جنسی در هنر']) !== 'research') return fail('category substring matched');

  // The gate.
  const res: NewsResult[] = [
    { title: 'رضا امیرخانی پس از یک سال تحمل عوارض ناشی از سانحه درگذشت - خبرگزاری مهر', url: 'https://www.mehrnews.com/news/7019956/x', description: 'رضا امیرخانی نویسنده درگذشت.', host: 'mehrnews.com', date: '2026-11-23' },
    { title: 'چرا شایعات مرگ کیم جونگ اون بار دیگر مطرح شده است؟ - BBC News فارسی', url: 'https://www.bbc.com/persian/articles/cvj6jxwkkg70o', description: 'پس از آن‌که شایعه اثبات‌نشده مرگ این دیکتاتور منتشر شد', host: 'bbc.com', date: '2026-10-21' },
    { title: 'رضا امیرخانی درگذشت', url: 'https://some-blog.example/a', description: '', host: 'some-blog.example', date: '2026-11-23' },
  ];
  const names = nameVariants('رضا امیرخانی');
  const good = checkReason({ label: 'documented', source: 0, evidence: 'تحمل عوارض ناشی از سانحه درگذشت', sentence_fa: 'رضا امیرخانی پس از یک سال تحمل عوارض سانحه درگذشت' }, res, names, '2026-11-23');
  if (!good.ok) return fail(`good case rejected: ${good.why}`);
  if (good.reason.label !== 'مستند' || !good.reason.text.endsWith('.')) return fail('label/period');
  const cases: [string, Parameters<typeof checkReason>][] = [
    ['evidence not verbatim', [{ label: 'documented', source: 0, evidence: 'او در بیمارستان درگذشت', sentence_fa: 'درگذشت.' }, res, names, '2026-11-23']],
    ['source out of range', [{ label: 'documented', source: 7, evidence: 'تحمل عوارض ناشی از سانحه', sentence_fa: 'درگذشت.' }, res, names, '2026-11-23']],
    ['invented number', [{ label: 'documented', source: 0, evidence: 'تحمل عوارض ناشی از سانحه', sentence_fa: 'او در ۶۲ سالگی درگذشت.' }, res, names, '2026-11-23']],
    ['wrong subject', [{ label: 'documented', source: 0, evidence: 'تحمل عوارض ناشی از سانحه', sentence_fa: 'خبر درگذشت.' }, res, nameVariants('غلامرضا نیکخواه'), '2026-11-23']],
    ['death from a minor outlet', [{ label: 'documented', source: 2, evidence: 'رضا امیرخانی درگذشت', sentence_fa: 'رضا امیرخانی درگذشت.' }, res, names, '2026-11-23']],
    ['rumour stated as fact', [{ label: 'documented', source: 1, evidence: 'شایعات مرگ کیم جونگ اون', sentence_fa: 'کیم جونگ اون درگذشت.' }, res, nameVariants('کیم جونگ اون'), '2026-10-21']],
    ['wikitext in sentence', [{ label: 'documented', source: 0, evidence: 'تحمل عوارض ناشی از سانحه', sentence_fa: 'رضا [[امیرخانی]] درگذشت.' }, res, names, '2026-11-23']],
    ['unknown label', [{ label: 'unknown', source: -1, evidence: '', sentence_fa: '' }, res, names, '2026-11-23']],
  ];
  for (const [why, args] of cases) if (checkReason(...args).ok) return fail(`gate let through: ${why}`);
  const rumourOk = checkReason({ label: 'documented', source: 1, evidence: 'شایعات مرگ کیم جونگ اون', sentence_fa: 'شایعهٔ تأییدنشدهٔ مرگ کیم جونگ اون دوباره مطرح شد.' }, res, nameVariants('کیم جونگ اون'), '2026-10-21');
  if (!rumourOk.ok) return fail(`rumour worded as rumour rejected: ${rumourOk.why}`);
  const dec = checkReason({ label: 'documented', source: 0, evidence: 'تحمل عوارض ناشی از سانحه', sentence_fa: 'رضا امیرخانی پس از 1.5 سال درگذشت' },
    [{ ...res[0], description: 'او پس از 1.5 سال درگذشت' }], names, '2026-11-23');
  if (!dec.ok || !dec.reason.text.includes('۱٫۵')) return fail(`Persian decimal separator: ${dec.ok ? dec.reason.text : dec.why}`);
  if (!nameVariants('سید علی خامنه‌ای').includes('علی خامنه‌ای')) return fail('honorific variant');
  if (!nameVariants('قتل سوگند صیادی').includes('سوگند صیادی')) return fail('event-prefix variant');
  if (!nameVariants('یل (مجموعه نمایش خانگی)').includes('یل') && nameVariants('یل (مجموعه نمایش خانگی)').length) {
    // «یل» is too short to match safely, so it is dropped rather than matched everywhere.
  }

  // Render, the own-cell markers, and a refresh that respects a human edit.
  const rows: Row[] = [
    { rank: 1, title: 'رضا امیرخانی', views: 54571, prev: 600, baseline: 550, kind: 'research', reason: good.reason },
    { rank: 2, title: 'ایران', views: 3500, prev: 3600, baseline: 3400, kind: 'steady', reason: { label: 'محتمل', text: 'پایدار.' } },
    { rank: 3, title: 'تراستی', views: 7954, prev: 0, baseline: 0, kind: 'research', reason: UNKNOWN_REASON },
    { rank: 4, title: 'زن در بالا', views: 13000, prev: 12000, baseline: 11000, kind: 'group' },
  ];
  const text = renderDay('2026-11-23', rows);
  const problems = checkWikitext(dayTitle('2026-11-23'), text).filter(p => !p.includes('signature leak'));
  if (problems.length) return fail(`gate: ${problems.join('; ')}`);
  if (!text.includes('mw-collapsible') || !text.includes('[[زن در بالا]]')) return fail('group table');
  if (text.includes('| [[زن در بالا]]\n')) return fail('grouped title in the main table');
  if (!text.includes('{{پانویس}}') || !text.includes('mehrnews.com') || !text.includes('، خبرگزاری مهر،')) return fail('refs');
  if (/[0-9]/.test(text.replace(/[a-z-]+="[^"]*"|https?:\/\/\S+|<ref name="[^"]+"|<!--[^>]*-->|\{\{[^}]*\}\}/g, ''))) {
    return fail('Latin digits in the visible text');
  }
  const cells = readCells(text);
  if (cells.size !== 3 || ![...cells.values()].every(c => c.mine)) return fail(`cells ${cells.size}`);

  const edited = text.replace("'''نامشخص:''' خبر یا رویداد مشخصی برای این روز یافت نشد.", "'''نامشخص:''' یک ویرایشگر این را نوشت.");
  if (readCells(edited).get('تراستی')!.mine) return fail('human edit not detected');
  const fresh = new Map([['تراستی', { label: 'مستند' as const, text: 'تازه.' }]]);
  if (mergeRefresh(edited, fresh).changed !== 0) return fail('refresh overwrote a human edit');
  const m = mergeRefresh(text, fresh);
  if (m.changed !== 1 || !m.text.includes("'''مستند:''' تازه.")) return fail('refresh did not apply');
  if (mergeRefresh(text, new Map([['رضا امیرخانی', { label: 'محتمل' as const, text: 'ضعیف‌تر.' }]])).changed) {
    return fail('refresh downgraded a label');
  }

  // ---- bidi: a sign next to Persian digits must stay on the left ----
  // These cells render «۱۶۵×» without the isolate, because ×, + and − are bidi-NEUTRAL and
  // take the paragraph's RTL direction. Verified against measured glyph positions in a
  // browser (۲۹ نوامبر ۲۰۲۶), not by reading the source, which looks correct either way.
  const day = renderDay('2026-11-23', [
    { rank: 1, title: 'الف', views: 5000, prev: 3800, baseline: 30, kind: 'research' as const },
    { rank: 2, title: 'ب', views: 900, prev: 2000, baseline: 2500, kind: 'research' as const },
  ] as any);
  if (!/<span dir="ltr">×[۰-۹٬٫]+<\/span>/.test(day)) return fail('ratio cell not bidi-isolated');
  if (!/<span dir="ltr">[+−][۰-۹٬٫]+<\/span>/.test(day)) return fail('change cell not bidi-isolated');
  if (!/<span dir="ltr">[+−][۰-۹٬٫]+٪<\/span>/.test(day)) return fail('percent not bidi-isolated');
  // A bare sign next to digits must not survive anywhere in a rendered day.
  for (const m of day.matchAll(/\| ([+−×][۰-۹])/g)) return fail(`unisolated sign: ${m[1]}`);

  // ---- the one-off reformat of pages already published ----
  const old = '|-\n| data-sort-value="1" | ۱\n| [[ت]]\n| data-sort-value="4961" | ۴٬۹۶۱\n'
    + '| data-sort-value="30" | ۳۰\n| data-sort-value="4931" | +۴٬۹۳۱ (+۱۶٬۴۳۶٫۷٪)\n'
    + '| data-sort-value="165.37" | ×۱۶۵\n';
  const r1 = reformatNumberCells(old);
  if (r1.changed !== 2) return fail(`reformat found ${r1.changed} cells, expected 2`);
  if (!r1.text.includes('| <span dir="ltr">×۱۶۵</span>')) return fail('reformat missed the ratio');
  if (!r1.text.includes('<span dir="ltr">+۴٬۹۳۱</span> (<span dir="ltr">+۱۶٬۴۳۶٫۷٪</span>)')) {
    return fail('reformat missed the change cell');
  }
  // Idempotent: a second pass must be a no-op, or a scheduled re-run keeps re-editing.
  if (reformatNumberCells(r1.text).changed !== 0) return fail('reformat is not idempotent');
  // It must not touch the plain count columns, «تازه», or anything outside those two cells.
  if (!r1.text.includes('| data-sort-value="4961" | ۴٬۹۶۱')) return fail('reformat touched a count cell');
  const neutral = '| data-sort-value="0" | تازه\n| [[خ]] — ×۵ در متن\n';
  if (reformatNumberCells(neutral).changed !== 0) return fail('reformat touched prose or «تازه»');

  // Index keeps a human's intro above the marker.
  const tail = renderIndexTail(['2026-10-24', '2026-11-23'], []);
  // The «واکاوی‌های دستی» SECTION is gone: the bot now covers those days itself, and the
  // same date listed twice in two formats tells a reader nothing about which to trust.
  if (tail.includes('== واکاوی‌های دستی ==')) return fail('handmade section still rendered');
  const withHand = renderIndexTail(['2026-11-23'],
    ['ویکی‌پدیا:تحلیل بازدید روزانه مقالات ویکی‌پدیا فارسی/۰۱ اکتبر ۲۰۲۶',
     'ویکی‌پدیا:تحلیل بازدید روزانه مقالات ویکی‌پدیا فارسی/۳۰ اکتبر ۲۰۲۶']);
  if (withHand.includes('== واکاوی‌های دستی ==')) return fail('handmade section still rendered');
  // Credit survives as ONE see-also link, to the newest page — and to a page that exists.
  if ((withHand.match(/تحلیل بازدید روزانه/g) ?? []).length !== 1) return fail('expected exactly one handmade link');
  if (!withHand.includes('/۳۰ اکتبر ۲۰۲۶|')) return fail('handmade link should point at the newest page');
  // The gate rejects an em dash, and the first live run of this line hit exactly that.
  // The index gate below would catch it too, but only for the `idx` built above, which
  // passes no handmade pages — so assert it on the variant that actually has the line.
  {
    const p = checkWikitext('ویکی‌پدیا:آزمایش/index-handmade', renderIndex(null, withHand))
      .filter(q => !q.includes('signature leak'));
    if (p.length) return fail(`index-with-handmade gate: ${p.join('; ')}`);
  }
  const idx = renderIndex('مقدمهٔ دستی.\n\n<!-- ربات: از این خط به پایین را ربات بازنویسی می‌کند -->\nکهنه', tail);
  if (!idx.startsWith('مقدمهٔ دستی.') || idx.includes('کهنه')) return fail('index merge');
  // The header is a template: its {{{parameters}}} are meant, so the brace-arity audit is off.
  for (const [t, x, skip] of [['index', idx, []], ['header', renderHeader(), ['braces']]] as const) {
    const p = checkWikitext(`ویکی‌پدیا:آزمایش/${t}`, x, [...skip]).filter(q => !q.includes('signature leak'));
    if (p.length) return fail(`${t} gate: ${p.join('; ')}`);
  }
  return 'SELFTEST OK: واکاوی بازدید روزانه';
}
