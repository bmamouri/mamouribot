# وظیفهٔ ۲۲: ISBN cleanup in citations, and retiring «شابک نادرست»

The task replaces the fa-only `|شابک نادرست=` flag with CS1's own accept-as-written markup
(`|شابک=((…))`), and repairs ISBNs whose only fault is how they were typed. It never guesses
a digit. Every other invalid ISBN goes on a report page for a person.

It comes from Huji's suggestion in «ویکی‌پدیا:قهوه‌خانه/فنی», section «شابک نادرست» (۲۶
ژوئیهٔ ۲۰۲۶): convert every use of the flag to the double-parenthesis markup, then disable
the flag. Task 3's notes left it out of scope for exactly that reason.

## Status

- Filed ۷ دسامبر ۲۰۲۶:
  `ویکی‌پدیا:سیاست ربات‌رانی/درخواست مجوز/MamouriBot/وظیفه ۲۲`, waiting for review.
- Trial: 35 edits under the operator's account (`--as-me`), ۷ دسامبر ۲۰۲۶, revisions
  45148431–45148584. None refused, none reverted. On the 22 pages that showed ISBN errors,
  63 became 2 (both genuinely wrong ISBNs, now on the report). No new error of any kind and
  no red-link change on any page; the 13 flag pages render the same citation text.
- Report page published once from a full scan (1,528 rows, 1,016 articles).
- ۸ دسامبر ۲۰۲۶: Huji agreed to everything except moving an ISMN out of the ISBN field, and
  made that the one condition for approval: the citation is of a book, which may carry an
  ISBN of its own that a person should look up. The move was dropped; those values are left
  as they are and listed in a section of their own on the report (46 rows, 40 articles).
  The trial had already moved ISMNs on five pages; they were reverted by hand on ۹ دسامبر.
- Deployed ۸ دسامبر ۲۰۲۶ on Huji's conditional approval. `isbn-first`: 30 edits as MamouriBot
  (revisions 45157859–45158092), none reverted; every page left «رده:خطاهای یادکرد: شابک»
  and gained no other citation error. `isbn-backlog` then took the remaining 763 pages;
  `isbn-weekly` runs Mondays 07:40 UTC. The backlog finished ۹ دسامبر (762 edits, 1 opt-out).
- ۹ دسامبر ۲۰۲۶: Huji checked the printed copy of «تحلیل ردیف», found it carries only an
  ISMN, restored the five trial moves himself, and on ۱۰ دسامبر agreed to put the move back
  into the task («برگردانید», بحث کاربر:Mamouri, section «شابم»). The move was restored
  (the revert of 9da77ff) and the 9790… pages were rerun with `isbn-ismn` on ۱۲ دسامبر: 30 edits (revisions
  45204689–45204804), all saved. One page, «ناصر فرهنگ‌فر», stays in the error category for
  an unrelated 11-digit ISBN.

## How the module handles a wrong ISBN

Read from the live modules on ۷ دسامبر ۲۰۲۶, and checked by rendering.

- `((…))` around an identifier value is CS1's accept-as-written markup
  (`Utilities.has_accept_as_written`). `Identifiers.isbn()` then skips every test (checksum,
  length, characters, the ISBN/date test) but still adds the hidden
  «نگهداری یادکرد:خطاهای شابک چشم‌پوشی‌شده».
- «شابک نادرست» is a compat block in `پودمان:Citation/CS1/fa` (search `_ignisbn`). On بله,
  آری, درست, yes, true, y or 1 it wraps every ISBN parameter (شابک, شابک13, isbn, ISBN, isbn13,
  ISBN13) in `((…))`. On any value it removes the flag so it is not reported as unknown.
  The same block handles en's retired `|ignore-isbn-error=`. So swapping the flag for the
  markup renders identically; `verify` proves that per edit.
- Persian and Arabic-Indic digits are converted before the ISBN check and are displayed
  in Persian either way, so they are never an error and the task never changes them.
- The ISMN check does **not** convert them: `|ismn=۹۷۹۰…` is an error, `|ismn=9790…` is not,
  and both display in Persian digits. So an ISMN moved out of the ISBN field is written in
  Latin digits.

`isbn.ts::engineCheck` is a port of `isbn()`. Against the live module on 706 rendered values
(300 invalid, 200 valid, 206 repaired) it agreed on every one; the three apparent
mismatches were `((…))` values, which the port is never called on.

## What it changes

Measured on the 1,888 articles in «رده:خطاهای یادکرد: شابک» plus the flag users
(۷ دسامبر ۲۰۲۶): 868 pages change.

