import { cellsOf, getItem } from '../data/items';
import type { Placed } from '../state/gameLogic';
import { COS30, lotKey, TILE } from './cityGeometry';
import type { Rect } from './depthOrder';
import { pauseAt, stepAt, steppedOut, walkerAt, type Route, type Walker, type WalkerPose } from './residents';

/**
 * The beavers on the City tab's map: where in the drawing order each one is, how it carries
 * on when the town changes, and which picture of it shows. Which beavers are out and where
 * they walk is in residents.ts.
 */

/** Steps of the walk drawn for each direction: left foot, feet together, right foot. */
export const STRIDES = 3;
/** The directions a beaver can face, in the order of `DX`/`DY` in residents.ts: north, east, south, west. */
export const FACINGS = 4;
/** The picture of a beaver standing still and looking at the player, after all the walking ones. */
export const STANDING = FACINGS * STRIDES;
/** The heart over a beaver that moves in. */
export const HEART = STANDING + 1;
/** The strides in walking order, and how many of them a beaver takes to cross one lot. */
const GAIT = [0, 1, 2, 1];
const PER_LOT = 16;

/** How close to a border a beaver stands on both lots, in lots. */
const REACH = 0.3;

/**
 * A place in the drawing order: the middle of a lot, or its border with the lot to the east or
 * south. Someone crossing a border stands on both lots, so only the two together are in front of
 * and behind the right buildings. Borders a beaver doesn't cross stay further away than `REACH`
 * (`LANE` in residents.ts).
 */
export function spotAt(x: number, y: number): number {
  'worklet';
  const [lx, ly] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [x - lx, y - ly];
  // A tight turn passes near two borders: the nearer one counts.
  const toX = Math.min(fx, 1 - fx);
  const toY = Math.min(fy, 1 - fy);
  if (Math.min(toX, toY) > REACH) return lotKey(lx, ly) * 3;
  return toX < toY ? lotKey(fx < 0.5 ? lx - 1 : lx, ly) * 3 + 1 : lotKey(lx, fy < 0.5 ? ly - 1 : ly) * 3 + 2;
}

const NONE: ReadonlySet<number> = new Set();

/** Every spot these routes pass, with the lots it covers. None that reaches into a `taken` lot. */
export function spotsOf(routes: readonly Route[], taken = NONE): Map<number, Rect> {
  const spots = new Map<number, Rect>();
  const add = (kind: number, x: number, y: number) => {
    const [w, d] = [kind === 1 ? 2 : 1, kind === 2 ? 2 : 1];
    if (taken.has(lotKey(x, y)) || taken.has(lotKey(x + w - 1, y + d - 1))) return;
    spots.set(lotKey(x, y) * 3 + kind, { x, y, w, d });
  };
  for (const { lots, outs } of routes) {
    for (let i = 0; i < lots.length; i += 2) {
      const [x, y] = [lots[i], lots[i + 1]];
      add(0, x, y);
      const out = outs[i / 2];
      if (out === 0) add(2, x, y - 1);
      if (out === 1) add(1, x, y);
      if (out === 2) add(2, x, y);
      if (out === 3) add(1, x - 1, y);
    }
  }
  return spots;
}

/** The lots under buildings and props. */
export function takenLots(placed: readonly Placed[]): Set<number> {
  const taken = new Set<number>();
  for (const p of placed) {
    if (getItem(p.itemId)?.kind === 'path') continue;
    for (const [dx, dy] of cellsOf(p.itemId)) taken.add(lotKey(p.x + dx, p.y + dy));
  }
  return taken;
}

/** Is everything still where it was? */
export function sameTown(a: readonly Placed[], b: readonly Placed[]): boolean {
  return a.length === b.length && a.every((p, i) => p.itemId === b[i].itemId && p.x === b[i].x && p.y === b[i].y);
}

/** Per layer: how many of these routes pass through it, so how many beavers it may have to draw at once. */
export function layerCounts(routes: readonly Route[], layerOf: Readonly<Record<number, number>>, layers: number): number[] {
  const counts = new Array<number>(layers).fill(0);
  for (const route of routes) {
    for (const layer of new Set([...spotsOf([route]).keys()].map((key) => layerOf[key]))) if (layer !== undefined) counts[layer]++;
  }
  return counts;
}

export type Stroll = Pick<Walker, 'id' | 'route' | 'offset' | 'wall'>;

/**
 * Moving in, in seconds: how long after building the first beaver of a home steps out and how long
 * after it each next one, its hop, and how long it then looks at the player before it walks.
 */
