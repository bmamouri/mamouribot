# Task ۱۳: «واکاوی بازدید روزانه» (`--report topviews`)

A daily report of fa.wikipedia's 100 most-viewed articles, with the likely reason for each
spike and a news source. It writes report pages only, under
`ویکی‌پدیا:گزارش دیتابیس/واکاوی بازدید روزانه`, as MamouriBot, unflagged. Like the rest of
task ۱۳, it needs no permission request.

It was suggested by Sunfyre's hand-made pages
(`ویکی‌پدیا:تحلیل بازدید روزانه مقالات ویکی‌پدیا فارسی/…`), which the bot never edits. The
plan and the decisions behind it are in the parent repository,
`proposals/daily-topviews-analysis-bot.md`.

The index used to carry a «واکاوی‌های دستی» section listing those pages by date. Now that
the bot covers the same October days itself, that put each date in the index twice, in two
formats, with nothing saying which was authoritative — so it is one see-also link instead.
It points at the **newest** hand-made page, because the obvious parent title
`ویکی‌پدیا:تحلیل بازدید روزانه مقالات ویکی‌پدیا فارسی` has never been created and linking
it would be a red link.

## Pages

| page | written by |
|---|---|
| `…/واکاوی بازدید روزانه` | index: a human-editable intro above `INDEX_MARKER`, then the latest day transcluded, then the days by month, then see-also |
| `…/واکاوی بازدید روزانه/سرصفحه` | shared header template: prev/next, Jalali date, method notes, the AI note |
| `…/واکاوی بازدید روزانه/<۲۴ اکتبر ۲۰۲۶>` | one per UTC day |

## Pipeline (`topviews-report-run.ts`)

1. AQS `top/fa.wikipedia/all-access/D`. Keep ns 0 only, resolve redirects, drop the main
   page. The first 100 remaining form the list.
2. For each title, user views for D−30 … D. Real D−1, and the median of the 30 days before.
3. `classify()`:
   - **group** if any non-hidden category is in `GROUP_CATEGORIES` (exact names), or its
     name contains «پورنو» or «شهوانی». These rows go in one collapsed table.
   - **steady** if the median is ≥ 1,000 and D is within 0.67–1.5× of it. These get the
     fixed «پایدار» sentence.
   - **research** otherwise. At most `MAX_RESEARCHED` (60) of these a day.
4. Research: Brave `news/search` on the core name (disambiguator and event prefix such as
   «قتل» dropped), with freshness D−2 … D+1. Results dated after D+1 are dropped, so a
   backfilled day is not explained by later news.
5. LiftWing `llm-qwen38-27b`, `temperature 0`, JSON schema, thinking off. It returns
   `{label, source, evidence, sentence_fa}`.
6. `checkReason()` must accept the output, otherwise the row is «نامشخص»:
   - `source` is one of the fetched results, so the model never supplies a URL;
   - `evidence` appears verbatim (after normalisation) in that result's title or
     description;
   - the article's name, or a Wikidata label or alias, appears in that result;
   - every number in the sentence appears in the result, or is a date part of D−3 … D+1
     (Gregorian or Jalali);
   - no wikitext, URLs or `~~~` in the sentence;
   - **rule D9:** a sentence about a death, killing, arrest, sentence or the like needs a
     `MAJOR_OUTLETS` host. If the source calls it a rumour, the sentence must too.
7. `renderDay()`, `checkWikitext()`, then save with `createonly`, and check the result with
   `action=parse`.

## Numbers in RTL cells

The «تغییر» and «نسبت به معمول» cells wrap their value in `<span dir="ltr">`. Without it
«×۱۶۵» renders as «۱۶۵×» and «+۱٬۲۰۰» puts its sign on the right: `×`, `+` and `−` are
bidi-**neutral**, Persian digits are AN, and in an RTL paragraph a neutral at the edge of a
number takes the paragraph's direction and is painted on the far side. The source order is
already correct, so this is invisible in the wikitext and `action=parse` reports nothing —
check it by measuring rendered glyph positions in a browser, as
`lessons/rtl-and-layout/` and the units lesson both require.

`<bdi>` is **not** enough here. It isolates the run from its neighbours but leaves the
neutral resolving to the paragraph's RTL. `dir="ltr"` starts a new embedding level, which
is what puts the sign first.

Pages published before ۲۹ نوامبر ۲۰۲۶ were written without it, and `doDay()` will not touch
a day older than `REFRESH_DAYS`, so they are fixed by a one-off pass:

```sh
npx tsx src/tasks/task-13/reports-cli.ts --report topviews --reformat          # dry
npx tsx src/tasks/task-13/reports-cli.ts --report topviews --reformat --live
```

It rewrites presentation only — no search, no model, no cost — matches a cell only when it
still has the shape the bot wrote, and is idempotent, so a second run is a no-op and a page
edited by hand is left alone.

## Human edits

Every reason cell ends with `<!--ربات:<title>:<hash>-->`, where the hash is computed over
the cell's text. A day is refreshed for `REFRESH_DAYS` (3) after its date, and only its
own cells that are still «نامشخص» are retried. A cell is replaced only if its text still
matches its hash (no one has edited it) and the new label is stronger. After 3 days the
page is never touched again. `{{nobots}}` stops the bot completely.

## Cost and limits

