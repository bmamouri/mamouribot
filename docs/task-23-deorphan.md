# وظیفهٔ ۲۳: de-orphaning articles (design, not filed)

Find articles that no other article links to, and add a link to them from another article
only when two separate pieces of evidence agree that the link is right. Anything less certain
goes on a review page for a person to decide. The bot never guesses.

**Status: code written, dry runs only.** Nothing filed, no live edit. The number ۲۳ is
confirmed (۹ دسامبر ۲۰۲۶); `وظیفه ۲۳` does not exist on the wiki yet. Every live run before
approval uses `--as-me`. The Toolforge jobs in `toolforge/task-23-deorphan/` are not loaded.

## Running

```sh
npx tsx src/tasks/task-23/wikitext.test.ts && npx tsx src/tasks/task-23/deorphan.test.ts

# dry run: reads only; the replica over ssh (ssh-add the Toolforge key first)
DEORPHAN_SEED=1209 DEORPHAN_QUOTA='en=8,red=8,tag=8' npx tsx src/run.ts deorphan

# the trial, under my account, one sample per kind
DEORPHAN_SEED=<n> DEORPHAN_QUOTA='en=20,red=20,navbox=25,tag=20,mention=15' \
  npx tsx src/run.ts deorphan --live --as-me
```

| variable | effect |
|---|---|
| `DEORPHAN_QUOTA` | edits per kind (`en`, `red`, `navbox`, `tag`, `mention`); a kind left out is skipped. Unset: `--limit` split four ways, approved answers first |
| `DEORPHAN_SEED` | the sampling seed, printed every run, so a trial sample can be reproduced |
| `DEORPHAN_PROPOSE` | new rows for the review page (default 50; 0 with a quota) |
| `DEORPHAN_PUBLISH_REVIEW=1` | under `--as-me`, publish the review page instead of writing it to a file |
| `DEORPHAN_CACHE_HOURS` | how long the replica's orphan list is reused (default 20) |
| `NAVBOX_MAX_RED`, `DEORPHAN_NAVBOX_PER_BOX` | navbox limits (10 red links; 100 members per box per run) |

Code: `normalise.ts` (R1's rule), `wikitext.ts` (every edit, pure), `data.ts` (replica
queries), `live.ts` (API reads), `review.ts` (the review queue), `deorphan.ts` (the task).

## What the dry runs changed (۹ دسامبر ۲۰۲۶)

Five dry runs, reads only. Every target in the diffs was checked against the article's first
line; all were the right subject. What they taught, each now in the code with a test:

