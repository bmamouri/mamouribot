import { test } from 'node:test';
import assert from 'node:assert/strict';
import { looksLikeRevertAction } from './revert-guard.js';

test('a tagged manual revert is recognised', () => {
  assert.ok(looksLikeRevertAction({ revid: 1, timestamp: '', tags: ['mw-manual-revert'] }));
});

test('a tagged undo is recognised', () => {
  assert.ok(looksLikeRevertAction({ revid: 1, timestamp: '', tags: ['mw-undo'] }));
});

test('a tagged rollback is recognised', () => {
  assert.ok(looksLikeRevertAction({ revid: 1, timestamp: '', tags: ['mw-rollback'] }));
});

test('an untagged edit with a واگردانی summary is recognised', () => {
  assert.ok(looksLikeRevertAction({ revid: 1, timestamp: '', comment: 'واگردانی ویرایش ۱۲۳۴۵۶' }));
});

test('an untagged edit with an rv summary is recognised', () => {
  assert.ok(looksLikeRevertAction({ revid: 1, timestamp: '', comment: 'rv vandalism' }));
});

test('mw-reverted ALONE (the tag on the reverted revision, not the reverting one) is not a trigger', () => {
  assert.equal(looksLikeRevertAction({ revid: 1, timestamp: '', tags: ['mw-reverted'] }), false);
});

test('an ordinary content edit is not mistaken for a revert', () => {
  assert.equal(
    looksLikeRevertAction({ revid: 1, timestamp: '', comment: 'افزودن بخش جدید', tags: [] }),
    false,
  );
});

/**
 * THE COMPLAINT CASE (بحث کاربر:MamouriBot, ۱۹ دسامبر ۲۰۲۶). On «مور (موسیقی)» the editor
 * کوروش سوم removed {{درگاه|موسیقی کردی}} by hand with the summary «حذف درگاه بی ارتباط».
 * No mw-undo, no mw-manual-revert, no word matching the revert-summary regex — so the
 * guard saw nothing and the bot re-added the link the editor had just removed and explained.
 */
test('COMPLAINT: a hand removal «حذف درگاه بی ارتباط» is recognised', () => {
  assert.ok(looksLikeRevertAction({
    revid: 44967516, timestamp: '2026-11-12T16:30:48Z', user: 'کوروش سوم',
    comment: 'حذف درگاه بی ارتباط (احتمالا باز هم مور با [[هوره (موسیقی)|هوره]] اشتباه گرفته شده.',
    tags: ['wikieditor'],
  }));
});

test('other plain-language portal removals are recognised', () => {
  for (const comment of [
    'حذف درگاه نامرتبط',
    'درگاه بی‌ربط حذف شد',
    'برداشتن درگاه اضافه',
    'حذف درگاه غیرمرتبط از مقاله',
    'پاک کردن درگاه اشتباه',
    'درگاه بی ارتباط برداشته شد',
  ]) {
    assert.ok(looksLikeRevertAction({ revid: 1, timestamp: '', comment }), comment);
  }
});

test('ADDING a portal is never mistaken for removing one', () => {
  // The bot's own summary contains «درگاه» and must not trigger the removal heuristic.
  assert.equal(looksLikeRevertAction({
    revid: 1, timestamp: '', comment: 'افزودن پیوند درگاه موسیقی کردی',
  }), false);
  assert.equal(looksLikeRevertAction({
    revid: 1, timestamp: '', comment: 'افزودن درگاه ادبیات به جستارهای وابسته',
  }), false);
});

test('an unrelated edit that merely mentions درگاه is not a removal', () => {
  assert.equal(looksLikeRevertAction({
    revid: 1, timestamp: '', comment: 'اصلاح پیوند درگاه ملی خدمات الکترونیکی ایران',
  }), false);
});

test('the word «برگردان» inside unrelated prose still matches (summary-shape test, not NLP)', () => {
  // Documented, not a bug: the summary heuristic is intentionally coarse, and the
  // content-diff confirmation in portalWasRevertedHere() is what prevents a false
  // trigger from actually blocking an unrelated article.
  assert.ok(looksLikeRevertAction({ revid: 1, timestamp: '', comment: 'برگردان به نسخهٔ قدیمی‌تر مقاله' }));
});
