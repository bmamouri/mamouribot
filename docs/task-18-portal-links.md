# وظیفهٔ ۱۸: افزودن پیوند درگاه به مقاله‌های وابسته

This task adds `{{درگاه|X}}` (or extends an existing `{{نوار درگاه|…}}`/`{{درگاه|…}}` call)
to an article that is clearly within a درگاه's subject but does not yet link it. It is a
**continuous** task: new articles join a portal's subject category every day, so the bot
round-robins through the portal list forever rather than trying to finish in one sweep.

## Status

- **Approved**, ۱۴ نوامبر ۲۰۲۶. Request page:
  `ویکی‌پدیا:سیاست ربات‌رانی/درخواست مجوز/MamouriBot/وظیفه ۱۸`, after the ۱۰۰-edit
  `--as-me` trial recorded there (۱۰۰/۱۰۰ edits saved, 0 failures, 0 manual-review, 0
  reverted; portals «اخترشناسی» and «ادبیات»).
- Runs as MamouriBot, job `pl-full`, hourly (`15 * * * *`), `--limit 150 --delay 5`. Toolforge's
  cron skips a start while the previous run is still going, so in practice the runs are
  back to back.
- Draft request: `drafts/mamouribot/brfa-وظیفه-۱۸.txt` (companion repository) — the wiki
  page is canonical now.

## The standing rules this task is built around

1. **Avoid false positives completely, even at the cost of missing related articles.**
   Every scoping and screening choice below trades recall for precision on purpose.
2. **Ongoing, not a one-off.** New articles are added to portal subject categories all
   the time; the rotation design exists so the bot keeps noticing them without ever
   re-walking everything at once.
3. **Two portals are excluded outright**, by the operator's instruction, not by
   measurement: `درگاه:وقایع اتفاقیه` and `درگاه:سکس‌شناسی`. Listed in
   `src/tasks/task-18/data/excluded-portals.json`.
4. **A portal link a human already reverted on a given article must never be
   re-proposed there**, for that portal, ever again — see «The revert guard» below.

## Which portals are in the bot's rotation

`portal-scope.ts::discoverPortals()` walks every `درگاه:` main page (ns 100, not a
redirect, not a subpage) and keeps only the ones with an **exact-name subject category**
— `درگاه:X` is in scope only if `رده:X` exists. Measured live on a 2026-11 survey: fa has
about 200 portal main pages; the great majority name a category after themselves (`ایران`
→ `رده:ایران`, `فوتبال` → `رده:فوتبال`, `شاهنامه` → `رده:شاهنامه`, …), because that is
already fa's own naming convention for subject categories. A portal without a matching
category contributes zero candidates this run — not an error, just nothing to do yet.

**Why not a cleverer per-portal rule.** The decade-portal pipeline
(`scripts/portals/decade-scope.ts`) built hand-tuned WORKS/CONSUMER filters for decade
vocabulary («فیلم‌های دهه ۲۰۰۰», «اسباب‌بازی‌های دهه ۲۰۰۰», …). That does not generalise to
~150 arbitrary subjects without a human reviewing each portal's noise, which is exactly
the false-positive risk rule 1 rules out. The exact-name-category rule needs **no
per-portal tuning at all** — fa's own curation already did the work — so it is the one
rule that is safe to run unattended across the whole rotation.

The rotation list is **re-derived every run**, not cached: a new portal, or a subject
category created after the fact, enters the rotation on its own.

## Which articles are candidates, for one portal

`portal-scope.ts::portalCandidates()`:

- every ns-0 member of `رده:‹portal›` (depth 0), plus
- every ns-0 member of that category's **immediate** subcategories that pass **both**
  category filters (depth 1). No deeper descent.

A depth-1 candidate then faces a third filter that judges the **article** rather than the
category — see filter 3 below. Depth-0 candidates skip it.