- **Navbox red links.** The first navbox run would have put seven red links on each of 15
  footballers (one squad box). The pre-save check caught all 15, and the navbox filter now
  refuses a box with more than 10 red links or more than a third red. Measured on 203
  candidate boxes, the median is 73% red; these are mostly bulk-imported shells, which is
  probably why nobody uses them. So the navbox part is **far smaller than the 9,757-article
  upper bound**: in a 30-edit sample, two boxes qualified
  («بال‌ها، باله‌ها و اندام‌ها» and a 1989 German women's squad).
- **"Unused" was too strict.** 63 of the 69 "used" boxes are used in exactly one article,
  usually the orphan itself. A box is now a candidate when it is used in fewer than half the
  articles it lists.
- **Tag at the top of the page.** Removing `{{یتیم}}` from the first line left a blank first
  line («کیم کیمون»); the publish gate refused it. Fixed, with tests.
- **Review rows.** A name inside the source's own title is the source's subject
  («بوتزاریس» in «مارکوس بوتزاریس» is the man, not the metro station), and half of a
  hyphenated name is not a mention («وینترفلد» in «آپنبورگ-وینترفلد»). Both are now refused.
  Rows show only the sentence or table cell. Of the 40 rows proposed in the last dry run,
  by my reading about 30 are clearly right, which is why this part stays behind a reviewer.
- **R1 and renames.** Where the red link has a ZWNJ the orphan's title lacks
  («مردم‌شناسی …» → «مردم شناسی …»), the link is still fixed, and the possible rename goes
  on the report for a person.

## Scope, as decided ۹ دسامبر ۲۰۲۶

One request with four parts:

| part | writes | who decides each edit |
|---|---|---|
| 1. links from evidence already in the wiki (A, R1) | retarget an existing link | the bot |
| 2. unused navboxes (T) | add a navbox line to member articles | the bot, with the en check per article |
| 3. stale `{{یتیم}}` tags | remove the tag | the bot, after checking the incoming links |
| 4. unlinked mentions (M) | turn one existing mention into a link | **a person**, on the review page; the bot only applies a بله |

Part 4 goes in the same request, but only in its reviewed form. Reasons:

- It is where almost all the reachable orphans are (~25,000 against ~1,800 for parts 1–2), so
  leaving it to a later request leaves the task with little effect.
- Linking a word in prose is a context judgement, and the samples show the bot gets it wrong
  (`ویروس` as the virus, not the TV series). A bot that only applies a reviewer's بله is
  assisted editing, which the bot policy allows even for context-sensitive changes. The
  reviewer is the person who answers, not the bot.
- If the reviewers on the request page don't want it, it can be struck from the request
  without touching parts 1–3, as Huji did with task ۲۲'s ISMN move. Filing it later would mean
  a second trial and a second wait for review.

The bot never links a mention without a بله, and an unanswered row is never treated as yes.

## What "orphan" means here

`ویکی‌پدیا:صفحه‌های بن‌بست و یتیم`: an article with no link from another article in the
main namespace. Links from these do **not** count: disambiguation pages, hatnotes
(سرنویس), redirects (but a link *to* a redirect does count), talk pages and other
namespaces. A link that a navbox puts on an article counts; AhmadWikiBot task ۲ (2019) removed
`{{یتیم}}` from pages that had a navbox on exactly that basis.

## Measured, ۹ دسامبر ۲۰۲۶

All from the replica (`fawiki_p`, `wikidatawiki_p`) and the API, read-only.

| | count |
|---|---|
| articles (ns0, non-redirect, non-disambiguation) that are orphans | **255,883** (≈23% of articles) |
| of those, tagged `{{یتیم}}` | 2,029 |
| tagged `{{یتیم}}` but **not** orphans (stale tag) | 560 of 2,589 |
| orphans with a Wikidata item | 239,295 |
| `Special:Lonelypages` | cached, alphabetical, capped at 5,000: useless as a source |

So the tag covers <1% of the real orphans. The task works from the replica query below, not
from the category.

A random 2,000 orphans, by `P31`: 38% humans, then villages and settlements (~15% together),
taxa 4%, hills and mountains 3%. 89% have an en.wikipedia article. Median 7 sitelinks.

### Which signals are safe

Each signal was measured on a random sample, and "corroborated" means the **en** counterpart
of the proposed source article links to the en counterpart of the orphan (via Wikidata
sitelinks, redirects followed). That is an independent second witness: someone on en, who
never saw the fa text, made the same link.

| signal | orphans | en-corroborated | verdict |
|---|---|---|---|
| **A.** a fa article already has `[[:en:X\|…]]`, and X's fa article exists on the same Wikidata item | 988 (3,303 link sites) | 44 / 49 | **automatic.** The editor already chose the target; the bot just points it at the fa copy. The 5 uncorroborated were all plausible on reading: links the fa editor chose deliberately, such as a war article linking «List of wars by death toll». |
| **R1.** a red link that differs from an orphan's title only by ZWNJ↔space, Arabic ي/ك/ة/ۀ/أ, or digit script | 325 (~6,500 sites) | 23 / 26 (19 more had no en pair to check) | **automatic.** The one "not" I read was right (`مرشديه`→`مرشدیه` on a list of Syrian cities, Arabic yeh); the other two still need reading in the dry run. |
| **R2.** a red link that matches only after *removing* a space | 531 | 16 / 31 | **never.** `شی را`→«شیرا» is She-Ra on the Kilimanjaro page; `نیو برگ`→«نیوبرگ» is a Dutch village on George Fox University. Report only. |
| **T.** a navbox links the orphan but is transcluded in **zero** articles | 530 (205 navboxes, 136 with no uses at all) | 36 / 41 | **automatic, only with the en check per article** (below). The 5 "not" were mixed: two correct (Wisconsin communities), two junk members (`الگو:اجزای زره` lists Suzanne Nossel), one an outdated squad member. The per-article check is what removes the junk. |
| **W.** the Wikidata parent (`P131`, `P171`, `P361`) has a fa article that mentions the name | 2 / 80 | | too rare to be worth code on its own |
| **M.** a fa article mentions the orphan's title in plain text, *and* its en counterpart links the orphan's en counterpart | ≈10% (8 / 80) → order of 25,000 | by construction | **review page only** (part 4). Linking a phrase in prose is a context judgement (`ویروس (مجموعه تلویزیونی)` matched «ویروس» meaning virus). |

Parts 1–2 (A + R1 + T) de-orphan about **1,800** articles with high confidence, plus 560 stale
tags. That is small against 255,883, and it is meant to be: it is the part that can run
unattended. M is the large part and needs a person's yes per link.

### The navbox part in numbers

Of the 205 navboxes that link an orphan, 136 are used in no article and cover 455 orphans;
together they link **9,757** member articles. That is the upper bound on navbox edits, and
the per-article en check cuts it down; the dry run gives the real number, which goes in the
request. Most edits in this part land on articles that are not orphans themselves, which is
how the navbox reaches the orphans. The other 69 navboxes are already used and still list 76
orphans: those links do not reach the orphans (link-table lag, or the link sits in
`<noinclude>` or depends on a parameter). They go on the report; adding the navbox again
would change nothing.

## What the bot does

### 1. Pick the orphans

One replica query, every run (2 minutes):

```sql
SELECT p.page_title, p.page_len,
  (SELECT pp_value FROM page_props WHERE pp_page = p.page_id AND pp_propname = 'wikibase_item') AS item
FROM page p
WHERE p.page_namespace = 0 AND p.page_is_redirect = 0
  AND NOT EXISTS (SELECT 1 FROM page_props WHERE pp_page = p.page_id AND pp_propname = 'disambiguation')
  AND NOT EXISTS (/* a direct link from a non-redirect, non-dab ns0 page */)
  AND NOT EXISTS (/* a link to one of p's redirects, same conditions */);
```

The full text is in `src/tasks/task-23/orphans.sql` once written. No temporary tables: the
replicas refuse `CREATE TEMPORARY TABLE` (ERROR 1044). Run the ssh backend's queries one at a
time; `replica.ts` writes each to the same `.replica.sql` and parallel calls clobber it.

Skip an orphan that is: under 1 day old (the creator may be linking it now), in a deletion
discussion (`{{حذف سریع}}`, `{{پیشنهاد حذف}}`, `{{نظرخواهی برای حذف}}`), a list or set index
of the same name as the source, or protected.

### 2. Find a link for it

**A — interwiki link to an article fa has.** `iwlinks` where `iwl_prefix='en'` joined to
`wb_items_per_site` (fa and en on the same item). In the source wikitext:

| before | after |
|---|---|
| `[[:en:Cross-race effect\|اثر نژاد متقابل]]` | `[[اثر نژاد متقابل]]` |
| `[[:en:Naomi Kusumi\|نائومی کوسومی]]` | `[[نائومی کوسومی]]` |
| `[[:en:Scapy\|Scapy]]` | `[[اسکپی\|Scapy]]` |
| `[[:en:Kolmanskop\|en]]` beside `[[کولمانس‌کوپ]]` | left alone: a deliberate "(en)" marker |
| `authorlink=:en:Alan Bullock` | `authorlink=آلن بولاک` (citation `*-link`, as in task ۱۲) |

The label is kept exactly. If it already equals the fa title, the pipe is dropped. Links to an
en section (`#…`), and anything inside a citation title, a quotation or `<nowiki>`, are left
alone. 15 of 40 sampled sites are not literal `[[:en:…]]` in the wikitext (they come from a
template such as `{{ill}}` or a navbox); those go to the report, not to a template edit.

This is the reverse of task ۱۲'s fallback (which writes `[[:en:X|…]]` when fa has no
article). The fa/en/disambiguation checks are `task-12/resolve.ts`; reuse them.