- **Brave:** about 25–60 queries a day, plus about 1,700 once for the backfill. They are
  counted per calendar month in `$BOT_STATE_DIR/topviews/brave-usage.json` and capped by
  `BRAVE_MONTHLY_QUERY_CAP` (default 4,000). The plan is postpaid at $5 per 1,000 with $5 a
  month of free credit, and a **$20 monthly spend limit is set in the Brave dashboard**
  (Usage limits, ۲۸ نوامبر ۲۰۲۶), so the account stops at $25 of usage, 5,000 requests,
  for both keys together. Past that Brave answers 402 and the bot stops searching for the
  run. Expected use is about 2,000 a month (daily run plus refreshes), about $5 out of
  pocket; the backfill adds about 1,200 once. At the cap, rows become «نامشخص» and the page still
  publishes.
- **LiftWing:** free. From outside Wikimedia Cloud, the anonymous class rate-limits a
  burst of about 50 calls with `retry-after` of 60–140 s (measured ۲۸ نوامبر ۲۰۲۶), so
  calls are spaced `TOPVIEWS_LLM_GAP_MS` (2.5 s) apart and `Retry-After` is followed.
  Toolforge counts as a "known client" (200 req/s), so this matters only for local runs.
  Five failures in a row stop the model for the rest of the run.

## What a full-2026 backfill would cost (measured ۲۹ نوامبر ۲۰۲۶)

One Brave query per researched row, and the backfill logs give the real rate: **46.2
researched rows per day** (34 days, range 26–60). The bot holds 36 days (۲۴ اکتبر–۲۸
نوامبر), so ۱ ژانویه–۲۸ نوامبر leaves **296 days ≈ 13,700 queries ≈ $68** at $5/1,000.
LiftWing is free, so that is the whole bill. It cannot be done in one month: the
`BRAVE_MONTHLY_QUERY_CAP` is 4,000 and the dashboard spend limit is $20/month, which is
exactly 4,000 queries — so it is **four months** of capped runs, or the limits have to be
raised deliberately.

**Before spending that, know that most of it buys «نامشخص».** `src/tasks/task-13/brave-freshness.trial.ts`
probes the news index one query per month, with the broadest possible Persian query
(«ایران»), and asks how many results are actually dated inside that month:

| ۰۱ | ۰۲ | ۰۳ | ۰۴ | ۰۵ | ۰۶ | ۰۷ | ۰۸ | ۰۹ | ۱۰ | ۱۱ |
|---|---|---|---|---|---|---|---|---|---|---|
| 2 | 1 | 7 | 9 | **0** | 1 | 5 | 10 | 6 | 10 | 10 |

Brave's news index is recent-first: it is complete for the last ~3 months and thin to empty
before that. A January row has almost nothing to match against, so it researches to
«نامشخص» and the query is still charged. Backfilling **September onward** is worth it;
**January–June is paying full price for blank reasons**. Re-run the trial before deciding —
it costs 11 queries.

## Measured (dry runs, ۲۸ نوامبر ۲۰۲۶)

| day | researched | sourced | notes |
|---|---|---|---|
| ۲۳ نوامبر | 50 | 32 | Nikkhah and Amirkhani deaths sourced from Radio Farda and Donya-e-Eqtesad |
| ۲۶ نوامبر | 26 | 18 | 58 grouped rows, 0 parse errors, 0 red links, 18 refs |
| ۲۱ اکتبر (backtest) | 40 | 17 | see below |

Backtest against Sunfyre's ۲۱ اکتبر page: of their 16 «مستند» rows the bot also has 8 as
«مستند» and 1 as «محتمل». 5 are «نامشخص» (Fakhimzadeh, Como, Taxi, the TV-schedule films),
and 2 are not in the bot's top 100 because their D views fell below the cut once redirects
were merged. The bot also documented 8 rows that Sunfyre had as «محتمل» or «نامشخص». The
48 rows Sunfyre listed one by one as the «sex cluster» are the grouped row.

Common reasons a row stays «نامشخص»: TV-schedule broadcasts (there is no news item about a
film's broadcast), death rumours carried only by minor outlets (D9 rejects them), and short
or generic titles («یل») whose name the headline doesn't contain verbatim.

## Running

```sh
npx tsx src/tasks/task-13/reports-cli.ts --report topviews                    # dry: yesterday + refresh window
npx tsx src/tasks/task-13/reports-cli.ts --report topviews --date 2026-11-26  # one day
TOPVIEWS_DRY_OUT=/tmp/tv npx tsx …                                            # also write the wikitext to /tmp/tv/<date>.wiki
… --live --from 2026-10-24 --to 2026-11-27                                    # backfill
… --no-llm | --no-search
… --reformat [--live]                                                         # bidi pass over every existing day
```

The day a run covers is **yesterday UTC**. A report for ۲۹ نوامبر cannot exist until ۳۰
نوامبر, and `tv-daily` is at 09:30 UTC — so east of UTC the newest page always looks a day
behind the local date. That is the AQS data not existing yet, not a stalled job; check
`toolforge jobs show tv-daily` and the tail of `~/logs/tv-daily.out` before assuming
otherwise, and compare the log's mtime with `date -u`, since `.err` is never cleared.

Toolforge: `tv-dry`, `tv-daily` (`30 9 * * *`), and a one-off `tv-backfill`, all in
`toolforge/task-13-move-report/jobs.yaml`. Before the first run:
`toolforge envvars create BRAVE_API_KEY`.