| fix | count | example |
|---|---|---|
| groups typed in reverse (RTL entry) | 659 | `٠-۵-٩١١٣١-٩٦٤` → `٩٦٤-٩١١٣١-۵-٠` (627 are one dictionary citation) |
| formatting: dashes, labels, stray marks | 201 | `شابک: {{چر}}ISBN 964-342-165-1{{رچ}}` → `964-342-165-1` |
| flag removed | 61 | |
| flagged ISBN wrapped in `((…))` | 36 | `964-6409-17-5` + flag → `((964-6409-17-5))` |
| ISMN moved to `ismn=` | 61 | `شابک=۹۷۹۰۸۰۲۶۰۴۳۲۲` → `ismn=9790802604322` |
| ISBN-10 and ISBN-13 of the same book | 34 | `0-8179-8421-6, 9780817984212` → `9780817984212` |

### The repair ladder (`repair()`)

Each rung must produce a value the module accepts. Otherwise the next is tried, and if
none works, nothing is changed.

1. `{{formatnum:…}}` unwrapped.
2. Reversed groups: only when the **last** group is a registration prefix (964, 600, 622,
   978, 979). Tried before formatting because reversing an ISBN-10 keeps its checksum valid
   (`Σ(i+1)dᵢ = 11·Σdᵢ − Σ(10−i)dᵢ`), so `۰–۰۷۴۶-۰۶–۹۶۴` passes once its dashes are fixed
   while still backwards. Found in the trial dry run on «داوید ساسونی».
3. Formatting only (`tidy`): `{{چر}}`/`{{رچ}}`, bidi and ZWNJ marks, an «ISBN»/«شابک:»
   label, en/em dashes and the minus sign, odd spaces and `٬`, a trailing `.`/`,`, a
   lowercase final `x`. Never a digit added, removed, reordered or changed in script.
4. Two forms of one book in one field: only if both are valid and the ISBN-10 converts to
   the ISBN-13. Two different books stay.
5. A valid ISMN (`979-0…`) in the ISBN field is moved to `ismn=` unless the citation
   already has one.

Then the flag: an affirmative flag wraps whatever ISBN the ladder could not repair; the
flag is removed in every case. A flag that holds a number (`|شابک نادرست=586031511`, «فیزیک
پزشکی») is an ISBN typed into the wrong field and is left for a person.

### What it never does

- Guess a check digit. 146 ISBN-13s look like they carry an ISBN-10 check digit, but about
  one wrong check digit in eleven matches by chance, and 146 is roughly that share of the
  checksum failures. The same goes for the 334 that would validate after swapping two
  digits. These go on the report.
- Touch a value that contains another template (`{{Please check ISBN}}`), a comment, a
  link or a ref; a citation inside another citation; anything in comments or `<nowiki>`;
  infoboxes; ISBNs in URLs or prose.
- Wrap an unflagged invalid ISBN. That would hide a typo; only an editor who has seen the
  book can say the printed number is wrong.
- Change a valid ISBN's digits, digit script or hyphenation.

## Safety (`verify`)

All of these must hold before a save:

1. The page with every ISBN, ISMN and flag parameter cut out of every citation
   (`skeleton()`) is byte-identical before and after.
2. Recomputing `fixPage` from the old text gives exactly the new text.
3. The publish gate reports nothing new.
4. Rendering the changed citations: no new citation error of any other kind; ISBN errors
   do not go up; on a citation without the flag, a repair must lower them; and where the
   only change is flag→markup, the citation's text is identical.

`core.ts` then adds its own render-error guard, the post-save check with self-revert,
`{{nobots}}`, the stop page, `assert=user`, `baserevid`.

## Report

`ویکی‌پدیا:گزارش دیتابیس/شابک‌های نیازمند بازبینی`: every ISBN the task did not fix, with
the article, parameter, value and the module's reason. Rebuilt from a full scan on every run; not published when
the run was given an explicit title list (`TARGET_TITLES`/`TARGET_FILE`), since then the
scan was partial. 1,574 rows in 1,055 articles on ۸ دسامبر ۲۰۲۶ (revision 45157746).

## After the backlog: retiring the flag

The module keeps accepting the flag until the articles are clean. Then:

1. Add a deprecated-parameter tracking category in the compat block for a few weeks, to
   catch new uses.
2. Remove the block, so «شابک نادرست» reports as an unknown parameter.
3. Update «راهنما:خطاهای الگوی یادکرد» and the یادکرد کتاب documentation to point at `((…))`.

`پودمان:CS1 translator` already emits `((…))` and needs nothing.

## Running

```sh
npx tsx src/run.ts isbn-cleanup --limit 20                    # dry run
TARGET_TITLES='عارف قزوینی' npx tsx src/run.ts isbn-cleanup    # one page
TARGET_FILE=list.txt npx tsx src/run.ts isbn-cleanup --live --as-me   # trial
```
