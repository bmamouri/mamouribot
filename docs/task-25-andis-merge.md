# وظیفهٔ ۲۵ — merging the اندیس articles into per-province lists

Executes [نظرخواهی برای حذف/اندیس‌های ایران](https://fa.wikipedia.org/wiki/ویکی‌پدیا:نظرخواهی_برای_حذف/اندیس‌های_ایران)
(2018): the bot-created اندیس (mineral occurrence) stubs become one sortable list
per province, and each article redirects to its own row.

Approved as [وظیفه ۲۵](https://fa.wikipedia.org/wiki/ویکی‌پدیا:سیاست_ربات‌رانی/درخواست_مجوز/MamouriBot/وظیفه_۲۵)
by Huji on ۱۳ دسامبر ۲۰۲۶.

- `andis.ts` — pure logic: parse an article, build a row, build the redirect.
- `andis-merge.ts` — the wiring: enumerate, order the work, prove each edit.
- `andis.test.ts` — 69 offline tests.
- Research and the full survey: `../../scripts/andis-merge/` in the workspace repo.

## The templates had nine columns, and silently dropped the rest

The row `andis.ts` builds carries the thirteen populated infobox fields the 2024
merge dropped, and `{{الگو:مدخل جدول اندیس‌ها}}` used to **silently discard**
every one of them — no error, no tracking category, and the row still looked
plausible. That is precisely the defect this task exists to fix, reproduced by
the task itself; running against the old templates would have redirected 3,020
articles to rows that had quietly lost their data, exactly as April 2024 did.

Fixed on ۱۳ دسامبر ۲۰۲۶, after proposing it on the قهوه‌خانه thread as the
approved request promised:

1. `الگو:بالای جدول اندیس‌ها` — header row widened to 16 columns, «موقعیت»
   renamed «برگ نقشهٔ ۱:۱۰۰٬۰۰۰» ([rev 45216170]).
2. `الگو:مدخل جدول اندیس‌ها` — the matching cells, each defaulting to `{{ن/م}}`
   ([rev 45216177]). The old `موقعیت` parameter still works, so no existing list
   needed editing.
3. `الگو:پایین جدول اندیس‌ها ۲` — did not exist, so اردبیل and خراسان جنوبی ended
   with a red-linked template call; now a redirect to `الگو:End` like its sibling
   ([rev 45216187]).

Both lists that transclude the widened pair (آذربایجان شرقی and غربی, 141 rows)
were rendered against a `/تمرین` copy first and compared **cell by cell** with
the live render: no row lost, no value dropped, no new error or category. That
comparison is the only check that would have caught the defect, since the
template raises nothing when it throws a parameter away.

Two things the sandbox round caught:

- **`{{ن/م}}` expands to a whole cell**, attributes and `|` included, so
  `| style="…" | {{{توضیحات|{{ن/م}}}}}` printed the raw attribute string into the
  table. The parameter needs an `{{#اگر:}}` so the style is only emitted when
  there is a value.
- **Compare rows by NAME, not by position.** Splitting the stripped table on `¦`
  counted 1,328 "rows" in a 121-row table (every `<style>` fragment and nested
  span became a cell) and reported 744 rows "losing a value" — a false positive
  that looked exactly like the real defect.

## The field values also linked to pages that do not exist

Same defect as the map sheet, a different column. The 2012 import wikilinked
`نوع اندیس`, `نام ماده`, `نوع ماده` and `ژنز` as well, and of the **131** distinct
targets, **39 are red and one is a disambiguation page**: `[[رسوبی]]` in 444
articles, `[[سرب و روی]]` in 249, `[[سنگ تزئینی]]` in 169, `[[دولومیت]]` (a dab,
between the mineral and the rock) in 23. Copying a row across verbatim carries
the red link into the list, where it raises nothing.

`resolveLinks()` repairs the value without touching the text a reader sees:

- a target in `LINK_MAP` is **re-pointed** (`[[رسوبی]]` → `[[سنگ رسوبی|رسوبی]]`);
- a target in `UNLINK` **loses its brackets** and keeps its words;
- a plain **redirect** is left alone — `[[فلزی]]`→فلز and `[[آذرین]]`→سنگ آذرین
  are blue and land on the right article, so rewriting them would be churn.

and `unresolvedLinks()` refuses any article carrying a target neither table knows
and the wiki says is missing, naming it on the report page. `getTargets` re-checks
every target in the province through the API each run, because the survey's answer
can go stale in both directions.

## Why «شهر» is not a city

2,691 of the 3,020 surviving articles (89%) hold the name of a 1:100,000
geological index-map **sheet** in `| شهر =`, which the infobox prints under the
label «شهر». The archived source page lists 694 of them and each option's value
is a four-digit grid reference (`بيرجند=7855`, `پرنگ=8054`) decoding to a
0.5°×0.5° box — verified against fifteen sheets whose names are also well-known
cities, all within 0.44°.

DarafshBot wikilinked the value, so 2,648 articles link a namesake: `[[پرنگ]]` is
a municipality in **Austria**, `[[عشق آباد]]` the capital of **Turkmenistan**,
`[[مشکان]]`/`[[نوده]]`/`[[سنگان]]` are disambiguation pages, and 13 more names
have no article at all. All blue or uncategorised red links.

So the column is labelled «برگ نقشه» and the value is emitted **unlinked**.

## The anchor is derived, never typed

April 2024 typed each redirect's anchor by hand and seven point at a row that
does not exist (`آنومالی نازلو ۲` → `#نارلو ۲`, `اندیس چمتان` → `#جمتان`,
`اندیس قارنی یارخ ۲` → `#یارخ ۲`). A dead anchor raises nothing: the redirect is
blue and lands at the top of a 35 KB page.

`anchorFor()` derives it from the title and `row()` writes `| نام =` from the
same string, so the two cannot drift. `andis.test.ts` asserts all seven now come
out right, and that the anchor equals the row name for each.

## Order of work

The province list is created and **verified** before any of its articles is
redirected; `getTargets` returns the list first, and `verify` on an article reads
the **live** list and refuses unless the anchor is really there and every value
the article carried is visible in it. One province per run
(`TARGET_PROVINCE`, else the first province with work left).

In a dry run the articles are therefore all refused with «لنگر … در فهرست زنده
نیست» — correct, since nothing was saved. That is not a failure.

## Out of scope

Four articles use this infobox but are about operating mines with independent
sourcing: `معدن مس سرچشمه` (1,662 words), `معدن مس درآلو`,
`معدن زغال‌سنگ همکار`, `معدن زغال‌سنگ زمستان یورت آزادشهر`.

## Two guards that cost a debugging round each

- **`class="` belongs in every render-error pattern.** Matching the bare
  `cs1-visible-error` reports an error on any page that merely loads the CS1
  stylesheet, because the class names appear in the inlined TemplateStyles. The
  first زنجان dry run refused a perfectly clean list for this.
  (`docs/BUILDING-A-TASK.md` §6 says so; `core.ts::countErrors` does it right.)
- **MediaWiki escapes the underscore in an `id` as `&#95;`.** A present anchor
  reads `id="آنومالی&#95;اسدآباد"`, so comparing against a literal `_` reports
  every anchor as missing. `anchorIds()` decodes before comparing.

## The one category that cannot be avoided

Every list joins `رده:نگهداری یادکرد:تاریخ به‌طور خودکار ترجمه‌شده`, a hidden
maintenance category with 244,827 members, because of the dates in the shared
`ngdir` citation. Eight date formats were tried against the live parser; **the
only variant that stays out of the category is a citation with no date at all**,
and dropping `تاریخ بازبینی` to dodge a hidden category would be a worse citation.
Persian solar, Persian-digit Gregorian and ISO all land in it equally, and the
four live 2024 lists are already there. Not this task's to fix.

Also note `|تاریخ بایگانی=` is **required** whenever `|پیوند بایگانی=` is set:
without it the citation raises a visible CS1 error and joins
`رده:صفحه‌های دارای خطا در نشانی بایگانی`.

## The navbox

`{{اندیس‌های ایران}}` linked all 29 provinces at the pre-2024 titles
(«فهرست اندیس‌های استان X»): four were redirects to the real «…معدنی…» pages, 25
were red links, the navbox's own title link `فهرست فهرست‌های اندیس‌های ایران` was a
red link, and «کهگولیه و بویراحمد» was misspelled — ~27 red links on every page
that transcluded it. Trimmed on ۱۳ دسامبر ۲۰۲۶ to the lists that exist, at their
real titles, with the title link pointing at the category ([rev 45216204]).

**A province is added back to the navbox after its list is live**, so no run ever
publishes a page carrying a red link.

## Running

```bash
npx tsx src/run.ts andis-merge --limit 5                 # dry run, first province with work
TARGET_PROVINCE=زنجان npx tsx src/run.ts andis-merge      # dry run, one province
TARGET_PROVINCE=زنجان npx tsx src/run.ts andis-merge --live --limit 21
```

Smallest provinces first (زنجان 20, قم 22, تهران 26) so a mistake is cheap;
کرمان (407) and سیستان و بلوچستان (405) last. A 460-row list renders fine at
~102 KB, but those two may need a per-شهرستان split.