**R1 — near-miss red link.** Normalise both titles with exactly these, and nothing else:
ZWNJ and space are the same; ي→ی, ك→ک, ة→ه, ۀ→ه, أ/إ→ا; Latin and Arabic-Indic digits →
Persian. A red link whose normal form equals exactly one orphan's is retargeted, label kept:
`[[آبجو در هنگ کنگ]]` → `[[آبجو در هنگ‌کنگ|آبجو در هنگ کنگ]]`. Two orphans with the same
normal form → report.

Many of these red links come from one navbox (`سیدتقی_رفیق‌آبادی` has 752 sites,
`ده_نو_(کاکاشرف)` 699). The bot finds where the link actually is: if it is in the article's
wikitext, edit the article; if it comes from a template, edit the template once. It does not
create redirects (task ۱۲ made the same choice, per وپ:تغن).

**T — unused navbox.** For a navbox with no article transclusions that links the orphan:
add `{{الگو}}` above the categories (the MirusBot task ۱ layout) to each linked member
article **only if** the en counterpart of that article transcludes the en counterpart of the
navbox. Navboxes with no Wikidata link (`الگو:گنجشک‌سانان`) are reported, not used. One
transclusion links every member to every other, so one template de-orphans a whole cluster.

Further conditions for T:

- the navbox must render without errors or red-link floods: render it once, and refuse it if
  more than a third of its links are red
  (`lessons/template-porting/dab-subtemplate-family-import.md` shows what a doc full of red
  links does to a reader)