**Filter 1 — `isContainerCategory`.** The same KIND of exclusion `decade-scope.ts`
already uses for people-by-birth/death-year and pure geographic/temporal containers
(`بر پایه کشور`, `بر پایه دهه`, …), extended with `اهالی`/`افراد اهل` (residence) and
`مقاله‌های خرد`/`مقاله‌های درجه خرد` (the stub/quality-assessment subcategory every
portal's category has). Names **kinds** of category, never a topic.

**Filter 2 — `nameMentionsPortal`.** The subcategory's own title must contain the
portal's name as a substring.

**Both are needed — found by actually running the pre-approval trial, not assumed up
front.** The first version of this scope used filter 1 alone and, on its very first live
candidate pull (`درگاه:آرتساخ`), proposed the portal link on `امامقلی‌خان قاجار` — a
Qajar-era prince whose only connection is former *residence* in `رده:اهالی جمهوری
آرتساخ`, a subcategory filter 1 had not yet listed. Separately, `درگاه:تاریخ`'s own
subcategories include `رده:کاتولیک` and `رده:مسیحیت`, which carry **no name fragment at
all** connecting them to «تاریخ» — that is category-tree noise no exclude list can be
complete against, because it isn't a describable *kind*, it's a mis-threaded tree.
Filter 2 catches exactly that case, for free, with no list to maintain.

**Filter 3 — `spansTooManyPeers`, on the ARTICLE (۲۰ دسامبر ۲۰۲۶).** Filters 1 and 2 both
judge the *category*. Neither can see the case where the subcategory is a fine place to
look and the article genuinely belongs to it, but the article's subject is **global** and
the portal is merely one of many places it has a presence. `پشم‌چینی گوسفند` carries
`رده:فرهنگ در انگلستان` and `رده:فرهنگ در بریتانیا` — translated straight from en's
`Category:Culture of England` / `Culture of the United Kingdom`, which en applies to any
practice with a tradition there — and collected both portal links, on an article whose
only specific content is about Western Australia. en tags eight such countries; fa has
portals for three of them.

The filter takes the subcategory that put the article in scope, strips the portal's name
out of it to get the **axis** (`رده:فرهنگ در بریتانیا` − `بریتانیا` → `فرهنگ در`), and
counts how many peers the article claims along that same axis. **Three or more means the
axis is not what the article is about.** Depth-0 members are never screened: the stem comes
out empty, and fa's own naming convention is the one curation this task trusts absolutely.

**It only counts on a *locative* axis, and that restriction is the whole filter.** Persian
marks the distinction for free: `فرهنگ **در** بریتانیا` ("culture *in* Britain") says the
subject merely has a presence there — the weak claim that must not earn a portal link —
while `تاریخ بریتانیا` ("history *of* Britain"), `اقتصاد بریتانیا`, `شهرهای انگلستان`,
`کتابخانه‌های بریتانیا` are genitive and assert full aboutness. `isLocativeAxis()` tests for
a trailing `در`; a genitive axis gets no opinion from this filter at all.

The first version skipped that test and counted peers on every axis. Audited live, it
refused 13/165 `انگلستان` and 30/312 `بریتانیا` candidates — including `لندن`,
`اقتصاد بریتانیا`, `کتابخانه بریتانیا`, `کمپانی هند شرقی بریتانیا` and `بیانیه بالفور`, all
maximally British subjects. The cause: on a genitive axis the tails are not places at all
(`شهرهای رودگذر`, `کتابخانه‌های ملی`, `سازمان‌های بنیان‌گذاری‌شده در ۱۹۴۸`), so "peers" counted
descriptive buckets as rival countries. Every false positive sat on a genitive axis and both
true positives on `فرهنگ در`, which is what makes the grammatical test the right cut.
`peer-axis.test.ts` pins all six of those articles as regressions.

*Why not just add `فرهنگ در` to `CONTAINER_EXCLUDE`.* Measured live, `درگاه:بریتانیا`
draws 312 candidates from ~26 subcategories — `ارتش` (34), `امپراتوری` (33), `تاریخ` (31),
`فرهنگ در` (27), `سیاست` (22), `علم و فناوری` (19), … — so a topic-name patch fixes one
article, leaves 285 coming through the same door, and breaks the rule that the list names
*kinds* and never topics.

*Why the threshold is 3 and not 2.* Measured on all 28 articles in `رده:فرهنگ در بریتانیا`:
only `پشم‌چینی گوسفند` (9 countries) and `پرورش گوسفند` (4) cross it — both of which the bot
had **already** mislinked. `بانک هالیدی` (ایرلند + بریتانیا), `سه‌شنبه اعتراف` and
`موسیقی راک` (آمریکا + بریتانیا) sit at 2 and stay candidates, because shared heritage
between two countries is still a genuinely local subject. The other 23 are at 1.
`PEER_AXIS_LIMIT` is an environment override.

A filter-3 refusal is deliberately **not** written to the done-store. Unlike
`missing`/`redirect`/`dab` it is a judgement about the article's *current* categories, and
the store never expires — parking it forever would hide the article if those categories are
later fixed. Re-screening costs nothing beyond the one request `cheapScreen()` already makes.

**Filter 4 — region portals (۲۰ دسامبر ۲۰۲۶).** A portal whose own category lists
`REGION_ADMIN_UNITS` (3) or more administrative units is a **cross-border geographic
region**, not a subject: `رده:کردستان` lists provinces from Turkey, Iraq, Syria and Iran,
because Kurdistan spans all four. Membership there is a fact about *borders*. For such a
portal, an article that is **itself an administrative unit** (`استان …`, `شهرستان …`) needs a
second, subject-level category before the portal may be linked.

Narrow on purpose, and the narrowing was measured. The first version asked every candidate
for a second signal and refused **103 of 280**, including `سلیمانیه`, `اربیل`, `کوبانی`,
`عفرین` and `دیاربکر` — cities lying wholly inside Kurdistan, which are Kurdistan topics.
Restricting it to administrative units refuses **29 of 280**, all of the shape
`استان دیاربکر` / `استان کرمانشاه` / `شهرستان عقره`: units of a country whose territory
merely reaches into the region. Threshold 3 rather than 2 because a portal that lists one
admin unit is usually listing *itself* (`نیشابور` → `شهرستان نیشابور`).

## The revert guard

Before a candidate is added to the worklist, `revert-guard.ts::portalWasRevertedHere()`
reads the article's recent revision history (default window: 100 revisions) and looks for
**three** shapes, confirming each against the actual content diff:

- **A — somebody removed the portal.** A revert action (`mw-manual-revert` / `mw-undo` /
  `mw-rollback`, or an untagged summary shaped like one: واگردانی، برگردان، rv, …) **or a
  plain-language removal** (`حذف درگاه بی ارتباط`, `درگاه نامرتبط حذف شد`, …), whose own diff
  lost the portal link.
- **B — somebody added it and was reverted for it.** A revision whose diff *added* this
  portal and which now carries `mw-reverted`.
- **C — we added it and it is gone.** A revision by `MamouriBot` or `Mamouri` that added
  this portal, where the portal is absent from the article today. Scoped to our own
  additions on purpose: "present once, absent now" has innocent causes in general, but "we
  put it there and it did not survive" has no innocent reading that justifies re-adding it
  automatically.

**Shape A's plain-language half is what the ۱۹ دسامبر ۲۰۲۶ complaint was about.** On
`مور (موسیقی)` the editor removed `{{درگاه|موسیقی کردی}}` by hand with the summary
«حذف درگاه بی ارتباط» and explained the reasoning. That is not a revert in MediaWiki's sense
— no tag, and no word matching the revert-summary regex — so the guard saw nothing and the
bot put the link back. A deliberate removal is a *stronger* signal than a revert, not a
weaker one: the editor did not undo a mistake, they judged the link wrong. Shapes B and C
close the complementary gaps where the removal is recorded on the *added* revision instead.

This is **not** "the portal was present once and is gone now" — that test has too many
innocent causes (an unrelated rewrite, a page blank-and-recreate). It is narrower: a
revision that is a revert action, and whose own diff removed the portal. That is a
stronger signal than the category-membership heuristic that put the article on the
worklist in the first place, so it overrides it.

A hit is recorded **permanently** in that portal's done-store
(`portal-done-store.ts`, `rejected-by-human:<revid>`) and the title is never reconsidered
for that portal again. This applies whether the edit that got reverted was the bot's own
or a human's — the operator's standing instruction is that the dispute, not the
disputant, is what matters.

The check runs **last**, after every free (missing/redirect/dab/already) screen has
already eliminated most candidates, because it costs a metadata-only history read per
survivor and a further two content reads only for the rare one that is actually
revert-shaped.

## The rotation

Surveying every portal's full candidate tree on every run would be slow. Instead:

- Portals are worked in a fixed alphabetical order from a persisted pointer
  (`rotation-state.ts`) that wraps around the list. A run keeps taking the next portal
  until its `--limit` of edits is full.
- Within a portal, `CANDIDATES_PER_PORTAL` (default 60) candidates are screened per visit,
  from a per-portal cursor that also wraps. A huge portal (e.g. «ایران») gets one slice
  and then yields to the next portal, so it cannot starve the rest; its tail is reached
  on later laps.
- The pointer moves past a portal only once its slice has been screened to the end. A
  portal cut short by the limit stays first in line, with its cursor saved at the exact
  candidate it stopped on, and the next run carries on from there.

**Why it changed (۷ دسامبر ۲۰۲۶).** The first version advanced the pointer by a fixed
`PORTALS_PER_RUN=6` before any work, but a run's 60 edits usually ran out inside the
first one or two of those six. The rest were skipped, and because the list length (180)
is a multiple of 6, the same portals were skipped on every lap: after three weeks 105 of
the 180 portals had never been screened at all, which is why so many portals in
`ویکی‌پدیا:گزارش دیتابیس/پربازدیدترین درگاه‌ها` still showed zero or single-digit
backlinks from articles.

`CANDIDATES_PER_PORTAL` is an environment override, not a constant.

## Idempotency — why this task ignores core.ts's checkpoint

`ignoreCheckpoint: true`. core.ts's `done`/`deferred`/`clean` checkpoint parks a **title**
permanently once seen — correct for a task with one fixed worklist, wrong here: the same
article can be a genuine candidate for portal A this round and a *different* portal B on a
later round, and parking it after round one would hide it from every later portal. Instead
each portal keeps its own done-store (`out: .state/task-18/portal-done/<portal>.json`,
same shape as `scripts/portals/add-decade-portal-bar.ts`'s `bar-<decade>-done.json`),
keyed by title, recording `missing` / `redirect` / `dab` / `not-article` / `already` /
`rejected-by-human:<revid>`. A genuine "needs the link" candidate is **not** pre-recorded;
if the write succeeds, the next visit to that portal sees it via `hasPortal()` and the
done-store gains an `already` entry then (`report()`). If the write fails for any reason,
leaving it unwritten means it is simply reconsidered next time, which is correct — the
live page is the source of truth, not a write-outcome hook this task doesn't need.

## What it changes

`src/lib/portal-bar.ts` (vendored from `scripts/lib/portal-bar.ts`) does the insertion:

- extends an existing `{{درگاه|…}}`/`{{نوار درگاه|…}}` call rather than adding a second one;
- otherwise, under `== جستارهای وابسته ==` if that heading exists;
- otherwise, just above the first category;
- last resort, appended at the end of the page.

`portal-links.ts::addPortalLink()` refuses, rather than edits, when:

- the page is a `#تغییرمسیر`;
- the page is `{{ابهام‌زدایی}}`;
- the portal (or one of its redirects) is already linked — re-checked at write time
  against the text core.ts just fetched, because the scope pass can be minutes stale;
- the result would introduce a `~~~~` signature hazard.

Edit summary: `افزودن پیوند درگاه ‹portal›` (no claim about WHERE it landed, since that
depends on which of the four placements applied).

## Safety checks

- `transform()` is pure and synchronous; all network work is in `getTargets()`.
- `verify()` confirms the saved text actually carries the portal link (under its
  canonical name or a redirect) before the edit is allowed to count as done.
- The built-in render-error guard (before AND after saving) runs as for every task.
- `assert=user` + `assertuser=MamouriBot` on every write; `baserevid`/`basetimestamp` so a
  concurrent edit gives a conflict, never an overwrite.
- `maxlag=5`, `Retry-After` honoured, `کاربر:MamouriBot/ادامه` read before every edit.
- Pre-approval trial runs `--as-me` (unflagged, visible in recent changes, 30–120s pacing
  per AGENTS.md) — see «Running it».

## Running it

```sh
npx tsx --test src/tasks/task-18/portal-links.test.ts   # pure wikitext decision, offline
npx tsx --test src/tasks/task-18/revert-guard.test.ts   # revert-action classifier, offline
npx tsx --test src/tasks/task-18/rotation-state.test.ts # round-robin math, offline
npx tsx --test src/tasks/task-18/peer-axis.test.ts      # filter 3, offline (real category sets)

npx tsx src/run.ts portal-links --limit 10             # dry run, no login, no writes
npx tsx src/run.ts portal-links --live --limit 25 --delay 15   # live, as MamouriBot
```

Deployment is `toolforge/task-18-portal-links/` (jobs `pl-check`, `pl-dry`, `pl-first`,
`pl-full`; `pl-trial` is the historical `--as-me` pre-approval run and should not be
re-run).

```bash
ssh mamouri@login.toolforge.org 'become mamouribot toolforge jobs logs pl-full'
```

Don't run `toolforge jobs load` on this task's `jobs.yaml`. A load syncs the whole job
list and deletes every other task's scheduled jobs. Use `toolforge jobs run` and `delete`
per job.

To stop it, change `کاربر:MamouriBot/ادامه` to anything other than `بله`, or run
`toolforge jobs delete pl-full`. Resume state (rotation pointer, per-portal cursors and
done-stores) is `~/state/task-18/`, so a restart carries on the rotation where it stopped.

## Open

- No accumulating report page yet (`report()` only logs locally, plus each portal's own
  done-store). Add a wiki-facing audit trail if a reviewer asks for one beyond the
  per-portal done-stores.
- The write gap floor is 5s (`--delay 5`, as `cite-params-hourly`). The pacer multiplies it
  by the number of live MamouriBot runs (`PACING.md`). At the old 15s floor that meant
  70-100s between edits while the long daily jobs ran, which is what made the task slow.

## Code

| file | what |
|---|---|
| `src/tasks/task-18/portal-links-task.ts` | the task (`portal-links`): rotation, screening pipeline, `getTargets`/`transform`/`verify`/`report` |
| `src/tasks/task-18/portal-scope.ts` | `discoverPortals()`, `portalCandidates()` — the scoping rule, and `spansTooManyPeers()` (filter 3) |
| `src/tasks/task-18/revert-guard.ts` | `portalWasRevertedHere()` — the permanent-exclusion check |
| `src/tasks/task-18/rotation-state.ts` | the round-robin pointer and per-portal cursor, persisted |
| `src/tasks/task-18/portal-done-store.ts` | per-portal done/rejected record |
| `src/tasks/task-18/portal-links.ts` | the pure add/refuse decision, and the edit summary |
| `src/tasks/task-18/data/excluded-portals.json` | the two portals excluded by operator instruction (matched through `isExcludedPortal()`, which also catches Arabic-letter and underscore spellings) |
| `src/lib/portal-bar.ts` | vendored from `scripts/lib/portal-bar.ts` — the actual insertion logic |
| `toolforge/task-18-portal-links/` | `run.sh`, `jobs.yaml` |
