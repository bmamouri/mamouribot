/**
 * Stall watchdog: a run that logs nothing for too long says what it is waiting on and exits.
 *
 * A dry run of وظیفهٔ ۲۳ (۹ دسامبر ۲۰۲۶) sat for six hours at 0% CPU with one closed socket
 * and no log line. Every fetch already has a 60s timeout, so the wait was somewhere else (a
 * queue, a long sleep), and nothing in the process could say where. The run only looked
 * alive. This makes silence an error with a diagnosis attached, which matters most for the
 * trial under the operator's own account and for unattended Toolforge jobs.
 *
 * `WATCHDOG_MIN` sets the silence limit in minutes (default 15; 0 disables). Writes are
 * paced at most a few minutes apart, so a healthy run never gets near it.
 */

interface Pending { what: string; since: number; until?: number }

let lastActivity = Date.now();
let seq = 0;
const pending = new Map<number, Pending>();
const probes: (() => string)[] = [];

/**
 * Something is about to wait; returns the token to pass to `done`. `ownLimitMs` is for a
 * wait that already has its own, longer timeout (a replica query may run ten minutes):
 * silence is not a stall while such a wait is still inside its own limit.
 */
export function waiting(what: string, ownLimitMs?: number): number {
  const id = ++seq;
  pending.set(id, { what, since: Date.now(), until: ownLimitMs ? Date.now() + ownLimitMs : undefined });
  return id;
}
export function done(id: number) { pending.delete(id); lastActivity = Date.now(); }

/** Extra state to print on a stall (queue depths and the like). */
export function probe(f: () => string) { probes.push(f); }

let started = false;
export function startWatchdog() {
  if (started) return;
  started = true;
  const limitMs = Number(process.env.WATCHDOG_MIN ?? 15) * 60_000;
  if (!(limitMs > 0)) return;
  for (const k of ['log', 'error', 'warn'] as const) {
    const orig = console[k].bind(console);
    console[k] = (...a: unknown[]) => { lastActivity = Date.now(); orig(...a); };
  }
  const timer = setInterval(() => {
    const quiet = Date.now() - lastActivity;
    if (quiet < limitMs) return;
    const now = Date.now();
    if ([...pending.values()].some(p => p.until !== undefined && p.until > now)) return;
    const lines = [...pending.values()]
      .sort((a, b) => a.since - b.since)
      .slice(0, 20)
      .map(p => `    ${Math.round((now - p.since) / 1000)}s  ${p.what}`);
    process.stderr.write(
      `\n✗ ایست: ${Math.round(quiet / 60_000)} دقیقه بی‌فعالیت — اجرا متوقف شد\n`
      + `  در انتظار (${pending.size}):\n${lines.join('\n') || '    (هیچ درخواستی باز نیست)'}\n`
      + probes.map(f => { try { return `  ${f()}`; } catch { return ''; } }).join('\n') + '\n');
    process.exit(3);
  }, 30_000);
  timer.unref();
}
