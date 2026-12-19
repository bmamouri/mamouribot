/**
 * Regenerate `src/tasks/task-18/data/countries-fa.json` — the country-level place names
 * task 18's third scope filter counts as rival countries (`peersOnAxis`).
 *
 * Vendored rather than queried in the candidate path: the list changes a few times a
 * decade, and a SPARQL call per run would be a new failure mode for no benefit.
 *
 *   npx tsx tools/refresh-countries.mts
 *
 * P31 values: Q3624078 sovereign state, Q3336843 country of the United Kingdom (انگلستان،
 * اسکاتلند، ولز، ایرلند شمالی — all four are portals with subject categories), Q1763527
 * constituent country. Q3024240 (historical country) is deliberately NOT included: a
 * historical polity on a locative axis is not a rival country for this purpose.
 */
import { writeFileSync } from 'fs';

const QUERY = `
SELECT DISTINCT ?fa WHERE {
  VALUES ?t { wd:Q3624078 wd:Q3336843 wd:Q1763527 }
  ?c wdt:P31 ?t .
  ?c rdfs:label ?fa . FILTER(LANG(?fa)="fa")
}
`;

const UA = 'Mamouri-tools/1.0 (https://fa.wikipedia.org/wiki/User:Mamouri)';
const OUT = 'src/tasks/task-18/data/countries-fa.json';

const url = 'https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(QUERY);
const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/sparql-results+json' } });
if (!res.ok) throw new Error(`SPARQL ${res.status} ${res.statusText}`);
const data = await res.json() as { results: { bindings: Array<{ fa: { value: string } }> } };

const names = [...new Set(data.results.bindings.map(b => b.fa.value.trim()))]
  .filter(n => n.length > 1)
  .sort((a, b) => a.localeCompare(b, 'fa'));

// A sanity floor: the list has been ~208 for years. A sudden collapse means the query or
// the endpoint changed, and silently writing 3 countries would quietly disable the filter.
if (names.length < 150) throw new Error(`only ${names.length} countries returned — refusing to write`);

writeFileSync(OUT, JSON.stringify({
  _source: 'Wikidata SPARQL: P31 = Q3624078 (sovereign state) / Q3336843 (country of the UK) / Q1763527 (constituent country), fa labels. Regenerated with tools/refresh-countries.mts',
  _generated: new Date().toISOString().slice(0, 10),
  names,
}, null, 1) + '\n', 'utf8');

console.log(`${OUT}: ${names.length} country names`);
