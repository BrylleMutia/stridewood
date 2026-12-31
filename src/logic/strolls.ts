import { cellsOf, getItem } from '../data/items';
import type { Placed } from '../state/gameLogic';
import { COS30, lotKey, TILE } from './cityGeometry';
import type { Rect } from './depthOrder';
import { pauseAt, stepAt, steppedOut, toWall, walkerAt, type Lot, type Route, type Walker, type WalkerPose } from './residents';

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
 * Stepping out, in seconds: how long after the change the first beaver comes and how long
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

/** Who can be on the map of a town. */
export interface Crowd {
  strolls: Stroll[];
  /** This many are out, from the first on. The others are inside, or on their way there. */
  out: number;
  /** The lots with a door, and the side of the home it is on (`waysIn`). */
  doors: Record<number, number>;
  /** Homes (ids) that didn't stand there before this change. */
  added: string[];
}

/** A beaver on the map. */
export interface Mover extends Stroll {
  /** Leaving ones stand where they were while they fade out; `offset` is then their time on the route. */
  fading: 'in' | 'out' | null;
  /** When it steps out of its home, by the clock; null for everyone who was out already. */
  arrives: number | null;
  /** It moves in, so it steps out under a heart. */
  heart: boolean;
  /** When it hops into a door on its way, by the clock, and from there to the wall; null for everyone who stays out. */
  leaves: { at: number; wall: Lot } | null;
}

/** By the clock, when a beaver that steps out at `arrives` starts to walk: after its hop and its look. */
function walksFrom(arrives: number): number {
  'worklet';
  return arrives + HOP + LOOK;
}

/** A beaver's time on its route. It stands still until it has stepped out, and once it goes inside. */
function timeOf({ offset, fading, arrives, leaves }: Mover, clock: number): number {
  'worklet';
  if (fading === 'out') return offset;
  const since = arrives === null ? clock : Math.max(clock, walksFrom(arrives));
  return offset + (leaves === null ? since : Math.min(since, leaves.at));
}

/** The next door on a beaver's way, `time` seconds into its route or later. Its own is on every route, so there always is one. */
export function nextDoor({ route, wall }: Stroll, time: number, doors: Readonly<Record<number, number>>): { time: number; wall: Lot } {
  'worklet';
  const { lots, outs, starts, pace, total } = route;
  if (outs.length === 0) return { time, wall };
  const { i, p, resting } = stepAt(route, time);
  const lap = Math.floor(time / total) * total;
  // They go in from the middle of a lot: this one's may be behind it already.
  let step = resting || p <= 0.5 ? i : i + 1;
  for (; step % outs.length !== 0; step++) {
    const at = step % outs.length;
    const door = { x: lots[at * 2], y: lots[at * 2 + 1] };
    const side = doors[lotKey(door.x, door.y)];
    if (side === undefined) continue;
    const then = Math.max(time, lap + starts[at] + pace / 2);
    return { time: then, wall: toWall(door, side, walkerAt(route, then)) };
  }
  return { time: Math.max(time, lap + (step / outs.length) * total + pace / 2), wall };
}

/**
 * Who is on the map after the town or the number of beavers out changed, at `clock`. A beaver walks
 * on from where it is if its new route passes there. If not, it fades out there and fades in where
 * its new route has it, so nobody jumps. One that has to go home walks on to the next door and hops
 * in; one that comes out hops out of its own. `fresh`: another town, so everyone is simply there.
 * All beavers of the `welcome` homes (ids) step out under a heart, and those too many go back in.
 * `still` (reduced motion): nobody comes or goes through a door.
 */
export function moversAfter(
  before: readonly Mover[],
  { strolls, out, doors, added }: Crowd,
  clock: number,
  fresh: boolean,
  welcome: readonly string[] = [],
  still = false,
): Mover[] {
  'worklet';
  if (fresh) return strolls.slice(0, out).map((s) => ({ ...s, fading: null, arrives: null, heart: false, leaves: null }));
  const movers: Mover[] = [];
  const arriving: Mover[] = [];
  const known: Record<string, boolean> = {};
  const faded: Record<string, boolean> = {};
  for (const old of before) {
    if (old.fading === 'out') continue;
    if (old.leaves !== null && clock >= old.leaves.at) {
      // On its way through the door. It may come out again, as if it had been inside.
      if (clock < old.leaves.at + HOP) movers.push({ ...old, fading: null });
      continue;
    }
    const nth = strolls.findIndex((s) => s.id === old.id);
    const stays = nth >= 0 && nth < out;
    // Still inside, and nobody waits for it any more.
    if (!stays && !old.heart && old.arrives !== null && clock <= old.arrives) continue;
    const time = timeOf(old, clock);
    const arrives = old.arrives !== null && clock < walksFrom(old.arrives) + HEART_LASTS ? old.arrives : null;
    const on = nth < 0 ? null : sameSpotOn(old.route, time, strolls[nth].route);
    if (on !== null) {
      known[old.id] = true;
      if (!stays && still) continue;
      const offset = on - (arrives === null ? clock : Math.max(clock, walksFrom(arrives)));
      const door = stays ? null : nextDoor(strolls[nth], on, doors);
      movers.push({
        ...strolls[nth],
        offset,
        fading: null,
        arrives,
        heart: old.heart,
        leaves: door && { at: door.time - offset, wall: door.wall },
      });
    } else if (arrives === null || clock > arrives) {
      faded[old.id] = true;
      movers.push({ ...old, offset: time, fading: 'out', arrives, leaves: null });
    }
  }
  /** How many step out of each new home. Everyone else who comes out counts together, under ''. */
  const steppingOut: Record<string, number> = {};
  strolls.forEach((s, i) => {
    if (known[s.id]) return;
    const home = welcome.find((id) => s.id.startsWith(`${id}:`));
    if (home === undefined && i >= out) return;
    if (home === undefined && (still || faded[s.id] || added.some((id) => s.id.startsWith(`${id}:`)))) {
      arriving.push({ ...s, fading: 'in', arrives: null, heart: false, leaves: null });
      return;
    }
    const queue = home ?? '';
    const before = steppingOut[queue] ?? 0;
    steppingOut[queue] = before + 1;
    const arrives = clock + FIRST + before * EACH;
    const walks = walksFrom(arrives);
    arriving.push({
      ...s,
      offset: steppedOut(s.route) - walks,
      fading: 'in',
      arrives,
      heart: home !== undefined,
      leaves: i < out ? null : { at: walks, wall: s.wall },
    });
  });
  return movers.concat(arriving);
}

