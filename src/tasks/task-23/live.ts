/**
 * وظیفهٔ ۲۳ — live reads. The replica lags by minutes to hours; every decision that
 * leads to a write is re-checked here against the API first.
 */
import { EN_API, type Bot } from '../../core.js';
import { linkRe } from '../task-12/detect.js';
import { canonicalTitle } from './normalise.js';

const chunks = <T>(xs: T[], n = 50): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
};

export interface PageInfo {
  title: string; exists: boolean; redirect: boolean; dab: boolean;
  en: string | null; item: string | null;
}

/** exists / redirect / disambiguation / en langlink / item, for up to any number of titles. */
export async function pageInfo(bot: Bot, titles: string[], api?: string): Promise<Map<string, PageInfo>> {
  const out = new Map<string, PageInfo>();
  for (const batch of chunks([...new Set(titles)])) {
    const p: Record<string, string> = {
      action: 'query', titles: batch.join('|'), prop: 'info|pageprops|langlinks',
      ppprop: 'disambiguation|wikibase_item', lllang: 'en', lllimit: 'max',
    };
    const d: any = api ? await bot.apiGetOn(api, p) : await bot.apiGet(p);
    const alias = new Map<string, string>();
    for (const n of d.query?.normalized ?? []) alias.set(n.to, n.from);
    for (const pg of d.query?.pages ?? []) {
      const info: PageInfo = {
        title: pg.title, exists: !pg.missing && !pg.invalid, redirect: !!pg.redirect,
        dab: pg.pageprops?.disambiguation !== undefined,
        en: pg.langlinks?.[0]?.title ?? null, item: pg.pageprops?.wikibase_item ?? null,
      };
      out.set(pg.title, info);
      const from = alias.get(pg.title);
      if (from) out.set(from, info);
    }
  }
  return out;
}

/** Wikitext of many pages, 50 at a time. Missing pages are absent from the map. */
export async function texts(bot: Bot, titles: string[], api?: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const batch of chunks([...new Set(titles)])) {
    const p = { action: 'query', titles: batch.join('|'), prop: 'revisions', rvprop: 'content', rvslots: 'main' };
    const d: any = api ? await bot.apiGetOn(api, p) : await bot.apiGet(p);
    const alias = new Map<string, string>();
    for (const n of d.query?.normalized ?? []) alias.set(n.to, n.from);
    for (const pg of d.query?.pages ?? []) {
      const c = pg.revisions?.[0]?.slots?.main?.content;
      if (typeof c !== 'string') continue;
      out.set(pg.title, c);
      const from = alias.get(pg.title);
      if (from) out.set(from, c);
    }
  }
  return out;
}

/**
 * Articles whose link to `title` COUNTS by «ویکی‌پدیا:صفحه‌های بن‌بست و یتیم»: ns0,
 * not a redirect, not a disambiguation page, not the page itself — directly or through
 * one of its redirects. Returns at most `cap` of them (we only ever need to know whether
 * there are any, and which few, for the hatnote check).
 */
export async function countingLinks(bot: Bot, title: string, cap = 20): Promise<{ sources: string[]; redirects: string[] }> {
  const direct: string[] = [];
  const redirects: string[] = [];
  let cont: Record<string, string> = {};
  for (let guard = 0; guard < 20; guard++) {
    const d: any = await bot.apiGet({
      action: 'query', titles: title, prop: 'linkshere', lhprop: 'title|redirect',
      lhnamespace: '0', lhlimit: 'max', ...cont,
    });
    for (const l of d.query?.pages?.[0]?.linkshere ?? []) (l.redirect ? redirects : direct).push(l.title);
    if (!d.continue || direct.length >= cap * 3) break;
    cont = d.continue;
  }
  // Redirects to the page are found by prop=redirects, not by linkshere (a redirect is
  // not a link); links TO a redirect count, as the policy page says.
  const r: any = await bot.apiGet({ action: 'query', titles: title, prop: 'redirects', rdnamespace: '0', rdlimit: 'max' });
  for (const x of r.query?.pages?.[0]?.redirects ?? []) redirects.push(x.title);
  for (const rd of [...new Set(redirects)].slice(0, 30)) {
    const d: any = await bot.apiGet({
      action: 'query', titles: rd, prop: 'linkshere', lhprop: 'title|redirect',
      lhnamespace: '0', lhshow: '!redirect', lhlimit: '100',
    });
    for (const l of d.query?.pages?.[0]?.linkshere ?? []) direct.push(l.title);
  }
  const cands = [...new Set(direct)].filter(s => s !== title);
  if (!cands.length) return { sources: [], redirects: [...new Set(redirects)] };
  const info = await pageInfo(bot, cands.slice(0, cap * 3));
  const sources = cands.filter(s => { const i = info.get(s); return i && i.exists && !i.redirect && !i.dab; });
  return { sources: sources.slice(0, cap), redirects: [...new Set(redirects)] };
}

