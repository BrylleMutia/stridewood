import { cellsOf } from '../data/items';
import type { ItemId } from '../data/sets/types';
import { activeCityOf, available, fits, tileAt, type CityScope, type GameData } from '../state/gameLogic';

/**
 * Building from the inventory: the first tap on a lot shows the item's
 * footprint there, a second tap on the same lot builds it. Paths are laid as
 * a straight line: start, end, then a tap on the line builds it.
 */

export interface Lot {
  x: number;
  y: number;
}

/** What a tap on `lot` does with a building or prop picked while `shown` is its ghost. */
export function placeTap(shown: Lot | null, lot: Lot): 'show' | 'build' {
  return shown && sameLot(shown, lot) ? 'build' : 'show';
}

const sameLot = (a: Lot, b: Lot) => a.x === b.x && a.y === b.y;

/** A path line being laid: `start` from the first tap, `end` once another lot was tapped. */
export interface PathLine {
  start: Lot;
  end?: Lot;
}

/**
 * The lots from `start` to `end` in a straight row or column, start first. An
 * end off both axes snaps to the longer one (along x on a tie), so the line
 * keeps the start's row or column.
 */
export function lineLots(start: Lot, end: Lot): Lot[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const alongX = Math.abs(dx) >= Math.abs(dy);
  const step = Math.sign(alongX ? dx : dy);
  const n = Math.abs(alongX ? dx : dy);
  return Array.from({ length: n + 1 }, (_, i) =>
    alongX ? { x: start.x + i * step, y: start.y } : { x: start.x, y: start.y + i * step },
  );
}

/**
 * What a tap on `lot` does with a path picked while `shown` is up: begin a
 * line, set its end, build the start lot alone (tapped twice), or build the
 * line (any lot on it, taken ones too). A tap off a finished line begins anew.
 */
export function pathTap(shown: PathLine | null, lot: Lot): 'start' | 'end' | 'build-one' | 'build' {
  if (!shown) return 'start';
  if (!shown.end) return sameLot(shown.start, lot) ? 'build-one' : 'end';
  return lineLots(shown.start, shown.end).some((l) => sameLot(l, lot)) ? 'build' : 'start';
}

/** A ghost on the lawn: `build` lots are drawn green, `missing` ones red. */
export interface GhostPlan {
  build: Lot[];
  missing: Lot[];
}

type PlanScope = CityScope & Pick<GameData, 'collection' | 'placedElsewhere'>;

/**
 * Which lots of a path line get a tile: taken lots are skipped (neither
 * colour), then the free ones take the tiles on hand from the start on; the
 * free lots past them are missing.
 */
export function planLine(s: PlanScope, itemId: ItemId, line: PathLine): GhostPlan {
  const free = lineLots(line.start, line.end ?? line.start).filter((l) => fits(s, itemId, l.x, l.y));
  const left = available(s, itemId);
  return { build: free.slice(0, left), missing: free.slice(left) };
}

/** A building's ghost: every lot of its footprint, green when it fits there. */
export function planBuilding(s: CityScope, itemId: ItemId, at: Lot): GhostPlan {
  const lots = cellsOf(itemId).map(([dx, dy]) => ({ x: at.x + dx, y: at.y + dy }));
  return fits(s, itemId, at.x, at.y) ? { build: lots, missing: [] } : { build: [], missing: lots };
}

const tiles = (n: number) => (n === 1 ? '1 tile' : `${n} tiles`);

/** What the hint bubble (and the screen reader) says while a ghost is up. */
export function ghostHint(kind: 'path' | 'building', plan: GhostPlan, line: boolean): string {
  const n = plan.build.length;
  const total = n + plan.missing.length;
  if (kind === 'building') return total > 0 && n === total ? 'Tap again to build' : 'Doesn’t fit here. Tap another lot';
  if (total === 0) return line ? 'Every lot on this line is taken. Tap another lot' : 'That lot is taken. Tap another lot';
  if (n === 0) return 'No tiles left to lay';
  if (!line) return 'Tap again for one tile, or tap where the path ends';
  return n === total ? `Tap the path to build ${tiles(n)}` : `${n} of ${tiles(total)} on hand. Tap the path to build them`;
}

export interface Built {
  cityId: string | null;
  itemId: ItemId;
  /** Anchors of what was built: one for a building, every tile of a path line. */
  lots: Lot[];
}

/** The built lots Undo still means: same city on screen, same item still on the lot. */
export function undoLots(s: Pick<GameData, 'city' | 'cities' | 'activeCityId'>, built: Built): Lot[] {
  if (activeCityOf(s) !== built.cityId) return [];
  return built.lots.filter((l) => tileAt(s, l.x, l.y)?.itemId === built.itemId);
}

/**
 * The camera pan (one axis) that keeps the content under `at` still while the
 * zoom goes from `from` to `to`. The camera scales around the view's middle
 * (`extent / 2`), then pans. Pan and zoom must run the same spring: the point
 * then stays put during the move too, not only at its end.
 */
export function panToKeep(at: number, extent: number, pan: number, from: number, to: number): number {
  const fromMiddle = at - extent / 2;
  return fromMiddle - (to / from) * (fromMiddle - pan);
}
