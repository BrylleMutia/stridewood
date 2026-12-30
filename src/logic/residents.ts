import { cellsOf, getItem } from '../data/items';
import type { ItemId } from '../data/sets/types';
import { tileKey, walkGraph, type GameData } from '../state/gameLogic';
import { lotKey } from './cityGeometry';
import { lotHash } from './lotHash';

/**
 * The beavers of a town: who lives where, who is out, and where each one walks. Pure
 * functions of the placed objects, so there is nothing to save or sync. Coordinates are
 * lots; a lot's centre is at +0.5.
 */

/** The most beavers out walking at once. The number of residents has no limit. */
export const WALKERS_MAX = 24;
/** How far right of the path's middle they walk, in lots. */
const LANE = 0.19;
/** Seconds to cross one lot, from the briskest to the slowest beaver. */
const PACE = [1.6, 2.4] as const;
/** How often they stop on a lot, and for how many seconds. */
const PAUSE_CHANCE = 0.1;
const PAUSE = [1, 2.6] as const;
/** The neighbours in `walkGraph`'s order: north, east, south, west. */
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

type Town = Pick<GameData, 'city'>;

export interface Lot {
  x: number;
  y: number;
}

export interface Home {
  itemId: ItemId;
  /** The building's anchor. */
  x: number;
  y: number;
  /** One per lot it covers. */
  beavers: number;
  /** The walkable lots that share a side with it. */
  doors: Lot[];
}

/** A home keeps its id while it stands there. */
export const homeId = ({ itemId, x, y }: Pick<Home, 'itemId' | 'x' | 'y'>) => `${itemId}:${x},${y}`;

/** Every building beavers live in (those with a path at their side), and how many live in town. */
export function residentsOf(s: Town, graph = walkGraph(s)): { homes: Home[]; total: number } {
  const homes: Home[] = [];
  let total = 0;
  for (const { itemId, x, y } of s.city) {
    if (getItem(itemId)?.kind !== 'building') continue;
    const cells = cellsOf(itemId);
    const doors = new Map<string, Lot>();
    for (const [cx, cy] of cells) {
      for (let dir = 0; dir < 4; dir++) {
        const door = { x: x + cx + DX[dir], y: y + cy + DY[dir] };
        const key = tileKey(door.x, door.y);
        if (graph.has(key)) doors.set(key, door);
      }
    }
    if (doors.size === 0) continue;
    homes.push({ itemId, x, y, beavers: cells.length, doors: [...doors.values()] });
    total += cells.length;
  }
  return { homes, total };
}

/**
 * How many of a town's residents are out today: a quarter of all who can be with no steps, evenly
 * more up to all of them at the goal, and never nobody. A goal of 0 counts as no steps.
 */
export function residentsOut(residents: number, steps: number, goal: number): number {
  const most = Math.min(residents, WALKERS_MAX);
  if (most <= 0) return 0;
  const walked = goal > 0 ? Math.max(0, Math.min(1, steps / goal)) : 0;
  return Math.max(1, Math.floor((most * (1 + 3 * walked)) / 4));
}

/**
 * The homes beavers moved into when the town changed from `before` to `after`. A home that was only
 * moved keeps its beavers, so it isn't new.
 */
export function newHomes(before: Town, after: Town): Home[] {
  const old = residentsOf(before).homes;
  const now = residentsOf(after).homes;
  const known = new Set(old.map(homeId));
  const standing = new Set(now.map(homeId));
  const gone = old.filter((home) => !standing.has(homeId(home))).map((home) => home.itemId);
  return now.filter((home) => {
    if (known.has(homeId(home))) return false;
    const moved = gone.indexOf(home.itemId);
    if (moved >= 0) gone.splice(moved, 1);
    return moved < 0;
  });
}

/**
 * A walk that ends where it began, one entry per lot crossed. Flat lists, because the map
 * copies them to the UI thread.
 */
export interface Route {
  /** x, y, x, y, … */
  lots: number[];
  /** The side each lot is left by (index into DX/DY). It's entered from the lot before. Empty: standing still. */
  outs: number[];
  /** When each lot is entered, in seconds. */
  starts: number[];
  /** Seconds to cross a lot; one that takes longer has a pause in its middle. */
  pace: number;
  /** Seconds for the whole loop. */
  total: number;
}

export interface Walker {
  /** The home's id and the beaver's number, so the same beaver keeps it while its home stands. */
  id: string;
  home: Home;
  door: Lot;
  route: Route;
  /** Where on its route it is when the clock starts: `walkerAt(route, clock + offset)`. */
  offset: number;
  /** From where it stands when it has stepped out (`steppedOut`) back to its home's wall, in lots. */
  wall: Lot;
}

