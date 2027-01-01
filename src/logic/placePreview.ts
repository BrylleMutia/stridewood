import { cellsOf, getItem } from '../data/items';
import type { ItemId } from '../data/sets/types';
import { activeCityOf, available, fits, placeItems, tileAt, type Bounds, type CityScope, type GameData, type Placed } from '../state/gameLogic';
import { lotKey } from './cityGeometry';

/**
 * Building from the inventory: the first tap on a lot shows the item's
 * footprint there, a second tap on the same lot builds it. Paths are laid as
 * a straight line: start, end, then a tap on the line builds it.
 */

export interface Lot {
  x: number;
  y: number;
}

/**
 * What a tap on `lot` does with a building or prop picked while `shown` is its ghost. The map
 * reports a tap anywhere on the ghost (walls and roof too) as its anchor.
 */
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

/**
 * What a tap on `lot` does while a line of tiles is marked to put away: give up (the start), set
 * or move its end, or put the line away (any other lot on it). The start wins over the line.
 */
export function markTap({ start, end }: PathLine, lot: Lot): 'cancel' | 'end' | 'putAway' {
  if (sameLot(start, lot)) return 'cancel';
  return end && lineLots(start, end).some((l) => sameLot(l, lot)) ? 'putAway' : 'end';
}

/** The path tiles standing on a line, of any type. Everything else on it is left out. */
export function tilesOnLine(s: Pick<GameData, 'city'>, { start, end }: PathLine): Placed[] {
  return lineLots(start, end ?? start).flatMap(({ x, y }) => {
    const tile = tileAt(s, x, y);
    return tile && getItem(tile.itemId)?.kind === 'path' ? [tile] : [];
  });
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

/**
 * Is a tap at plan point (X, Y) on a box standing on the lawn: its walls, its roof or the
 * ground under it? Lifting the tap by z moves it +z on both plan axes, so the box is hit
 * when some height up to its own puts the point inside its footprint.
 */
export function hitsBox(
  X: number,
  Y: number,
  box: { x0: number; y0: number; x1: number; y1: number; height: number },
): boolean {
  'worklet';
  const lo = Math.max(0, box.x0 - X, box.y0 - Y);
  const hi = Math.min(box.height, box.x1 - X, box.y1 - Y);
  return lo <= hi;
}

/** Holding the ghost this long picks it up. */
export const HOLD_MS = 600;
/**
 * The ring that shows how long to hold waits this long, so a quick tap never flashes it. From
 * here on it's a hold: letting go early does nothing, where a tap would build.
 */
export const RING_DELAY_MS = 200;

/** The anchor (`lotKey`) covering each taken lot, for worklets that can't call `fits`. */
export function lotOwners(placed: readonly Placed[]): Record<number, number> {
  const owners: Record<number, number> = {};
  for (const p of placed) {
    for (const [dx, dy] of cellsOf(p.itemId)) owners[lotKey(p.x + dx, p.y + dy)] = lotKey(p.x, p.y);
  }
  return owners;
}

/**
 * `fits` for the UI thread, while a footprint (flat [dx, dy, dx, dy, …]) is dragged with its
 * anchor on (ax, ay): 'off' the lawn, on a 'taken' lot, or 'free'. `moving` is the anchor of
 * the object being dragged, whose own lots don't count.
 */
export function landing(
  cells: readonly number[],
  ax: number,
  ay: number,
  lawn: Bounds,
  owners: Record<number, number>,
  moving = -1,
): 'free' | 'taken' | 'off' {
  'worklet';
  let free = true;
  for (let i = 0; i < cells.length; i += 2) {
    const x = ax + cells[i];
    const y = ay + cells[i + 1];
    if (x < lawn.x || y < lawn.y || x >= lawn.x + lawn.w || y >= lawn.y + lawn.h) return 'off';
    const owner = owners[lotKey(x, y)];
    if (owner !== undefined && owner !== moving) free = false;
  }
  return free ? 'free' : 'taken';
}

/** Room between the ghost and its buttons, and between those and the hint or the detail card (dp). */
const BUTTON_GAP = 8;

/** What the map's own controls cover: the zoom column on the right, and a hint with one line on top. */
const CONTROLS = { left: 12, top: 56, right: 72 };

interface Edge {
  x: number;
  y: number;
}

/**
 * The part of the map view where the ghost's buttons can be reached. `coverTop` and `coverBottom`
 * are how much the hint and the detail card cover there. The hint is as tall as its text needs, so
 * on a short map with large text less than a button's height can be left.
 */
export function buttonArea(map: { w: number; h: number }, coverTop: number, coverBottom: number) {
  'worklet';
  return {
    left: CONTROLS.left,
    top: Math.max(CONTROLS.top, coverTop + BUTTON_GAP),
    right: map.w - CONTROLS.right,
    bottom: map.h - coverBottom - BUTTON_GAP,
  };
}

/**
 * Top left corner of the ghost's buttons in the map view: centred above it (`above` is the
 * middle of its top edge), or below it when there's no room on top. Kept inside `free`
 * (see `buttonArea`), so they can always be reached.
 */
export function buttonSpot(
  above: Edge,
  below: Edge,
  size: { w: number; h: number },
  free: { left: number; top: number; right: number; bottom: number },
): Edge {
  'worklet';
  const up = above.y - BUTTON_GAP - size.h;
  const down = below.y + BUTTON_GAP;
  const flip = up < free.top && down >= free.top && down + size.h <= free.bottom;
  const at = flip ? { x: below.x, y: down } : { x: above.x, y: up };
  return {
    x: Math.max(free.left, Math.min(free.right - size.w, at.x - size.w / 2)),
    y: Math.max(free.top, Math.min(free.bottom - size.h, at.y)),
  };
}

/** What the confirm button reads out. */
export function confirmLabel(name: string, kind: 'path' | 'building', plan: GhostPlan): string {
  const n = plan.build.length;
  return kind === 'path' && n > 1 ? `Build ${n} ${name} tiles` : `Build ${name} here`;
}

export const tiles = (n: number) => (n === 1 ? '1 tile' : `${n} tiles`);

/** What the hint bubble (and the screen reader) says while a ghost is up. */
export function ghostHint(kind: 'path' | 'building', plan: GhostPlan, line: boolean): string {
  const n = plan.build.length;
  const total = n + plan.missing.length;
  if (kind === 'building') return total > 0 && n === total ? 'Tap again to build, or hold to move' : 'Doesn’t fit here. Tap another lot';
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

/** A line of tiles that was put away. They can be of different types. */
export interface TakenUp {
  cityId: string | null;
  tiles: Placed[];
}

/**
 * What Undo can still put back, per item: only in the same city, on lots that are still free and
 * while there are copies left.
 */
export function tilesToPutBack(s: GameData, taken: TakenUp): { itemId: ItemId; lots: Lot[] }[] {
  if (activeCityOf(s) !== taken.cityId) return [];
  return [...new Set(taken.tiles.map((t) => t.itemId))]
    .map((itemId) => ({ itemId, lots: placeItems(s, itemId, taken.tiles.filter((t) => t.itemId === itemId)).placed }))
    .filter(({ lots }) => lots.length > 0);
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