- the member article must not already carry this navbox under another name (resolve
  redirects of the template), nor more than one navbox with the same en counterpart
- the line goes after the last existing navbox, or above `{{درگاه}}` and the categories if
  there is none; the article text above it is byte-identical (`verify` step 1)
- a member article listed in the navbox only as a group heading or a «فهرست …» link still gets
  the navbox only if en has it there too
- at most 100 member articles per navbox per run, so one large navbox cannot fill a run

**M — unlinked mention, en-corroborated (part 4).** Never written automatically. A review page
`کاربر:MamouriBot/وظیفه ۲۳/بازبینی` lists, per orphan: the source article, the sentence with
the mention highlighted, and the en evidence. A reviewer writes بله/نه, and the bot applies
only the بله rows, linking the **first** prose mention
(`lessons/persian-conventions/person-link-must-be-at-first-mention.md`). This is the task ۱۹
review-page pattern. Mentions in headings, ref attributes, templates, image captions,
quotations and citations are not offered. Whole-word only: the character before and after
must not be a Persian letter or ZWNJ.

Review page rules:

- one row per (orphan, source article), at most 3 sources per orphan, the en-corroborated ones
  first; each row shows the sentence with the mention marked, the orphan's first line, and the
  en diff evidence, so a reviewer can answer without opening anything
- rows are added in pages of 200, so the page stays readable; a new page only when most of the
  previous one is answered