/** The walk graph with numbers for lots, so long routes are quick to work out. */
interface Streets {
  index: Map<string, number>;
  lots: Lot[];
  /** Per lot: the side of each neighbour, the neighbour, and this lot's place in the neighbour's own list. */
  sides: number[][];
  next: number[][];
  back: number[][];
}

function streetsOf(graph: ReadonlyMap<string, readonly string[]>): Streets {
  const index = new Map([...graph.keys()].map((key, i) => [key, i]));
  const lots = [...graph.keys()].map((key) => {
    const [x, y] = key.split(',').map(Number);
    return { x, y };
  });
  const next = [...graph.values()].map((keys) => keys.map((key) => index.get(key)!));
  const sides = next.map((list, i) =>
    list.map((n) => DX.findIndex((dx, dir) => lots[i].x + dx === lots[n].x && lots[i].y + DY[dir] === lots[n].y)),
  );
  return { index, lots, sides, next, back: next.map((list, i) => list.map((n) => next[n].indexOf(i))) };
}

const between = ([from, to]: readonly [number, number], t: number) => from + (to - from) * t;

/**
 * At every lot, whoever comes from neighbour i leaves by neighbour i + r, with r picked by
 * the seed and never 0. No two ways in share a way out and nobody turns round (except in a
 * dead end, which has one neighbour), so every walk comes back to its start.
 */
function routeFrom(streets: Streets, door: Lot, seed: number): Route {
  const { lots, sides, next, back } = streets;
  const first = streets.index.get(tileKey(door.x, door.y))!;
  const pace = between(PACE, lotHash(door.x, door.y, seed + 1));
  const route: Route = { lots: [], outs: [], starts: [], pace, total: 0 };
  if (next[first].length === 0) return { ...route, lots: [door.x, door.y] };

  const firstFrom = Math.floor(lotHash(door.x, door.y, seed + 2) * next[first].length);
  let at = first;
  let from = firstFrom;
  do {
    const { x, y } = lots[at];
    const ways = next[at].length;
    const turn = ways === 1 ? 0 : 1 + Math.floor(lotHash(x, y, seed) * (ways - 1));
    const out = (from + turn) % ways;
    const step = route.outs.length;
    route.lots.push(x, y);
    route.outs.push(sides[at][out]);
    route.starts.push(route.total);
    route.total += pace;
    if (lotHash(step, seed, 3) < PAUSE_CHANCE) route.total += between(PAUSE, lotHash(step, seed, 4));
    from = back[at][out];
    at = next[at][out];
  } while (at !== first || from !== firstFrom);
  return route;
}

/** The time on its route at which a beaver stands in the middle of its door's lot. */
export function steppedOut(route: Route): number {
  'worklet';
  return route.pace / 2;
}

/** The side of its home a door is on (index into DX/DY). East and south face the player, so they come first. */
function sideOf(home: Home, door: Lot): number {
  const lots = new Set(cellsOf(home.itemId).map(([cx, cy]) => tileKey(home.x + cx, home.y + cy)));
  return [2, 1, 3, 0].find((side) => lots.has(tileKey(door.x - DX[side], door.y - DY[side])))!;
}

const doorsWithSides = (home: Home) => home.doors.map((door) => ({ door, side: sideOf(home, door) }));

/** Whether the player can see that side of a building. */
const inView = (side: number) => side === 1 || side === 2;

/** The doors a home's beavers come out of: the ones the player can see, if it has any. */
function doorsUsed(home: Home): { door: Lot; side: number }[] {
  const doors = doorsWithSides(home);
  const facing = doors.filter(({ side }) => inView(side));
  return facing.length > 0 ? facing : doors;
}

/**
 * Every lot from which a beaver can go inside (`lotKey`), and the side of the home it is on (index
 * into DX/DY). Unlike coming out, that may be behind a building: with only the doors in view, one
 * could walk past its own home for a minute.
 */
export function waysIn(s: Town): Record<number, number> {
  const ways: Record<number, number> = {};
  for (const home of residentsOf(s).homes) {
    for (const { door, side } of doorsWithSides(home)) {
      const key = lotKey(door.x, door.y);
      if (ways[key] === undefined || inView(side)) ways[key] = side;
    }
  }
  return ways;
}

/** From where someone `stands` on a door's lot to the wall of the home on whose `side` that lot is, in lots. */
export function toWall(door: Lot, side: number, stands: Lot): Lot {
  'worklet';
  return {
    x: DX[side] === 0 ? 0 : door.x + (DX[side] > 0 ? 0 : 1) - stands.x,
    y: DY[side] === 0 ? 0 : door.y + (DY[side] > 0 ? 0 : 1) - stands.y,
  };
}

