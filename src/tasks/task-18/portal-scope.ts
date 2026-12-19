/**
 * وظیفهٔ ۱۸ — which portals exist, and which articles are in scope for each one.
 *
 * TWO questions, kept apart because they have different risk profiles:
 *
 *   discoverPortals()  — which درگاه pages are in the bot's rotation at all.
 *   portalCandidates() — for ONE portal, which articles are even worth looking at.
 *
 * THE SCOPING RULE (why it is this and not something cleverer)
 * --------------------------------------------------------------
 * The decade-portal pipeline (`scripts/portals/decade-scope.ts`) tuned WORKS/CONSUMER
 * noise filters BY HAND for decade vocabulary («فیلم‌های ۲۰۰۰», «اسباب‌بازی‌های دهه ۲۰۰۰»,
 * …). That does not generalise to ~150 arbitrary portals without per-portal review, which
 * is exactly the false-positive risk the operator ruled out. So this task uses the
 * narrowest rule that still needs NO per-portal tuning:
 *
 *   A portal «درگاه:X» is in scope only if «رده:X» exists (the SAME name, fa convention
 *   for the portal's own subject category). Candidates are: articles directly in that
 *   category (depth 0), plus articles in subcategories that (a) are not a maintenance/
 *   container KIND and (b) carry the portal's own name as a substring. Nothing deeper.
 *
 * fa's own naming convention did the curation for depth 0: a category named exactly after
 * the portal IS the portal's subject-matter category by construction, not by guessing.
 *
 * THE SUBSTRING GATE AT DEPTH 1 — found necessary by actually running the pre-approval
 * trial, not assumed up front
 * ----------------------------------------------------------------------------------------
 * The first version of this file descended into every non-container subcategory. The
 * live trial on «درگاه:آرتساخ» immediately produced a real false positive: «رده:اهالی
 * جمهوری آرتساخ» ("residents of the Republic of Artsakh") is a subcategory, and it
 * proposed the portal link on a Qajar-era prince whose only tie to Artsakh is former
 * RESIDENCE, not subject matter — the same shape as the زادگان/درگذشتگان exclusion, but
 * a name this file had not thought to list. Worse, «درگاه:تاریخ»'s own subcategories
 * include «رده:کاتولیک» and «رده:مسیحیت» — categories with NO naming pattern connecting
 * them to «تاریخ» at all; no name-fragment exclude list can be complete against that,
 * because the noise there is a mis-threaded category tree, not a describable KIND.
 *
 * The fix that actually closes both holes: require the subcategory's own title to carry
 * the portal's name as a substring (`دارای نام درگاه` below). «اهالی جمهوری آرتساخ» does
 * contain «آرتساخ», so the substring test alone would not have caught the residence case
 * — it still needs `CONTAINER_EXCLUDE` as a second, independent filter. «کاتولیک» and
 * «مسیحیت» contain no mention of «تاریخ» at all, so the substring test rejects them with
 * no name list needed. Both filters apply; a subcategory must pass BOTH to be descended
 * into.
 *
 * THE THIRD FILTER, ON THE ARTICLE — added ۲۰ دسامبر ۲۰۲۶ after a live false positive
 * ----------------------------------------------------------------------------------
 * Filters 1 and 2 both judge the CATEGORY. They are blind to the case where the category
 * is a fine place to look and the article genuinely belongs to it, but the article's
 * subject is global and the portal is just one of many places it shows up:
 * «پشم‌چینی گوسفند» carries «رده:فرهنگ در انگلستان» and «رده:فرهنگ در بریتانیا» (translated
 * from en's `Category:Culture of England` / `Culture of the United Kingdom`) and got both
 * portals linked, on an article whose only specific content is Western Australian.
 *
 * Note what does NOT fix this: adding «فرهنگ در» to `CONTAINER_EXCLUDE`. Measured on the
 * live tree, «درگاه:بریتانیا» draws 312 candidates from ~26 subcategories — ارتش (34),
 * امپراتوری (33), تاریخ (31), فرهنگ در (27), سیاست (22), علم و فناوری (19), … — so a
 * topic-name patch fixes one article and leaves 285 coming through the same door, while
 * breaking this file's own rule that the list names KINDS and never topics.
 *
 * `spansTooManyPeers()` measures the article instead: how many peers it claims on the axis
 * that put it in scope. See its own docblock for the measurement.
 */