- the bot reads بله/نه from the page, applies a بله after re-checking that the sentence is
  unchanged and the orphan is still an orphan, and records who answered in its own state
  (the answer's revision), so every link can be traced to a person's decision
- نه is remembered and the pair is never offered again
- a row the bot cannot apply any more (the text changed) is marked as such, not retried

### 3. The `{{یتیم}}` tag

Measured ۹ دسامبر ۲۰۲۶: **560 of the 2,589** tagged articles are no longer orphans. The tag
is removed in two cases:

1. **Stale tags (recurring).** Every run checks every article in «رده:همه مقاله‌های یتیم»,
   not only the bot's own work, since editors link articles every day without touching the
   tag. A tag is removed only when the article has at least one incoming link that counts by
   the definition above, checked live with `prop=linkshere` and not only on the replica, and
   when at least one of those linking pages carries the link outside a hatnote
   (`{{سرنویس}}`, `{{برای}}`, `{{اصلی}}`, `{{تغییرمسیر}}` and their redirects, and every
   member of the hatnote template category): the bot reads that page's
   wikitext to make sure. Links that arrive only through a navbox count, as AhmadWikiBot task
   ۲ established.
2. **After the bot's own link.** Once the link edit is saved and `prop=linkshere` shows it,
   the tag comes off in a second edit to the orphan.

The template is also used with `|اقدام=` or `|att=` («تلاش‌های ناموفق برای یتیم‌زدایی»): same
rule, the tag is removed when the article is no longer an orphan. Only the template call is
removed, with the line it stood on if nothing else is on that line. In a sample of 60 stale
tags all 60 were a direct `{{یتیم|…}}` call; a call nested inside `{{مشکلات متعدد}}` goes to
the report rather than being edited, until one is seen and tested.

The bot never **adds** `{{یتیم}}`. The template's own documentation says the community does
not want orphans tagged by bot, and 255,000 tags would be noise.

### 4. What is never done

- link a disambiguation page, a redirect into a section, or a page on a different Wikidata
  item from the one the evidence points at
- link from a disambiguation page or a hatnote (they don't count)
- edit a sentence, add words, or add a «جستارهای وابسته» line: the bot only turns existing
  text into a link or retargets an existing link
- more than one new link per source article per edit to the same orphan
- R2 or any fuzzy, transliteration or search-result match
- biographies get no new categories (policy §رده‌بندی افراد); this task adds none anyway

## Safety (`verify`)

Before each save, all must hold:

1. The page with every `[[…]]` reduced to its label is byte-identical before and after
   (only link targets changed). For T, the only change is one added line.
2. Recomputing the transform from the old text gives the new text.
3. Render with `parse&text=`: content red links do not go up; the orphan now appears in the
   page's links; no new `class="error"`, `scribunto-error`, `نامعلوم`.
4. The publish gate (`gates.py`) on the diff (`task-12/rewrite.ts::gateDiff`).
5. The target is still an orphan right now (`prop=linkshere`) and still not a disambiguation
   page. A link made in the meantime makes the edit pointless.

Then `core.ts` does the rest: post-save render with self-revert, `{{nobots}}`, the stop page,
`assert=user`, `baserevid`, maxlag.

## Reports

`ویکی‌پدیا:گزارش دیتابیس/مقاله‌های یتیم` (a weekly task ۱۳-style report, no approval needed),
with sections: candidates the bot declined and why (R2, ambiguous R1, template-generated A,
navbox without Wikidata, uncorroborated T members, used navboxes that still don't reach an
orphan, tags inside a wrapper), and a count by `P31` so a WikiProject can take its share.
Plus the part 4 review page.

## Trial plan (before filing)

1. Dry run over the full candidate list; read 60 diffs by hand, at least 15 from each of
   A, R1, T and stale tags. Measure the real T edit count after the en check.
2. Publish the first review page (part 4) with 50 rows, and answer them myself as an
   editor would, so the request can show the page and the answer rate.
3. `--as-me`, 30–120 s between edits: **100 edits**, chosen at random from each candidate
   list (not the easiest ones):

   | part | edits |
   |---|---|
   | A, interwiki → fa | 20 |
   | R1, near-miss red link | 20 |
   | T, navbox | 25, covering at least 3 whole navbox clusters |
   | stale tag removal | 20 |
   | M, applying بله answers from the review page | 15 |

4. For each edit, record: revision id, part, the orphan, en evidence, and whether the
   orphan left the replica orphan list on the next run.
5. A second reader (the `reviewer-deep` agent or me) checks every diff against the target
   article's first paragraph, since a wrong blue link raises no error
   (`lessons/hafez-scholarly/wrong-wikilink-target-corpus-sweep.md`).
6. The request includes a table of all 100 `[[ویژه:تفاوت/…]]` links grouped by part, every
   refusal and every way the run differed from the request.

## The request, in outline

- خلاصهٔ عملکرد: پیوند دادن به مقاله‌های یتیم تنها بر پایهٔ شواهدی که در خود ویکی‌پدیا هست:
  پیوند میان‌ویکی به مقاله‌ای که اکنون نسخهٔ فارسی دارد، پیوند قرمزی که تنها در فاصلهٔ
  مجازی، «ي/ی» یا رقم با عنوان مقاله تفاوت دارد، و افزودن جعبهٔ ناوبریِ استفاده‌نشده به
  مقاله‌هایی که نسخهٔ انگلیسی‌شان همان جعبه را دارد؛ برداشتن الگوی یتیم از مقاله‌هایی که
  دیگر یتیم نیستند؛ و پیوند دادن نام مقاله در متن مقاله‌های دیگر تنها پس از تأیید یک
  ویرایشگر در صفحهٔ بازبینی.
- تناوب: هفتگی برای بخش‌های ۱ تا ۳، حداکثر ۲۰۰ ویرایش در هر اجرا؛ بخش ۴ هر روز، فقط
  پاسخ‌های «بله».
- برآورد: حدود ۱٬۸۰۰ مقالهٔ یتیم در دور نخست (بخش ۱ و ۲)، ۵۶۰ برچسب کهنه، و شمار
  ویرایش‌های جعبهٔ ناوبری از اجرای آزمایشی.
- The measured precision table above, in Persian, and the trial diffs.
- Part 4 is presented as separable: a reviewer can approve parts 1–3 alone.

## Left out on purpose

- Converting `[[:en:…]]` to fa links in general, not only where it de-orphans something. The
  same rule applies to ~450,000 `iwlinks` rows on fa; that is an extension of task ۱۲.
- R2 (a red link that matches only after removing a space), W (Wikidata parent), and any
  search-result match: measured too unreliable above.

## Files

```
src/tasks/task-23/normalise.ts       R1's normal form
src/tasks/task-23/wikitext.ts        every edit, pure: retarget, navbox, tag, mention, skeleton
src/tasks/task-23/data.ts            replica queries (orphans, A pairs, R1 red links, navboxes, en backlinks)
src/tasks/task-23/live.ts            API reads: page info, counting links, hatnotes, renders, en checks
src/tasks/task-23/review.ts          part 4: the review page and its store
src/tasks/task-23/deorphan.ts        the BotTask
src/tasks/task-23/*.test.ts          offline tests
toolforge/task-23-deorphan/          run.sh + jobs.yaml (not loaded)
```