/**
 * The beavers that can be out, first the ones that are out with the fewest steps: one from every
 * building before any sends a second. The order comes from each building's own lot, so a new
 * building only takes the places it needs and everyone else walks on. All beavers of the `newest`
 * homes (ids) come before anyone else. After the first `WALKERS_MAX` come only those of `before`
 * (walker ids) who lost their place: they still have to walk home.
 */
export function walkersOf(s: Town, newest: readonly string[] = [], before: readonly string[] = []): Walker[] {
  const graph = walkGraph(s);
  const streets = streetsOf(graph);
  const homes = residentsOf(s, graph)
    .homes.map((home) => ({ home, doors: doorsUsed(home), order: lotHash(home.x, home.y, 5) }))
    .sort((a, b) => a.order - b.order);
  const isNew = ({ home }: { home: Home }) => newest.includes(homeId(home));
  const line: { id: string; nth: number; home: Home; doors: ReturnType<typeof doorsUsed> }[] = [];
  for (const group of [homes.filter(isNew), homes.filter((h) => !isNew(h))]) {
    for (let nth = 0; group.some(({ home }) => home.beavers > nth); nth++) {
      for (const { home, doors } of group) if (home.beavers > nth) line.push({ id: `${homeId(home)}:${nth}`, nth, home, doors });
    }
  }
  const lostPlace = line.slice(WALKERS_MAX).filter(({ id }) => before.includes(id));
  return [...line.slice(0, WALKERS_MAX), ...lostPlace].map(({ id, nth, home, doors }) => {
    const seed = Math.floor(lotHash(home.x, home.y, 10 + nth) * 1e9);
    // The next door for the next beaver, so they don't all step out on the same spot.
    const { door, side } = doors[(Math.floor(lotHash(home.x, home.y, 6) * doors.length) + nth) % doors.length];
    const route = routeFrom(streets, door, seed);
    return {
      id,
      home,
      door,
      route,
      offset: lotHash(home.y, home.x, seed) * route.total,
      wall: toWall(door, side, walkerAt(route, steppedOut(route))),
    };
  });
}

/** A moment on a route: which lot, how far across it (0 to 1), and how long it has been resting there. */
export interface Step {
  i: number;
  p: number;
  resting: boolean;
  rested: number;
}

/** The pause in the middle of lot `i`, in seconds. */
export function pauseAt({ starts, pace, total }: Route, i: number): number {
  'worklet';
  return (i + 1 < starts.length ? starts[i + 1] : total) - starts[i] - pace;
}

/** Where on its route a beaver is `time` seconds into it. Not for a route without `outs`. */
export function stepAt(route: Route, time: number): Step {
  'worklet';
  const { starts, pace, total } = route;
  const t = ((time % total) + total) % total;
  let i = 0;
  let end = starts.length;
  while (end - i > 1) {
    const mid = (i + end) >> 1;
    if (starts[mid] <= t) i = mid;
    else end = mid;
  }
  const spent = t - starts[i];
  const pause = pauseAt(route, i);
  const resting = spent > pace / 2 && spent < pace / 2 + pause;
  const p = Math.min(1, (spent <= pace / 2 ? spent : resting ? pace / 2 : spent - pause) / pace);
  return { i, p, resting, rested: resting ? spent - pace / 2 : 0 };
}

export interface WalkerPose extends Lot {
  /** The way it faces, one lot long. */
  dx: number;
  dy: number;
  walking: boolean;
}

/** Where a beaver is `time` seconds into its route, which repeats for ever. */
export function walkerAt(route: Route, time: number): WalkerPose {
  'worklet';
  const { lots, outs } = route;
  if (outs.length === 0) return { x: lots[0] + 0.5, y: lots[1] + 0.5, dx: 0, dy: 1, walking: false };
  const { i, p, resting } = stepAt(route, time);

  // Halfway along one side to halfway along another, right of the middle, bent around the corner.
  const a = outs[(i + outs.length - 1) % outs.length];
  const b = outs[i];
  const [ax, ay, bx, by] = [DX[a], DY[a], DX[b], DY[b]];
  const corner = ax === bx && ay === by ? 0 : 1;
  const mx = -ay * LANE - by * LANE * corner;
  const my = ax * LANE + bx * LANE * corner;
  const [u, v, w] = [(1 - p) * (1 - p), 2 * p * (1 - p), p * p];
  return {
    x: lots[i * 2] + 0.5 + u * (-ax / 2 - ay * LANE) + v * mx + w * (bx / 2 - by * LANE),
    y: lots[i * 2 + 1] + 0.5 + u * (-ay / 2 + ax * LANE) + v * my + w * (by / 2 + bx * LANE),
    dx: p < 0.5 ? ax : bx,
    dy: p < 0.5 ? ay : by,
    walking: !resting,
  };
}