/** Which of the `FACINGS` a direction is. */
function facingOf({ x, y }: Lot): number {
  'worklet';
  return y < 0 ? 0 : x > 0 ? 1 : y > 0 ? 2 : 3;
}

/** Which picture shows a beaver `time` seconds into its route. */
export function pictureOf(pose: WalkerPose, time: number, pace: number): number {
  'worklet';
  if (!pose.walking) return STANDING;
  return facingOf({ x: pose.dx, y: pose.dy }) * STRIDES + GAIT[Math.floor((time / pace) * PER_LOT) % GAIT.length];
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

/** How far a beaver is through the hop that starts at `from`, by the clock: 0 to 1. */
function hopOf(from: number, clock: number): number {
  'worklet';
  return Math.min(1, Math.max(0, (clock - from) / HOP));
}

/** How see-through a beaver is while it comes or goes. */
function opacityOf({ fading, arrives, leaves }: Mover, clock: number, fade: number): number {
  'worklet';
  const inside = leaves === null ? 1 : Math.min(1, Math.max(0, (leaves.at + HOP - clock) / 0.12));
  const shown = inside * (fading === 'out' ? 1 - fade : 1);
  if (arrives !== null) return shown * Math.min(1, Math.max(0, (clock - arrives) / 0.12));
  return fading === 'in' ? fade : shown;
}

/** Where a beaver stands on the map's drawing: along its route, or between there and a wall. */
function groundOf({ arrives, leaves, wall }: Mover, pose: WalkerPose, clock: number): Pick<Stamp, 'x' | 'y'> {
  'worklet';
  const left = arrives === null ? 0 : 1 - hopOf(arrives, clock);
  const gone = leaves === null ? 0 : hopOf(leaves.at, clock);
  const x = pose.x + wall.x * left + (leaves === null ? 0 : leaves.wall.x * gone);
  const y = pose.y + wall.y * left + (leaves === null ? 0 : leaves.wall.y * gone);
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
    const { route, arrives, leaves } = mover;
    const time = timeOf(mover, clock);
    const pose = walkerAt(route, time);
    // The door's place in the drawing order for the whole hop: the wall it comes out of or goes into is behind that.
    const layer = out[layerOf[spotAt(pose.x, pose.y)]];
    if (!layer) continue;
    const age = arrives === null ? Infinity : clock - arrives;
    const gone = leaves === null ? 0 : hopOf(leaves.at, clock);
    const hop = gone > 0 ? gone : Math.min(1, age / HOP);
    const ground = groundOf(mover, pose, clock);
    layer.push({
      x: ground.x,
      y: ground.y - 4 * hop * (1 - hop) * HOP_HEIGHT,
      picture:
        leaves !== null && gone > 0
          ? facingOf(leaves.wall) * STRIDES + 1
          : still || age < HOP + LOOK
            ? STANDING
            : pictureOf(pose, time, route.pace),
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
    if (mover.arrives === null || !mover.heart) continue;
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

/** The layers of a town's drawing order. */
export interface Layers {
  /** The layer of each spot (`spotAt`). */
  layerOf: Readonly<Record<number, number>>;
  layers: number;
}

/** All there is to draw at `clock`: everyone per layer (`stampsAt`), and after the last layer the hearts. */
export function drawnAt(movers: readonly Mover[], { layerOf, layers }: Layers, clock: number, fade: number, still: boolean): Stamp[][] {
  'worklet';
  const drawn = stampsAt(movers, layerOf, layers, clock, fade, still);
  drawn.push(heartsAt(movers, clock, fade));
  return drawn;
}

/**
 * What the first drawing of a changed town shows (`drawnAt`): everyone who was out, where they are
 * right now. Whoever comes isn't there yet. The rest is as in `moversAfter`.
 */
export function firstDrawn(
  before: readonly Mover[],
  crowd: Crowd & Layers,
  clock: number,
  fresh: boolean,
  welcome: readonly string[],
  still: boolean,
): Stamp[][] {
  'worklet';
  return drawnAt(moversAfter(before, crowd, clock, fresh, welcome, still), crowd, clock, 0, still);
}
