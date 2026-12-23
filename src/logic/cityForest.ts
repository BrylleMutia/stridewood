import type { Bounds } from '../state/gameLogic';
import { project } from '../components/items/iso';
import { FRONT_ROOM, TILE } from './cityGeometry';

/**
 * The pine forest around a city's lawn: the town is a clearing in it. Pure
 * functions, in the CityMap drawing's units (see cityGeometry).
 *
 * The whole forest is painted **under** the lawn as one layer (stamped copies of one
 * tree, see forestSheet), so it never needs sorting against the buildings: the lawn covers
 * the trees behind it, and trees in front are kept shorter than their distance to its edge.
 */

/** Lots left open around the lawn. */
export const FOREST_GAP = 2;
/** How many lots deep the forest is; past it there is only mist. */
export const FOREST_DEPTH = 19;
/** Lots from the lawn at which the trees turn paler: near, middle, far, and nearly mist. */
const PALER_AT = [6, 10, 14.5] as const;
/** Natural height of a pine, and its half width as a share of it (all trees are one drawing, resized). */
const HEIGHT = [10, 17] as const;
export const PINE_HALF = 0.28;
/** A front tree cut down below this isn't worth drawing. */
const SHORTEST = 5;
const TIERS = 3;

/** 0 near, 1 middle, 2 far, 3 the last trees before the mist. */
export type ForestShade = 0 | 1 | 2 | 3;

export interface ForestTree {
  /** The lot it stands on. */
  lx: number;
  ly: number;
  /** Its foot in the drawing. */
  x: number;
  y: number;
  h: number;
  shade: ForestShade;
}

/** 0..1 from a lot's own coordinates, so a tree is where it is whatever the lawn does. */
function hash(x: number, y: number, salt: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(salt, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h = Math.imul(h ^ (h >>> 16), 1597334677);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** One lot in four or so. */
function hasTree(x: number, y: number): boolean {
  const own = hash(x, y, 1);
  return own > hash(x - 1, y, 1) && own > hash(x + 1, y, 1) && own > hash(x, y - 1, 1);
}

/** Lots between a lot and a rectangle of lots, rounded at the corners (0 = on it, 1 = touching). */
function distance(r: Bounds, x: number, y: number): number {
  const dx = Math.max(r.x - x, x - (r.x + r.w - 1), 0);
  const dy = Math.max(r.y - y, y - (r.y + r.h - 1), 0);
  return Math.hypot(dx, dy);
}

/** The slice of a lawn under a vertical line of the drawing: its back and front edge, or null beside it. */
function lawnAt(r: Bounds, sx: number): { back: number; front: number } | null {
  const s = sx / Math.sqrt(3);
  const back = Math.max(r.x * TILE - s, r.y * TILE + s);
  const front = Math.min((r.x + r.w) * TILE - s, (r.y + r.h) * TILE + s);
  return front > back ? { back, front } : null;
}

/** How tall a tree standing at (x, y) may be without reaching over the lawn. */
function roomAbove(r: Bounds, x: number, y: number, half: number): number {
  let room = Infinity;
  for (const dx of [-half, -half / 2, 0, half / 2, half]) {
    const lawn = lawnAt(r, x + dx);
    if (lawn && y > lawn.back) room = Math.min(room, y - lawn.front - FRONT_ROOM);
  }
  return room;
}

/** The trees around `cleared` (the lawn first, then any strips on sale), back to front. */
export function forestTrees(cleared: readonly Bounds[]): ForestTree[] {
  const lawn = cleared[0];
  const out: ForestTree[] = [];
  for (let ly = lawn.y - FOREST_DEPTH; ly < lawn.y + lawn.h + FOREST_DEPTH; ly++) {
    for (let lx = lawn.x - FOREST_DEPTH; lx < lawn.x + lawn.w + FOREST_DEPTH; lx++) {
      if (!hasTree(lx, ly)) continue;
      const d = distance(lawn, lx, ly);
      // A ragged edge instead of a line of last trees.
      if (d > FOREST_DEPTH * (0.75 + 0.25 * hash(lx, ly, 5))) continue;
      if (cleared.some((r) => distance(r, lx, ly) <= FOREST_GAP)) continue;
      const natural = HEIGHT[0] + (HEIGHT[1] - HEIGHT[0]) * hash(lx, ly, 2);
      const [x, y] = project((lx + 0.25 + hash(lx, ly, 3) / 2) * TILE, (ly + 0.25 + hash(lx, ly, 4) / 2) * TILE, 0);
      const h = Math.min(natural, ...cleared.map((r) => roomAbove(r, x, y, natural * PINE_HALF)));
      if (h < SHORTEST) continue;
      out.push({
        lx,
        ly,
        x,
        y,
        h,
        shade: d < PALER_AT[0] ? 0 : d < PALER_AT[1] ? 1 : d < PALER_AT[2] ? 2 : 3,
      });
    }
  }
  return out.sort((a, b) => a.y - b.y);
}

/** Three skirts of branches on a rounded foot; `whole` = the full tree, else only the half turned away from the light. */
export function pinePath(x: number, y: number, h: number, whole: boolean): string {
  const half = h * PINE_HALF;
  const top = y - h;
  const right: string[] = [];
  const left: string[] = [];
  for (let i = 1; i <= TIERS; i++) {
    const at = top + (h * i) / TIERS;
    const w = half * (0.4 + (0.6 * i) / TIERS);
    right.push(point(x + w, at));
    left.unshift(point(x - w, at));
    if (i === TIERS) break;
    const tuck = at - h * 0.05;
    right.push(point(x + w * 0.45, tuck));
    left.unshift(point(x - w * 0.45, tuck));
  }
  const start = `M${point(x, top)} L${right.join(' L')} `;
  if (!whole) return `${start}Q${point(x + half / 2, y + half * 0.35)} ${point(x, y + half * 0.35)} Z `;
  return `${start}Q${point(x, y + half * 0.7)} ${left.join(' L')} Z `;
}

/**
 * The lawn's outline grown by `lots`, with round corners. The map lays two tints of it
 * under the trees as the forest floor, and a pale one around the lawn as the clearing.
 */
export function floorPath({ x, y, w, h }: Bounds, lots: number): string {
  const at = (px: number, py: number) => point(...project(px * TILE, py * TILE, 0));
  const [l, t, r, b, c] = [x - lots, y - lots, x + w + lots, y + h + lots, Math.min(lots, w / 2, h / 2) * 1.6];
  return (
    `M${at(l + c, t)} L${at(r - c, t)} Q${at(r, t)} ${at(r, t + c)} L${at(r, b - c)} Q${at(r, b)} ${at(r - c, b)} ` +
    `L${at(l + c, b)} Q${at(l, b)} ${at(l, b - c)} L${at(l, t + c)} Q${at(l, t)} ${at(l + c, t)} Z`
  );
}

const point = (x: number, y: number) => `${x.toFixed(2)} ${y.toFixed(2)}`;