import type { Bot } from '../../core.js';
import excludedPortalsData from './data/excluded-portals.json' with { type: 'json' };
import countriesData from './data/countries-fa.json' with { type: 'json' };

/** Portal names (without the درگاه: prefix) the operator excluded outright. */
export const EXCLUDED_PORTAL_NAMES = new Set<string>(excludedPortalsData.names);

/** Arabic ي/ك/ة and stray ZWNJ/spacing must not let an excluded portal back in under a
 *  variant spelling: «درگاه:وقايع اتفاقيه» (Arabic yeh) is a live redirect to «وقایع اتفاقیه». */
const normPortal = (s: string) =>
  s.replace(/^درگاه:/, '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c_\s]+/g, ' ').trim();
const EXCLUDED_NORM = new Set([...EXCLUDED_PORTAL_NAMES].map(normPortal));
export const isExcludedPortal = (portal: string): boolean => EXCLUDED_NORM.has(normPortal(portal));

/**
 * Subcategory NAME FRAGMENTS that mean "this collects individuals by an incidental axis
 * (birth year, death year, residence, country, continent) or by maintenance status, not
 * the portal's subject itself" — the same shape as `EXCLUDE` in
 * `scripts/portals/decade-scope.ts`, extended with «اهالی»/«افراد اهل» (residence, the
 * false positive the live trial found on «درگاه:آرتساخ») and «مقاله‌های خرد»/«مقاله‌های
 * درجه خرد» (the stub/quality-assessment maintenance subcategory every portal has).
 * Deliberately generic: every entry names a KIND of container, never a topic, so the
 * list needs no portal-by-portal tuning and stays safe to apply blindly across the whole
 * rotation. This is the FIRST of two independent filters — see `nameMentionsPortal`.
 */
export const CONTAINER_EXCLUDE = [
  'زادگان', 'درگذشتگان', 'مفقودالاثر',      // people by birth/death year
  'اهالی', 'افراد اهل',                      // people by residence, not by subject
  'بر پایه کشور', 'بر پایه قاره',           // pure geographic containers
  'بر پایه استان', 'بر پایه شهر',
  'بر پایه دهه', 'بر پایه سال',             // pure by-year/by-decade containers
  'مقاله‌های خرد', 'مقاله‌های درجه خرد',   // stub / quality-assessment maintenance cats
];
export const isContainerCategory = (catTitle: string): boolean =>
  CONTAINER_EXCLUDE.some(w => catTitle.includes(w));

/**
 * The SECOND, independent filter: does the subcategory's own title even mention the
 * portal? Catches category-tree noise that carries no describable container pattern at
 * all — «درگاه:تاریخ»'s subcategories include «رده:کاتولیک» and «رده:مسیحیت», which
 * share no name fragment with «تاریخ» and so pass `isContainerCategory` cleanly while
 * being unrelated to it as a SUBJECT. A subcategory must mention the portal by name to
 * be descended into, no matter what else is true of it.
 */
export const nameMentionsPortal = (catTitle: string, portal: string): boolean =>
  catTitle.includes(portal);

/**
 * The THIRD, independent filter — on the ARTICLE, not on the category.
 *
 * Filters 1 and 2 both ask "is this subcategory a reasonable place to look?". Neither can
 * see the case where the subcategory is perfectly reasonable AND the article really is in
 * it, but the article's subject is GLOBAL and the portal is merely one of many places the
 * subject has a presence. «پشم‌چینی گوسفند» (sheep shearing) sits in «رده:فرهنگ در
 * انگلستان» and «رده:فرهنگ در بریتانیا» — carried over from en's `Category:Culture of
 * England` / `Culture of the United Kingdom`, which en applies to any practice with a
 * tradition there. Both filters pass cleanly: «فرهنگ در …» is not a container KIND, and it
 * contains the portal's name by construction. The bot linked درگاه:انگلستان and
 * درگاه:بریتانیا on an article whose only specific content is about Western Australia.
 *
 * THE SIGNAL, and why it needs no country list. The article itself declares the problem:
 * it carries NINE «رده:فرهنگ در ‹country›» categories (استرالیا، اسکاتلند، انگلستان،
 * آمریکا، ایرلند، بریتانیا، نیوزیلند، ولز، کانادا). Take the provenance subcategory, strip
 * the portal's own name out of it, and what is left is the AXIS («فرهنگ در»). Count how
 * many peers along that same axis the article claims. One or two is a genuine local
 * subject («هری پاتر» → بریتانیا alone; «بانک هالیدی» → ایرلند + بریتانیا; «موسیقی راک» →
 * آمریکا + بریتانیا). Three or more means the axis is not what the article is ABOUT.
 *
 * ONLY ON A LOCATIVE AXIS. The count above is meaningful only where the axis reads
 * «‹subject› در ‹place›» — see `isLocativeAxis`, which carries the measurement showing
 * that counting on genitive axes refused «لندن» and «اقتصاد بریتانیا». A genitive axis is
 * full aboutness and this filter stays out of it.
 *
 * MEASURED, not assumed, on «رده:فرهنگ در بریتانیا»'s 28 articles: exactly two cross the
 * threshold — «پشم‌چینی گوسفند» (9) and «پرورش گوسفند» (4), both of which the bot had
 * already mislinked. The remaining 26 (هری پاتر، شرلوک هولمز، مانتی پایتان، میخانه، باجه
 * تلفن قرمز، …) are at 1–2 and stay candidates. That is the whole point: this buys
 * precision almost for free in recall.
 *
 * DEPTH 0 IS NEVER TOUCHED. A direct member of «رده:‹portal›» has no axis to measure (the
 * stem comes out empty) and is in scope by fa's own naming convention — the one source of
 * curation this task trusts absolutely. Only depth-1 provenance is screened here.
 */
export const PEER_AXIS_LIMIT = Number(process.env.PEER_AXIS_LIMIT ?? 3);

const stripCat = (s: string) => s.replace(/^رده:/, '').replace(/[\u200c_]+/g, ' ').trim();

/**
 * Is this axis LOCATIVE — "‹subject› در ‹place›", i.e. the subject merely OCCURS there?
 *
 * This is the discriminator, and Persian grammar supplies it for free. «فرهنگ در بریتانیا»
 * ("culture IN Britain") is locative: it says the subject has a presence there, which is
 * exactly the weak claim that must not earn a portal link. «تاریخ بریتانیا» ("history OF
 * Britain"), «اقتصاد بریتانیا», «شهرهای انگلستان», «کتابخانه‌های بریتانیا» are genitive:
 * they say the subject IS Britain's, which is full aboutness.
 *
 * MEASURED — this restriction is the whole difference between a usable filter and a
 * useless one. The first version of this filter counted peers on EVERY axis and refused
 * 13/165 انگلستان and 30/312 بریتانیا candidates, including «لندن», «کتابخانه بریتانیا»,
 * «اقتصاد بریتانیا», «کمپانی هند شرقی بریتانیا» and «بیانیه بالفور» — all maximally
 * British subjects. Every one of those false positives was on a GENITIVE axis, and both
 * true positives were on «فرهنگ در». A genitive axis gets no opinion from this filter.
 */
export const isLocativeAxis = (axis: string): boolean => /(^|\s)در$/.test(axis.trim());

/**
 * The axis a depth-1 provenance category sits on: its own title with the portal's name
 * removed. «رده:فرهنگ در بریتانیا» + «بریتانیا» → «فرهنگ در». Empty for depth 0
 * («رده:بریتانیا» → «»), which is the signal to skip this filter entirely.
 */
export function axisOf(fromCat: string, portal: string): string {
  const norm = stripCat(fromCat);
  const p = portal.replace(/[\u200c_]+/g, ' ').trim();
  if (!norm.includes(p)) return '';
  return norm.replace(p, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Country-level place names, so a peer count counts RIVAL COUNTRIES and nothing else.
 *
 * Vendored from Wikidata (`P31` = sovereign state / country of the UK / constituent
 * country, fa labels) rather than computed live: the rotation re-derives everything else
 * every run, but this list changes a few times a decade and a SPARQL call in the candidate
 * path would be a new failure mode for no benefit. Refresh with
 * `tools/refresh-countries.mts`.
 *
 * WHY A LIST IS NEEDED AT ALL, when the rest of this file avoids them on principle. The
 * `CONTAINER_EXCLUDE` list is a list of KINDS and stays short because kinds are few. This
 * one is a closed, externally-maintained set of ~208 proper nouns — it needs no judgement
 * to extend and cannot drift into topic-tuning, which is the thing the header forbids.
 *
 * The live audit is what proved it necessary. With plain string tails, the filter refused
 * «باشگاه فوتبال بهمن کرج» on «ورزش در ×4: کرج، ایران، تهران، استان البرز» and
 * «دانشنامهٔ تبرستان و مازندران» on «فرهنگ در ×7» of Iranian PROVINCES. Those tails are all
 * INSIDE Iran — they reinforce درگاه:ایران, they do not rival it. Containment-merging the
 * tails does not catch that: «کرج» is not a substring of «ایران».
 */
export const COUNTRY_NAMES = new Set<string>(
  countriesData.names.map(n => n.replace(/[\u200c_]+/g, ' ').trim()),
);

/**
 * How many distinct RIVAL COUNTRIES the article claims along `axis`.
 *
 * A tail counts only if it names a country (`COUNTRY_NAMES`). Everything else — a province
 * («استان کردستان»), a city («کرج»), a region («خاورمیانه», «اروپا»), a historical polity
 * («امپراتوری عثمانی»), a descriptive bucket («کتابخانه‌های ملی») — is dropped, because a
 * subject spread across several provinces OF the portal's own country is the portal's
 * subject, not a global one.
 *
 * Tails are still containment-merged first, so a portal's own sub-bucket does not double
 * count: «فرهنگ در انگلستان» + «فرهنگ در انگلستان بر پایه مکان» → one peer.
 */
export function peersOnAxis(articleCats: string[], axis: string): string[] {
  if (!axis) return [];
  const tails: string[] = [];
  for (const c of articleCats) {
    const norm = stripCat(c);
    if (!norm.startsWith(axis)) continue;
    const tail = norm.slice(axis.length).trim();
    if (tail) tails.push(tail);
  }
  const kept: string[] = [];
  for (const t of tails.sort((a, b) => a.length - b.length)) {
    if (!kept.some(k => t.includes(k))) kept.push(t);
  }
  return kept.filter(t => COUNTRY_NAMES.has(t));
}

/**
 * True when the article spreads across `PEER_AXIS_LIMIT` or more peers on the axis that
 * put it in scope — i.e. the portal is incidental to a globally-scoped subject.
 * Returns the peers too, so a refusal can say WHY in the log and the report.
 */
export function spansTooManyPeers(
  articleCats: string[], fromCat: string, portal: string,
): { blocked: boolean; axis: string; peers: string[] } {
  const axis = axisOf(fromCat, portal);
  // Only a locative axis can express "merely has a presence here" — see isLocativeAxis.
  if (!isLocativeAxis(axis)) return { blocked: false, axis, peers: [] };
  const peers = peersOnAxis(articleCats, axis);
  return { blocked: peers.length >= PEER_AXIS_LIMIT, axis, peers };
}

async function listCategoryMembers(bot: Bot, cat: string): Promise<{ ns: number; title: string }[]> {
  const out: { ns: number; title: string }[] = [];
  let cont: Record<string, string> = {};
  for (;;) {
    const r = await bot.apiGet({
      action: 'query', list: 'categorymembers', cmtitle: cat,
      cmlimit: '500', cmtype: 'page|subcat', ...cont,
    });
    out.push(...(r.query?.categorymembers ?? []));
    if (!r.continue) return out;
    cont = r.continue;
  }
}

/** Every ns-100 portal MAIN page (no subpage, not a redirect), without the درگاه: prefix. */
async function listPortalMainPages(bot: Bot): Promise<string[]> {
  const titles: string[] = [];
  let cont: Record<string, string> = {};
  for (;;) {
    const r = await bot.apiGet({
      action: 'query', list: 'allpages', apnamespace: '100',
      aplimit: '500', apfilterredir: 'nonredirects', ...cont,
    });
    for (const p of r.query?.allpages ?? []) {
      const name = p.title.replace(/^درگاه:/, '');
      if (!name.includes('/')) titles.push(name);
    }
    if (!r.continue) return titles;
    cont = r.continue;
  }
}

/**
 * Which of `names` have an exact-name subject category («رده:‹name›»), batched.
 * Returns only the ones that do, in no particular order — callers sort.
 */
async function withExactCategory(bot: Bot, names: string[]): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < names.length; i += 50) {
    const batch = names.slice(i, i + 50);
    const r = await bot.apiGet({
      action: 'query', titles: batch.map(n => `رده:${n}`).join('|'), prop: 'info',
    });
    const present = new Set(
      (r.query?.pages ?? []).filter((p: { missing?: boolean }) => !p.missing)
        .map((p: { title: string }) => p.title.replace(/^رده:/, '')),
    );
    for (const n of batch) if (present.has(n)) out.push(n);
  }
  return out;
}

/**
 * The portal rotation: every درگاه main page that both (a) has an exact-name subject
 * category and (b) is not on the exclusion list, sorted for a stable, deterministic
 * round-robin order.
 *
 * Re-derived every run rather than cached — the cost is a handful of cheap calls (one
 * `allpages` walk plus a few `prop=info` batches), and a NEW portal, or a subject
 * category created after the fact, must enter the rotation on its own without anyone
 * refreshing a survey file.
 */
export async function discoverPortals(bot: Bot): Promise<string[]> {
  const mains = await listPortalMainPages(bot);
  const candidates = mains.filter(n => !isExcludedPortal(n));
  const withCat = await withExactCategory(bot, candidates);
  return withCat.sort((a, b) => a.localeCompare(b, 'fa'));
}

export interface PortalCandidate {
  title: string;
  /** which category produced it, for the report and for debugging a bad inclusion. */
  from: string;
  /** the portal's own category is a cross-border region — see `isRegionPortal`. */
  region?: boolean;
}

/**
 * Administrative-unit article titles and categories — «استان …», «شهرستان …», «بخش …».
 * Used only by `isRegionPortal`/`needsSecondSignal` below.
 */
const ADMIN_UNIT_RE = /^(استان|شهرستان|بخش|ناحیه|منطقه)\s/;
const ADMIN_UNIT_CAT_RE = /^رده:(استان‌ها|شهرستان‌ها|بخش‌ها)ی\s*(.*)$/;

/**
 * How many administrative units «رده:‹portal›» must list directly before it is treated as a
 * cross-border GEOGRAPHIC REGION rather than a subject.
 *
 * MEASURED on the live tree, which is what sets it at 3 and not 2:
 *
 *   کردستان  21   ← the complaint case: Turkish, Iraqi, Syrian and Iranian provinces
 *   آذربایجان  4   ← likewise a cross-border region
 *   بلوچستان   2
 *   سیستان     1   ← «استان سیستان و بلوچستان», the province it IS
 *   نیشابور    1   ← «شهرستان نیشابور», the شهرستان it IS
 *   ایران / فرانسه / انگلستان / بریتانیا / ارمنستان / فلسطین / اسلام / فوتبال … 0
 *
 * A portal that lists ONE admin unit is almost always listing itself (the city and its
 * شهرستان, the region and its استان); that must not make it a region portal. Three or more
 * cannot be self-reference.
 */
export const REGION_ADMIN_UNITS = Number(process.env.REGION_ADMIN_UNITS ?? 3);

/**
 * Is «رده:‹portal›» a GEOGRAPHIC REGION spanning several countries, rather than a subject?
 *
 * Decided from the category's own direct members: if it lists `REGION_ADMIN_UNITS` or more
 * administrative units («استان ‹x›», «شهرستان ‹x›»), then membership in it means "lies
 * inside this region", not "is about this region's subject".
 *
 * «رده:کردستان» is the case that forced this. Its direct article members include Turkish
 * provinces (دیاربکر، وان، ماردین، …), Iraqi ones (نینوا), Syrian (حسکه) and Iranian
 * (کرمانشاه) — because Kurdistan is a cross-border cultural region, so fa files every
 * province overlapping it there. درگاه:کردستان then landed on «استان کرمانشاه», whose own
 * article is about an Iranian province, and the editor asked — reasonably — what the
 * autonomous Kurdistan Region of Iraq has to do with it.
 *
 * Depth 0 is otherwise trusted absolutely (fa's naming convention did the curation), so
 * this is the one narrow exception, and it is measured from the live tree, not declared.
 */
export function isRegionPortal(directMembers: { ns: number; title: string }[]): boolean {
  const units = directMembers.filter(m => m.ns === 0 && ADMIN_UNIT_RE.test(m.title));
  return units.length >= REGION_ADMIN_UNITS;
}

/**
 * For a region portal, does this article need a second, subject-level signal before the
 * portal may be linked — and does it have one?
 *
 * WHO THIS APPLIES TO, and why it is narrow. Only an article that is ITSELF an
 * administrative unit of some country («استان کرمانشاه», «استان دیاربکر», «شهرستان عقره»).
 * A province exists as a unit of Iran or Turkey; its presence in «رده:کردستان» records that
 * its territory OVERLAPS the region, which is a fact about borders, not about the subject
 * the portal serves. That is precisely what the editor objected to.
 *
 * WHO IT DOES NOT APPLY TO, measured on the live tree before settling on this rule:
 * «سلیمانیه», «اربیل», «کوبانی», «عفرین», «دیاربکر» are CITIES lying wholly inside Kurdistan
 * and filed under «رده:کردستان عراق/سوریه/ترکیه». An earlier, broader version of this check
 * refused all of them — 103 of 280 candidates — which would have been a far worse outcome
 * than the defect it fixed. A city in Kurdistan is a Kurdistan topic; a province that
 * merely reaches into it is not.
 *
 * The second signal, for the admin units that do need one: any category mentioning the
 * portal's stem that is not itself purely locational. «استان کرمانشاه» carries only
 * «رده:کردستان», «رده:کردستان ایران» and «رده:مناطق مسکونی کردنشین» — all locational — so it
 * keeps its own province portals instead.
 */
export function hasSecondSubjectSignal(
  articleCats: string[], portal: string, title = '',
): { ok: boolean; via?: string } {
  // Cities, rivers, people, events — anything that is not an administrative unit — are in
  // scope on the region's own say-so and need nothing further.
  if (title && !ADMIN_UNIT_RE.test(title)) return { ok: true, via: 'not an administrative unit' };

  const stem = portal.replace(/[\u200c_]+/g, ' ').trim().replace(/ستان$/, '');
  for (const c of articleCats) {
    const norm = stripCat(c);
    if (!norm.includes(stem)) continue;
    // Purely locational containers are the claim we are trying to go beyond.
    if (ADMIN_UNIT_CAT_RE.test(c)) continue;
    if (/^(مناطق مسکونی|جغرافیای|شهرهای|روستاهای|دهستان‌های|مکان‌های)/.test(norm)) continue;
    // «کردستان ایران» / «کردستان عراق» — the region subdivided by country, still locational.
    if (new RegExp(`^${stem}(ستان)?\\s`).test(norm)) continue;
    if (norm === portal) continue;
    return { ok: true, via: c };
  }
  return { ok: false };
}

/**
 * Candidate ns-0 articles for one portal: direct members of «رده:‹portal›», plus
 * members of its immediate subcategories that pass BOTH filters — not a container
 * KIND (`isContainerCategory`) and the subcategory's own name actually mentions the
 * portal (`nameMentionsPortal`). No deeper descent. See the module header for why
 * both filters are needed; either alone left a real false positive uncaught in the
 * live trial.
 */
export async function portalCandidates(bot: Bot, portal: string): Promise<PortalCandidate[]> {
  const cat = `رده:${portal}`;
  const out = new Map<string, string>(); // title -> provenance (first wins)

  const top = await listCategoryMembers(bot, cat);
  for (const m of top) if (m.ns === 0) out.set(m.title, cat);

  const subcats = top.filter(m =>
    m.ns === 14 && !isContainerCategory(m.title) && nameMentionsPortal(m.title, portal));
  for (const sc of subcats) {
    const members = await listCategoryMembers(bot, sc.title);
    for (const m of members) {
      if (m.ns !== 0) continue;
      if (!out.has(m.title)) out.set(m.title, sc.title);
    }
  }

  const region = isRegionPortal(top);
  return [...out].map(([title, from]) => ({ title, from, region }));
}
