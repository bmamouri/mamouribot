# How the bot decides when to edit

The bot waits between writes according to what the server reports, not a fixed number. The
code is `src/pacing.ts` (`Pacer`, `RunRegistry`), called from `writeGapMs` in `src/core.ts`.
Tests are in `src/pacing.test.ts`.

**Writes and reads are paced by different rules, for different reasons.** A write gap is an
etiquette commitment quoted in the permission requests, so it is slow on purpose and
nothing below speeds it up. A read is not: reads are the bulk of the traffic and are bounded
only by the server's published allowance. See [Reads](#reads) at the end.

## What the server tells a bot

No API endpoint says "now is a good time to edit". The signals are:

| mechanism | when you get it | what it gives |
|---|---|---|
| `maxlag=N` on a request | on rejection | `error.code='maxlag'` with `lag` and `host` |
| `Retry-After` header | on a maxlag rejection and on 429 | seconds to wait (5 on WMF wikis) |
| `X-Database-Lag` header | same | current lag |
| `meta=siteinfo&siprop=dbrepllag` | on request | current replica lag |

Successful responses carry neither header, so `dbrepllag` is the only way to see lag before
being rejected.

## How the gap is chosen

For the bot account the gap is:

1. The floor, `--delay` (default 10s). Each job's value is in its command; see
   `TOOLFORGE.md`.
2. Raised by measured lag. `dbrepllag` is read every 25 writes. At 1s of lag or less the
   floor applies; at `maxlag` (5s) or more the ceiling applies; in between the gap slides
   linearly. The ceiling is `max(6 × --delay, 60s)`.
3. Raised to the server's `Retry-After` if it asked for more. `Retry-After` is read from
   every response and can exceed the ceiling.
4. Multiplied by the number of live runs, so overlapping jobs share one rate.
5. Randomised by ±10%, but never below the floor.

With a 10s floor and a 60s ceiling:

| lag | gap |
|---|---|
| 0.45s | 10s |
| 2s | 22.5s |
| 3s | 35s |
| 4.5s | 53.8s |
| 20s | 60s |

Every gap longer than 1.5 × `--delay` is logged with its reason.

The gap is measured **from the write**, not from the end of the work that follows it. Each
edit is followed by two page renders that verify the saved revision; those run inside the
gap rather than before it, so a job promising 15s leaves 15s between edits instead of 15s
plus however long two renders took. The interval itself is unchanged — only the dead time
after it is gone — and `src/write-interval.test.ts` measures that, rather than trusting it:
it drives a run with the verification made deliberately slower than the gap and asserts no
interval ever comes out short.

This is the same `max()` pywikibot uses (`throttle.py::get_delay`: a local floor, the server's
`Retry-After`, times `process_multiplicity`), plus the lag reading, which makes the bot slow
down before the server starts refusing it.

## Sharing the rate between runs

Each run writes a heartbeat file to `$BOT_STATE_DIR/runs/`. A run counts as live if its
heartbeat is under two minutes old; stale files are deleted. The gap is multiplied by the
number of live runs. It is not a lock: a second run is slowed down, never blocked, so an
overlap can't turn into a job that silently does nothing.

## Under my own account (`--as-me`)

The gap is drawn uniformly from 30–120s after every write, as the companion repository's
rules require. Lag and `Retry-After` can make it longer, never shorter. `PACE_LO` and
`PACE_HI` (seconds) override the range for one run, and a `--delay` above 30 raises the
floor.

## Why the bot needs its own rule

MamouriBot has `noratelimit` and `apihighlimits` on fa, so the API puts no limit on it. Every
pause is the bot's own choice, which is why it follows the rule above instead of an
arbitrary number.

Choosing quiet hours is a scheduling question, not an API one. On Toolforge that is the cron
schedule in each `jobs.yaml`.

## Reads

A read is not an etiquette question the way a write is, and reads are most of what a run
does: target enumeration, the prefetch window, two render parses per candidate, the
post-save verification and one stop-page poll before every edit. They are limited only so
the bot stays inside the allowance the server publishes.

`READ_LIMITS` in `src/core.ts` sets two numbers, because one cannot express both halves:

| | start spacing | in flight | measured |
|---|---|---|---|
| authenticated | 120ms | 6 | ~485/min — 24% of the bot's 2,000/min |
| anonymous (a dry run) | 800ms | 2 | ~74/min — 37% of a *shared* 200/min |

The spacing stops a burst; the in-flight bound is what lets one read's round-trip overlap
the next one's gap. The old code had only the first, as a chained `sleep(1200)` with
concurrency unbounded — so the writer loop's "four concurrent prefetches" were in practice
four reads 1.2s apart, and the renders (which go over POST) were not limited at all.

The anonymous figure is far more cautious than the authenticated one even though it is the
same client, because that budget is **not ours alone**: several agents work this checkout at
once and every anonymous read on this machine comes out of the same 200/min, so taking most
of it throttles whoever else is reading — and the symptom lands in *their* run.

**Both figures are per run, and runs overlap**, so the limiter divides the rate between live
runs off the same heartbeat files `Pacer` uses — spacing multiplied, in-flight bound divided,
so N runs together make the demand one run does. This is not hypothetical: on 28 نوامبر ۲۰۲۶
three scheduled jobs were mid-run at once (`cu-daily`, `lf-ib-daily`, `tf-daily` — all long
ones) with `wikt-trial` continuous beside them. Four processes each claiming 485/min is
~97% of the allowance, from a bot that believes it is using a quarter. The schedules are
staggered to avoid this and it happened anyway, because a ten-hour job outlives its slot.
Verified live: with three other runs heartbeating, a run measured 114/min instead of 485.

The count is re-read every 15s rather than once at startup, for the same reason — a long run
sees other jobs come and go. A divided bound floors at 1: slow is the goal, deadlocked is not.

Both figures were measured, not reasoned about. `src/read-rate.trial.ts` reports the
achieved rate and counts `Retry-After`s, 429s and `maxlag` rejections, all of which must be
zero; it only reads, so it is safe to run at any time:

```sh
npx tsx src/read-rate.trial.ts            # anonymous
npx tsx src/read-rate.trial.ts --login    # authenticated
```

An earlier 400ms anonymous gap measured a clean 147/min and the trial **refused it** — no
errors, but 73% of a budget this process does not own. Re-run the trial if these change.

Overrides, for a one-off that needs to be quicker or quieter:

| env | default |
|---|---|
| `BOT_READ_GAP_MS` / `BOT_READ_CONCURRENCY` | 120 / 6 |
| `BOT_READ_GAP_MS_ANON` / `BOT_READ_CONCURRENCY_ANON` | 800 / 2 |
| `BOT_PREFETCH` | 8 |

A malformed value falls back to the **conservative** figure rather than being treated as
"unlimited": `Math.max(1, NaN)` is `NaN`, every comparison against it is false, and an
unguarded in-flight check would have let every read through at once from nothing but a typo.
`src/read-limiter.test.ts` asserts that, and caught it.

`BOT_PREFETCH` is how many pages are read and render-guarded ahead of the serial writer.
Deeper is faster only until the pipeline is fully hidden behind the write gap; past that it
just reads pages earlier, and an earlier read is likelier to be stale by the time its edit
goes out. That is not a correctness problem — every edit carries `baserevid`, so a stale
read loses the race with an edit conflict and is retried next run — but a conflict is wasted
work, so the window is only as deep as it needs to be.
