import { Bot } from './src/core.js';
import { portalCandidates, spansTooManyPeers } from './src/tasks/task-18/portal-scope.js';

const bot: any = new Bot({ live: false, delayMs: 5, maxlag: 5 } as any);

async function catsFor(titles: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    let cont: any = {};
    for (;;) {
      const r = await bot.apiGet({
        action: 'query', titles: batch.join('|'), prop: 'categories',
        cllimit: 'max', clshow: '!hidden', ...cont,
      });
      for (const p of r.query?.pages ?? []) {
        const prev = out.get(p.title) ?? [];
        out.set(p.title, prev.concat((p.categories ?? []).map((c: any) => c.title)));
      }
      if (!r.continue) break;
      cont = r.continue;
    }
  }
  return out;
}

for (const portal of process.argv.slice(2)) {
  const cands = await portalCandidates(bot, portal);
  const cats = await catsFor(cands.map(c => c.title));
  const blocked: string[] = [];
  for (const c of cands) {
    const s = spansTooManyPeers(cats.get(c.title) ?? [], c.from, portal);
    if (s.blocked) blocked.push(`${c.title}  [${s.axis} ×${s.peers.length}: ${s.peers.join('، ')}]`);
  }
  const pct = ((blocked.length / Math.max(cands.length, 1)) * 100).toFixed(1);
  console.log(`\n=== ${portal}: ${cands.length} candidates, ${blocked.length} newly refused (${pct}%)`);
  for (const b of blocked) console.log('    ✗ ' + b);
}
