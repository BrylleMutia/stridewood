import { cellsOf, getItem } from '../data/items';
import type { ItemId } from '../data/sets/types';
import { tileKey, walkGraph, type GameData } from '../state/gameLogic';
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
  /** The same beaver keeps its id while its home stands. */
  id: string;
  home: Home;
  door: Lot;
  route: Route;
  /** Where on its route it is when the clock starts: `walkerAt(route, clock + offset)`. */
  offset: number;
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

/**
 * The beavers out walking: one from every building before any sends a second. The order comes
 * from each building's own lot, so a new building only takes the places it needs and everyone
 * else walks on.
 */
export function walkersOf(s: Town): Walker[] {
  const graph = walkGraph(s);
  const streets = streetsOf(graph);
  const homes = residentsOf(s, graph)
    .homes.map((home) => ({ home, order: lotHash(home.x, home.y, 5) }))
    .sort((a, b) => a.order - b.order);
  const out: Walker[] = [];
  for (let nth = 0; out.length < WALKERS_MAX && homes.some(({ home }) => home.beavers > nth); nth++) {
    for (const { home } of homes) {
      if (home.beavers <= nth || out.length >= WALKERS_MAX) continue;
      const seed = Math.floor(lotHash(home.x, home.y, 10 + nth) * 1e9);
      const door = home.doors[Math.floor(lotHash(home.x, home.y, seed) * home.doors.length)];
      const route = routeFrom(streets, door, seed);
      out.push({
        id: `${home.itemId}:${home.x},${home.y}:${nth}`,
        home,
        door,
        route,
        offset: lotHash(home.y, home.x, seed) * route.total,
      });
    }
  }
  return out;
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