const FIRST = 0.4;
const EACH = 0.4;
export const HOP = 0.45;
export const LOOK = 0.65;
/** How high the hop goes, in units of the map's drawing. A beaver is 3.3 tall. */
const HOP_HEIGHT = 2.2;
/** The heart: when it comes after the beaver steps out, how long it stays, where it starts above the feet and how far it rises. */
const HEART_AT = 0.3;
const HEART_LASTS = 1.1;
const HEART_ABOVE = 4.3;
const HEART_RISE = 2.6;

const sameList = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * The walkers of a changed town. A route that stayed the same stays the same object, because
 * only new objects are copied to the UI thread again.
 */
export function strollsOf(walkers: readonly Walker[], before: readonly Stroll[]): Stroll[] {
  const known = new Map(before.map((s) => [s.id, s.route]));
  return walkers.map(({ id, route, offset, wall }) => {
    const old = known.get(id);
    const same = old && old.pace === route.pace && sameList(old.outs, route.outs) && sameList(old.lots, route.lots);
    return { id, offset, wall, route: same ? old : route };
  });
}

/**
 * The time on `to` at which a beaver is exactly where it is `time` seconds into `from`, or null if
 * `to` doesn't cross that lot the same way.
 */
export function sameSpotOn(from: Route, time: number, to: Route): number | null {
  'worklet';
  if (from.outs.length === 0 || to.outs.length === 0) {
    const stands = from.outs.length === to.outs.length && from.lots[0] === to.lots[0] && from.lots[1] === to.lots[1];
    return stands ? time : null;
  }
  const { i, p, resting, rested } = stepAt(from, time);
  const n = from.outs.length;
  const [x, y, into, out] = [from.lots[i * 2], from.lots[i * 2 + 1], from.outs[(i + n - 1) % n], from.outs[i]];
  const m = to.outs.length;
  for (let j = 0; j < m; j++) {
    if (to.outs[j] !== out || to.outs[(j + m - 1) % m] !== into || to.lots[j * 2] !== x || to.lots[j * 2 + 1] !== y) continue;
    const pause = pauseAt(to, j);
    return to.starts[j] + p * to.pace + (resting ? Math.min(rested, pause) : p > 0.5 ? pause : 0);
  }
  return null;
}

/** A beaver on the map. */
export interface Mover extends Stroll {
  /** Leaving ones stand where they were while they fade out; `offset` is then their time on the route. */
  fading: 'in' | 'out' | null;
  /** When it steps out of the home it moves into, by the clock; null for everyone else. */
  arrives: number | null;
}

/** A beaver's time on its route. One that moves in doesn't start to walk before its hop and its look are over. */
function timeOf({ offset, fading, arrives }: Mover, clock: number): number {
  'worklet';
  if (fading === 'out') return offset;
  return offset + (arrives === null ? clock : Math.max(clock, arrives + HOP + LOOK));
}

/**
 * Who is on the map after the town changed, at `clock`. A beaver walks on from where it is if its
 * new route passes there. If not, it fades out there and fades in where its new route has it, so
 * nobody jumps. `fresh`: another town, so everyone is simply there. Beavers of the `welcome` homes
 * (ids) step out of their door instead of fading in.
 */
export function moversAfter(
  before: readonly Mover[],
  next: readonly Stroll[],
  clock: number,
  fresh: boolean,
  welcome: readonly string[] = [],
): Mover[] {
  'worklet';
  if (fresh) return next.map((s) => ({ ...s, fading: null, arrives: null }));
  const out: Mover[] = [];
  const arriving: Mover[] = [];
  const known: Record<string, boolean> = {};
  for (const old of before) {
    if (old.fading === 'out') continue;
    const now = next.find((s) => s.id === old.id);
    const time = timeOf(old, clock);
    const arrives = old.arrives !== null && clock < old.arrives + HOP + LOOK + HEART_LASTS ? old.arrives : null;
    const on = now ? sameSpotOn(old.route, time, now.route) : null;
    if (now && on !== null) {
      known[old.id] = true;
      out.push({ ...now, offset: on - (arrives === null ? clock : Math.max(clock, arrives + HOP + LOOK)), fading: null, arrives });
    } else if (arrives === null || clock > arrives) {
      out.push({ ...old, offset: time, fading: 'out', arrives });
    }
  }
  const steppingOut: Record<string, number> = {};
  for (const s of next) {
    if (known[s.id]) continue;
    const home = welcome.find((id) => s.id.startsWith(`${id}:`));
    if (home === undefined) {
      arriving.push({ ...s, fading: 'in', arrives: null });
      continue;
    }
    const nth = steppingOut[home] ?? 0;
    steppingOut[home] = nth + 1;
    const arrives = clock + FIRST + nth * EACH;
    arriving.push({ ...s, offset: steppedOut(s.route) - (arrives + HOP + LOOK), fading: 'in', arrives });
  }
  return out.concat(arriving);
}

