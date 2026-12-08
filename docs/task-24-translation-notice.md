# وظیفهٔ ۲۴ — یادداشت «صفحه ترجمه‌شده» روی صفحهٔ بحث

Adds `{{صفحه ترجمه‌شده}}` to the **talk page** of articles whose `{{یادکرد-ویکی}}` bullet
records that they were translated from another Wikipedia. It never edits an article.

**Status: not yet requested.** `وظیفه ۲۴` does not exist on the wiki. Until it is filed and
approved, every live run must use `--as-me`.

## Why

~505,000 fa articles — **45% of the encyclopedia** — carry a bullet under «منابع» reading
«مشارکت‌کنندگان ویکی‌پدیا. «X». در دانشنامهٔ ویکی‌پدیای انگلیسی…». That bullet is the only
record that the text was translated, and it is in the wrong place: it poses as a source,
while CC BY-SA attribution belongs on the talk page.

In a 175-article random sample of «رده:مقاله‌های دارای الگوی یادکرد-ویکی», **zero** had the
talk-page notice. The licence record for nearly half the encyclopedia rests on a bullet that
any cleanup pass would delete — and one was requested at
«بحث کاربر:Mamouri#الگوی مشارکت کنندگان ویکی», which is what surfaced this.

The edit is additive and invisible to readers: a talk page gains one banner.

## What it deliberately does not do

**It does not remove the یادکرد-ویکی bullet.** In the same sample, **54%** of these articles
have no other source at all, so removing it would leave ~270,000 articles unsourced and
needing `{{بدون منبع}}`. That is a change to a quarter of the encyclopedia's sourcing: it
needs a نظرخواهی, not a bot approval. The 2015 discussion
«[نظرخواهی برای حذف/الگو:یادکرد ویکی‌پدیا]» kept these templates on purpose.

If that نظرخواهی ever passes, the removal is mechanical and can reuse this task's parser
(`attribution.ts` already classifies the shapes and finds the source revision).

## Only the bullet shape is stamped

| shape | share of sample | treated as |
|---|---|---|
| `* {{یادکرد-ویکی}}` under «منابع» | 74% | a translation → stamped |
| `<ref>{{یادکرد-ویکی}}</ref>` inline | 22% | one cited fact → reported |
| bare template mid-prose | 4% | reported |

A `<ref>` mid-sentence may be citing a wiki for a single sentence, which does **not** make
the article a translation. `{{صفحه ترجمه‌شده}}` asserts the authorship history of the whole
page, and a false assertion there is worse than a missing one — so those go to the report for
a human instead.

Also skipped, and reported:

- `پیوند=` that is not a `wikipedia.org` URL. Two articles cite `aviation-safety.net` through
  this template: a real source in the wrong wrapper. Removing or re-attributing those would
  destroy sourcing.
- articles in a deletion discussion (`{{حذف زمان‌دار/پیغام|…}}` and friends — note the
  subpage form, which is what actually appears in articles).
- talk pages that already carry the notice under either name (`صفحه ترجمه‌شده` or
  `Translated page`). Those are not counted as skips; there is nothing to do.

## The source revision

`|نسخه=` comes from the `oldid` in the bullet's own permalink, so the banner points at the
exact revision that was translated. Where the bullet has no permalink (~7%), the banner is
written without `|نسخه=` rather than with an empty one — the template renders
«مقالهٔ نامشخص» in a `class="error"` span for an empty `نسخه`.

The source title comes from the permalink's `title=` parameter, not from `|عنوان=`, which is
sometimes the fa title or missing. `|عنوان=` is the fallback.

## Guards

`transform` gates on the **delta** (`gateDiff` from وظیفهٔ ۱۲), not the whole page: these talk
pages carry inherited defects this edit does not touch — an InternetArchiveBot notice signs
off with an em dash, which the whole-text gate rejects — and an absolute gate would refuse
most of the run while tempting someone to pass a skip flag.

`verify` refuses the save unless all of these hold:

- the article still exists and still carries the bullet (the category lags; a page cleaned up
  since `getTargets` must not be stamped);
- it still resolves to the same source title;
- the banner is the **only** thing added;
- every byte that was on the talk page before is still there after.

## Running

```
npx tsx src/run.ts translation-notice --limit 20            # dry run
npx tsx src/run.ts translation-notice --as-me --live --limit 25 --delay 30   # trial
TARGET_TITLES='آلن کول‌ویکی|ائروپرو' npx tsx src/run.ts translation-notice
```

Each candidate costs two reads (article + talk), so `getTargets` over-fetches ×3 to still
meet `--limit` after the shape and already-attributed filters.

Report page: `کاربر:MamouriBot/وظیفه ۲۴/گزارش`. Under `--as-me` the report is written to
`$BOT_STATE_DIR/translation-notice.report.wiki` instead of the bot's user space.

## Scale

At ~505,000 pages this is the largest task in the repo — more pages than every other task
combined. Consequences worth stating in the BRFA:

- it creates ~500,000 talk pages, most of which do not exist yet;
- at 15s between edits that is ~87 days of continuous running, so it wants a long-lived
  scheduled job with a generous `--limit`, not a single backlog run;
- the checkpoint file will hold ~500k entries. Watch its size on Toolforge.

Because the category keeps gaining members as new translations are made, this is a
**continuous** task, not a one-off backlog.
