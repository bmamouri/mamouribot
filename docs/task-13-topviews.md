# Task ۱۳: «واکاوی بازدید روزانه» (`--report topviews`)

A daily report of fa.wikipedia's 100 most-viewed articles, with the likely reason for each
spike and a news source. It writes report pages only, under
`ویکی‌پدیا:گزارش دیتابیس/واکاوی بازدید روزانه`, as MamouriBot, unflagged. Like the rest of
task ۱۳, it needs no permission request.

It was suggested by Sunfyre's hand-made pages
(`ویکی‌پدیا:تحلیل بازدید روزانه مقالات ویکی‌پدیا فارسی/…`), which the index links to and
the bot never edits. The plan and the decisions behind it are in the parent repository,
`proposals/daily-topviews-analysis-bot.md`.

## Pages

| page | written by |
|---|---|
| `…/واکاوی بازدید روزانه` | index: a human-editable intro above `INDEX_MARKER`, then the latest day transcluded, then the days by month |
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
```

Toolforge: `tv-dry`, `tv-daily` (`30 9 * * *`), and a one-off `tv-backfill`, all in
`toolforge/task-13-move-report/jobs.yaml`. Before the first run:
`toolforge envvars create BRAVE_API_KEY`.