/** Which picture shows a beaver `time` seconds into its route. */
export function pictureOf(pose: WalkerPose, time: number, pace: number): number {
  'worklet';
  if (!pose.walking) return STANDING;
  const facing = pose.dy < 0 ? 0 : pose.dx > 0 ? 1 : pose.dy > 0 ? 2 : 3;
  return facing * STRIDES + GAIT[Math.floor((time / pace) * PER_LOT) % GAIT.length];
}

export interface Stamp {
  /** Its feet, in the map's drawing. */
  x: number;
  y: number;
  picture: number;
  opacity: number;
  /** 1 when left out. */
  size?: number;
}

/** How see-through a beaver is while it comes or goes. */
function opacityOf({ fading, arrives }: Mover, clock: number, fade: number): number {
  'worklet';
  const shown = fading === 'out' ? 1 - fade : 1;
  if (arrives !== null) return shown * Math.min(1, Math.max(0, (clock - arrives) / 0.12));
  return fading === 'in' ? fade : shown;
}

/** Where a beaver stands on the map's drawing: along its route, or on its way there from the wall. */
function groundOf({ arrives, wall }: Mover, pose: WalkerPose, clock: number): Pick<Stamp, 'x' | 'y'> {
  'worklet';
  const left = arrives === null ? 0 : 1 - Math.min(1, Math.max(0, (clock - arrives) / HOP));
  const [x, y] = [pose.x + wall.x * left, pose.y + wall.y * left];
  return { x: (x - y) * TILE * COS30, y: ((x + y) * TILE) / 2 };
}

/**
 * Everyone's stamp at `clock`, per layer of the drawing order and back to front within it.
 * `fade` runs from 0 to 1 after a change. `still`: they stand on the paths (reduced motion).
 */
export function stampsAt(
  movers: readonly Mover[],
  layerOf: Readonly<Record<number, number>>,
  layers: number,
  clock: number,
  fade: number,
  still: boolean,
): Stamp[][] {
  'worklet';
  const out: Stamp[][] = [];
  for (let i = 0; i < layers; i++) out.push([]);
  for (const mover of movers) {
    const opacity = opacityOf(mover, clock, fade);
    if (opacity <= 0) continue;
    const { route, arrives } = mover;
    const time = timeOf(mover, clock);
    const pose = walkerAt(route, time);
    // Its door's place in the drawing order for the whole hop: the wall it comes out of is behind that.
    const layer = out[layerOf[spotAt(pose.x, pose.y)]];
    if (!layer) continue;
    const age = arrives === null ? Infinity : clock - arrives;
    const hop = Math.min(1, age / HOP);
    const ground = groundOf(mover, pose, clock);
    layer.push({
      x: ground.x,
      y: ground.y - 4 * hop * (1 - hop) * HOP_HEIGHT,
      picture: still || age < HOP + LOOK ? STANDING : pictureOf(pose, time, route.pace),
      opacity,
    });
  }
  // Further down the drawing is nearer.
  for (const layer of out) layer.sort((a, b) => a.y - b.y);
  return out;
}

/** The hearts over beavers that move in. They're drawn above the buildings, so one hidden behind its home is noticed too. */
export function heartsAt(movers: readonly Mover[], clock: number, fade: number): Stamp[] {
  'worklet';
  const out: Stamp[] = [];
  for (const mover of movers) {
    if (mover.arrives === null) continue;
    const t = (clock - mover.arrives - HEART_AT) / HEART_LASTS;
    if (t <= 0 || t >= 1) continue;
    const { x, y } = groundOf(mover, walkerAt(mover.route, timeOf(mover, clock)), clock);
    out.push({
      x,
      y: y - HEART_ABOVE - HEART_RISE * t,
      picture: HEART,
      opacity: opacityOf(mover, clock, fade) * Math.min(1, (1 - t) / 0.4),
      size: 1 - (1 - Math.min(1, t / 0.16)) ** 3 * 0.5,
    });
  }
  return out;
}