/** Template names (no prefix) and all their redirects, canonical. */
export async function templateAliases(bot: Bot, names: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (const batch of chunks(names.map(n => `الگو:${n}`))) {
    const d: any = await bot.apiGet({ action: 'query', titles: batch.join('|'), prop: 'redirects', rdlimit: 'max', redirects: '1' });
    for (const pg of d.query?.pages ?? []) {
      out.add(canonicalTitle(pg.title.replace(/^الگو:/, '')));
      for (const r of pg.redirects ?? []) out.add(canonicalTitle(r.title.replace(/^الگو:/, '')));
    }
  }
  return out;
}

/** Members of a template category (no prefix), for the hatnote list. */
export async function categoryTemplates(bot: Bot, cat: string): Promise<string[]> {
  const d: any = await bot.apiGet({ action: 'query', list: 'categorymembers', cmtitle: cat, cmnamespace: '10', cmlimit: 'max' });
  return (d.query?.categorymembers ?? []).map((m: any) => m.title.replace(/^الگو:/, ''))
    .filter((n: string) => !/\/(?:تمرین|آزمایشی|توضیحات|sandbox|doc)$/.test(n));
}

/**
 * Whether the link from `sourceText` to the page (any of `names`) is ONLY in a hatnote.
 *
 *   a `[[name…]]` outside every hatnote call   → no, it is a real link
 *   else a hatnote call mentions the name      → yes, hatnote only
 *   else                                       → no: the link comes through some other
 *                                                template (a navbox, an infobox), which counts
 */
export function hatnoteOnly(sourceText: string, names: Set<string>, hatnotes: Set<string>): boolean {
  const calls: [number, number, string][] = [];
  let depth = 0, start = -1;
  for (let i = 0; i < sourceText.length - 1; i++) {
    const two = sourceText[i] + sourceText[i + 1];
    if (two === '{{') { if (!depth) start = i; depth++; i++; }
    else if (two === '}}' && depth) {
      depth--; i++;
      if (!depth) {
        const body = sourceText.slice(start + 2, i - 1);
        const n = canonicalTitle(body.split(/[|}]/)[0].replace(/^(?:الگو|Template)\s*:/i, ''));
        calls.push([start, i + 1, n]);
      }
    }
  }
  const hat = calls.filter(c => hatnotes.has(c[2]));
  const inHat = (at: number) => hat.some(([s, e]) => s <= at && at < e);
  for (const m of sourceText.matchAll(linkRe())) {
    const t = canonicalTitle(m[1].replace(/#.*$/, ''));
    if (names.has(t) && !inHat(m.index!)) return false;
  }
  return hat.some(([s, e]) => [...names].some(n => sourceText.slice(s, e).replace(/_/g, ' ').includes(n)));
}

/** Content red links in rendered HTML (task ۱۲'s rule: navbar talk links are furniture). */
export function contentRedLinks(html: string): string[] {
  return [...html.matchAll(/<a href="\/w\/index\.php\?title=([^"&]+)[^"]*" class="new"/g)]
    .map(m => m[1]).filter(r => !r.startsWith('%D8%A8%D8%AD%D8%AB'));
}

