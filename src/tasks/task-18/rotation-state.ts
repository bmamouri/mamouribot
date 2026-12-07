/**
 * وظیفهٔ ۱۸'s own persisted state: which portals are up next, and where each
 * portal's candidate screening left off.
 *
 * Deliberately NOT core.ts's per-task checkpoint (`done`/`deferred`/`clean`): that
 * checkpoint parks a TITLE permanently once seen, which is wrong here — the same
 * article can be a genuine candidate for portal A this round and portal B five
 * rounds later, and parking it after round one would hide it from every later
 * portal forever. See `BUILDING-A-TASK.md`'s `ignoreCheckpoint`, which this task
 * sets for exactly that reason; `portal-links.ts` tracks its own idempotency
 * instead, via `hasPortal()` re-checked at screen time and at write time.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname } from 'path';

export interface RotationState {
  /** index into the (freshly re-derived, alphabetically sorted) portal list */
  pointer: number;
  /** portal name -> index into its OWN candidate list to resume screening from */
  cursors: Record<string, number>;
}

const STATE_DIR = () => `${process.env.BOT_STATE_DIR ?? '.state'}/task-18`;
const ROTATION_PATH = () => `${STATE_DIR()}/rotation.json`;

export function loadRotation(): RotationState {
  const p = ROTATION_PATH();
  if (!existsSync(p)) return { pointer: 0, cursors: {} };
  try {
    const raw = JSON.parse(readFileSync(p, 'utf8'));
    return {
      pointer: Number.isFinite(raw.pointer) ? raw.pointer : 0,
      cursors: typeof raw.cursors === 'object' && raw.cursors ? raw.cursors : {},
    };
  } catch {
    return { pointer: 0, cursors: {} }; // a corrupt file must not crash a continuous task
  }
}

export function saveRotation(s: RotationState) {
  mkdirSync(dirname(ROTATION_PATH()), { recursive: true });
  writeFileSync(ROTATION_PATH(), JSON.stringify(s, null, 1));
}

/**
 * The portals in rotation order, starting at `pointer` and wrapping once around the list,
 * each with its index so the caller can persist exactly where it stopped.
 *
 * The pointer used to jump `count` portals ahead before any work, while the `--limit` cap
 * usually ran out inside the first one or two of them. The rest were never screened, and
 * because the list length (180) was a multiple of the step (6), the SAME portals fell in
 * the skipped slots on every lap: 105 of 180 portals were never visited at all. The caller
 * now advances the pointer only past a portal whose slice it actually finished.
 */
export function rotationOrder(portals: string[], pointer: number): { index: number; portal: string }[] {
  if (!portals.length) return [];
  const start = ((pointer % portals.length) + portals.length) % portals.length;
  return Array.from({ length: portals.length }, (_, i) => {
    const index = (start + i) % portals.length;
    return { index, portal: portals[index] };
  });
}

/**
 * Slice `items` starting at `cursor`, wrapping around, up to `maxScan` items —
 * so a large portal's tail is eventually reached instead of only ever screening
 * the same alphabetically-first candidates every visit.
 */
export function sliceFromCursor<T>(items: T[], cursor: number, maxScan: number): { slice: T[]; nextCursor: number } {
  if (!items.length) return { slice: [], nextCursor: 0 };
  const start = ((cursor % items.length) + items.length) % items.length;
  const n = Math.min(maxScan, items.length);
  const slice = Array.from({ length: n }, (_, i) => items[(start + i) % items.length]);
  const nextCursor = (start + n) % items.length;
  return { slice, nextCursor };
}