/** Render a page's current text, or the given text under its title. */
export async function render(bot: Bot, title: string, text?: string): Promise<{ html: string; links: Set<string> }> {
  const p: Record<string, string> = { action: 'parse', prop: 'text|links', disablelimitreport: '1' };
  const r: any = text === undefined
    ? await bot.apiGet({ ...p, page: title })
    : await bot.apiPost({ ...p, title, text, contentmodel: 'wikitext' });
  const links = new Set<string>(
    (r.parse?.links ?? []).filter((l: any) => l.ns === 0 && l.exists).map((l: any) => canonicalTitle(l.title)));
  return { html: r.parse?.text ?? '', links };
}

/** On en: does `article` transclude `template` (both en titles, template with prefix)? */
export async function enTranscludes(bot: Bot, pairs: { article: string; template: string }[]): Promise<Set<string>> {
  const yes = new Set<string>();
  const byTpl = new Map<string, string[]>();
  for (const p of pairs) byTpl.set(p.template, [...(byTpl.get(p.template) ?? []), p.article]);
  for (const [tpl, arts] of byTpl) {
    for (const batch of chunks(arts)) {
      const d: any = await bot.apiGetOn(EN_API, {
        action: 'query', titles: batch.join('|'), prop: 'templates', tltemplates: tpl, tllimit: 'max', redirects: '1',
      });
      const back = new Map<string, string>();
      for (const n of d.query?.normalized ?? []) back.set(n.to, n.from);
      for (const r of d.query?.redirects ?? []) back.set(r.to, back.get(r.from) ?? r.from);
      for (const pg of d.query?.pages ?? []) {
        if (!pg.templates?.length) continue;
        yes.add(`${back.get(pg.title) ?? pg.title}\n${tpl}`);
        yes.add(`${pg.title}\n${tpl}`);
      }
    }
  }
  return yes;
}

/** On en: which of `sources` link to `target` (directly or via a redirect to it)? */
export async function enLinksTo(bot: Bot, sources: string[], target: string): Promise<Set<string>> {
  const r: any = await bot.apiGetOn(EN_API, { action: 'query', titles: target, prop: 'redirects', rdlimit: 'max', redirects: '1' });
  const pg = r.query?.pages?.[0];
  if (!pg || pg.missing) return new Set();
  const names = [pg.title, ...(pg.redirects ?? []).map((x: any) => x.title)].slice(0, 50);
  const yes = new Set<string>();
  for (const batch of chunks(sources)) {
    const d: any = await bot.apiGetOn(EN_API, {
      action: 'query', titles: batch.join('|'), prop: 'links', pltitles: names.join('|'), pllimit: 'max',
    });
    for (const p of d.query?.pages ?? []) if (p.links?.length) yes.add(p.title);
  }
  return yes;
}

/** On en: articles (ns0) linking to `title`, following its redirects, up to `cap`. */
export async function enBacklinks(bot: Bot, title: string, cap = 100): Promise<string[]> {
  const d: any = await bot.apiGetOn(EN_API, {
    action: 'query', list: 'backlinks', bltitle: title, blnamespace: '0', bllimit: String(Math.min(cap, 500)), blredirect: '1',
  });
  const out: string[] = [];
  for (const b of d.query?.backlinks ?? []) {
    if (b.redirect) for (const x of b.redirlinks ?? []) out.push(x.title);
    else out.push(b.title);
  }
  return [...new Set(out)].filter(t => t !== title).slice(0, cap);
}

/** fa titles for en titles, through the en pages' own langlinks. */
export async function faOf(bot: Bot, enTitles: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const batch of chunks(enTitles)) {
    const d: any = await bot.apiGetOn(EN_API, {
      action: 'query', titles: batch.join('|'), prop: 'langlinks', lllang: 'fa', lllimit: 'max',
    });
    for (const p of d.query?.pages ?? []) if (p.langlinks?.[0]) out.set(p.title, p.langlinks[0].title);
  }
  return out;
}

/** Pages (ns0 and ns10) whose wikitext or templates link the red title `t`. */
export async function redLinkSources(bot: Bot, t: string, cap = 50): Promise<string[]> {
  const d: any = await bot.apiGet({ action: 'query', list: 'backlinks', bltitle: t, blnamespace: '0|10', bllimit: String(cap) });
  return (d.query?.backlinks ?? []).map((b: any) => b.title);
}
