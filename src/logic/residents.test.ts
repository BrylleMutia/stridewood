import { getItem } from '../data/items';
import type { ItemId } from '../data/sets/types';
import { objectAt, tileKey, walkGraph, type Placed } from '../state/gameLogic';
import {
  homeId,
  newHomes,
  residentsOf,
  residentsOut,
  steppedOut,
  walkerAt,
  walkersOf,
  WALKERS_MAX,
  waysIn,
  type Route,
  type Walker,
} from './residents';
import { keyX, keyY, lotKey } from './cityGeometry';

const at = (itemId: ItemId, x: number, y: number): Placed => ({ itemId, x, y });
const street = (...lots: [number, number][]) => lots.map(([x, y]) => at('cobblestone-street', x, y));
const row = (y: number, from: number, to: number) =>
  street(...Array.from({ length: to - from + 1 }, (_, i): [number, number] => [from + i, y]));

const beavers = (...city: Placed[]) => residentsOf({ city }).total;

/** A ring of street around a clock tower, a side street with a dead end, and buildings along them. */
const TOWN: Placed[] = [
  ...row(0, 0, 4),
  ...row(3, 0, 4),
  ...street([0, 1], [0, 2], [4, 1], [4, 2], [5, 3], [6, 3], [7, 3]),
  at('clock-tower', 1, 1),
  at('bakery', 2, 1),
  at('grand-theater', 5, 0),
  at('corner-cafe', 1, 4),
  at('lamp-post', 3, 4),
];

/** Every other pair of rows is street, joined by a street down the left side. */
function fullTown(size: number, from = 0): Placed[] {
  const city: Placed[] = [];
  for (let y = 0; y < size; y++) {
    if (y % 2 === 0) city.push(...row(from + y, from, from + size - 1));
    else {
      city.push(...street([from, from + y]));
      for (let x = 1; x < size; x++) city.push(at('flower-kiosk', from + x, from + y));
    }
  }
  return city;
}

/** Follows a whole loop in small steps. */
function follow(route: Route, look: (pose: ReturnType<typeof walkerAt>, time: number) => void, step = 0.05) {
  for (let time = 0; time < route.total; time += step) look(walkerAt(route, time), time);
}

const lotsOf = (route: Route) =>
  Array.from({ length: route.lots.length / 2 }, (_, i) => tileKey(route.lots[i * 2], route.lots[i * 2 + 1]));

describe('residentsOf', () => {
  it('houses one beaver per lot of a building beside a path', () => {
    expect(beavers(at('flower-kiosk', 1, 0), ...street([0, 0]))).toBe(1);
    expect(beavers(at('bakery', 1, 0), ...street([0, 0]))).toBe(2);
    expect(beavers(at('grand-theater', 1, 0), ...street([0, 0]))).toBe(6);
    expect(beavers(at('flower-kiosk', 1, 0), at('pocket-lawn', 0, 0))).toBe(1);
  });

  it('needs a shared side: a corner or a gap is not enough', () => {
    expect(beavers(at('flower-kiosk', 1, 1), ...street([0, 0], [2, 0], [0, 2], [2, 2]))).toBe(0);
    expect(beavers(at('flower-kiosk', 2, 0), ...street([0, 0]))).toBe(0);
  });

  it('finds a path in the notch of an L', () => {
    // ##
    // #S
    const { homes, total } = residentsOf({ city: [at('corner-cafe', 0, 0), ...street([1, 1])] });
    expect(total).toBe(3);
    // The notch touches two of its lots, but it's one door.
    expect(homes[0].doors).toEqual([{ x: 1, y: 1 }]);
  });

  it('leaves props and paths empty', () => {
    expect(beavers(at('lamp-post', 1, 0), at('park-bench', 0, 1), ...street([0, 0]))).toBe(0);
  });

  it('counts a foil reward like any building', () => {
    expect(beavers(at('golden-carousel', 1, 0), ...street([0, 0]))).toBe(4);
  });

  it('lists every home with its beavers and all its doors', () => {
    const { homes, total } = residentsOf({ city: TOWN });
    expect(homes.map((h) => [h.itemId, h.beavers])).toEqual([
      ['clock-tower', 1],
      ['bakery', 2],
      ['grand-theater', 6],
      ['corner-cafe', 3],
    ]);
    expect(total).toBe(12);
    expect(new Set(homes[1].doors.map((d) => tileKey(d.x, d.y)))).toEqual(new Set(['2,0', '3,0', '4,1']));
  });

  it('is empty for an empty town', () => {
    expect(residentsOf({ city: [] })).toEqual({ homes: [], total: 0 });
    expect(walkersOf({ city: [] })).toEqual([]);
  });

  it('works on negative lots', () => {
    const moved = TOWN.map((p) => ({ ...p, x: p.x - 9, y: p.y - 7 }));
    expect(residentsOf({ city: moved }).total).toBe(12);
    for (const w of walkersOf({ city: moved })) {
      follow(w.route, (p) => expect(objectAt({ city: moved }, Math.floor(p.x), Math.floor(p.y))?.itemId).toBe('cobblestone-street'));
    }
  });
});

describe('residentsOut', () => {
  it('goes from a quarter to everyone at the goal, and stays there', () => {
    expect([0, 3000, 6000, 25000].map((steps) => residentsOut(24, steps, 6000))).toEqual([6, 15, 24, 24]);
    expect([0, 3000, 6000].map((steps) => residentsOut(8, steps, 6000))).toEqual([2, 5, 8]);
  });

  it('never has more out than the map can show', () => {
    expect([0, 6000].map((steps) => residentsOut(120, steps, 6000))).toEqual([6, WALKERS_MAX]);
  });

  it('grows evenly, by one at a time', () => {
    const grown = Array.from({ length: 6001 }, (_, steps) => residentsOut(24, steps, 6000));
    const stepsBetween = grown.flatMap((n, i) => (i > 0 && n !== grown[i - 1] ? [i] : [])).map((at, i, all) => at - (all[i - 1] ?? 0));
    grown.slice(1).forEach((n, i) => expect([0, 1]).toContain(n - grown[i]));
    expect(stepsBetween).toHaveLength(18);
    for (const n of stepsBetween) expect(Math.abs(n - 6000 / 18)).toBeLessThanOrEqual(1);
  });

  it('always has someone out where someone lives', () => {
    expect([0, 3000, 6000].map((steps) => residentsOut(1, steps, 6000))).toEqual([1, 1, 1]);
    expect(residentsOut(3, 0, 6000)).toBe(1);
    expect(residentsOut(0, 6000, 6000)).toBe(0);
  });

  it('counts a goal of 0 as no steps', () => {
    expect([0, 500].map((steps) => residentsOut(24, steps, 0))).toEqual([6, 6]);
  });
});

describe('waysIn', () => {
  it('leads from a path to the home next to it', () => {
    const D = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    const ways = Object.entries(waysIn({ city: TOWN }));
    for (const [key, side] of ways) {
      const [x, y] = [keyX(Number(key)), keyY(Number(key))];
      expect(objectAt({ city: TOWN }, x, y)?.itemId).toBe('cobblestone-street');
      expect(getItem(objectAt({ city: TOWN }, x - D[side][0], y - D[side][1])!.itemId)?.kind).toBe('building');
    }
    for (const w of walkersOf({ city: TOWN })) expect(waysIn({ city: TOWN })[lotKey(w.door.x, w.door.y)]).toBeDefined();
  });

  it('leads in from behind too, but on a side in view where a lot has both', () => {
    const between = [at('bakery', 1, 1), ...row(2, 0, 3), at('bakery', 1, 3)];
    expect(waysIn({ city: between })).toEqual({ [lotKey(1, 2)]: 2, [lotKey(2, 2)]: 2 });
    expect(waysIn({ city: [...row(2, 0, 3), at('bakery', 1, 3)] })).toEqual({ [lotKey(1, 2)]: 0, [lotKey(2, 2)]: 0 });
  });
});

describe('newHomes', () => {
  const movedIn = (before: Placed[], after: Placed[]) => newHomes({ city: before }, { city: after }).map((h) => [homeId(h), h.beavers]);
  const block = [at('bakery', 0, 1), at('flower-kiosk', 5, 1), ...row(0, 0, 2)];

  it('is a building put next to a path, not one without', () => {
    expect(movedIn(block, [...block, at('corner-cafe', 0, 2), at('clock-tower', 2, 1)])).toEqual([['clock-tower:2,1', 1]]);
  });

  it('is every building a path reaches', () => {
    expect(movedIn([at('bakery', 0, 1), at('corner-cafe', 3, 1)], [at('bakery', 0, 1), at('corner-cafe', 3, 1), ...row(0, 0, 5)])).toEqual([
      ['bakery:0,1', 2],
      ['corner-cafe:3,1', 3],
    ]);
  });

  it('is not a home that only moved, but one that found its path by moving', () => {
    const [bakery, kiosk, ...paths] = block;
    expect(movedIn(block, [at('bakery', 1, 1), kiosk, ...paths])).toEqual([]);
    expect(movedIn(block, [bakery, at('flower-kiosk', 2, 1), ...paths])).toEqual([['flower-kiosk:2,1', 1]]);
    // A second one of the same building really is new.
    expect(movedIn(block, [at('bakery', 1, 1), at('bakery', 0, -1), kiosk, ...paths])).toHaveLength(1);
  });

  it('is nothing when something is put away', () => {
    expect(movedIn(block, block.slice(1))).toEqual([]);
    expect(movedIn(block, block.slice(0, 2))).toEqual([]);
  });
});

describe('walkersOf', () => {
  const perHome = (walkers: Walker[]) => {
    const n = new Map<string, number>();
    for (const w of walkers) n.set(tileKey(w.home.x, w.home.y), (n.get(tileKey(w.home.x, w.home.y)) ?? 0) + 1);
    return [...n.values()];
  };

  it('sends everyone out in a small town', () => {
    const walkers = walkersOf({ city: TOWN });
    expect(walkers).toHaveLength(12);
    expect(new Set(walkers.map((w) => w.id)).size).toBe(12);
  });

  it('stops at the limit while the count goes on', () => {
    const city = fullTown(16);
    expect(residentsOf({ city }).total).toBe(8 * 15);
    expect(walkersOf({ city })).toHaveLength(WALKERS_MAX);
  });

  it('sends one from every building before any sends a second', () => {
    // Ten theaters of six beavers: 24 places are two each, and a third from four of them.
    const theaters = Array.from({ length: 10 }, (_, i) => at('grand-theater', i * 3, 1));
    const n = perHome(walkersOf({ city: [...row(0, 0, 29), ...theaters] }));
    expect(n).toHaveLength(10);
    expect([...n].sort()).toEqual([2, 2, 2, 2, 2, 2, 3, 3, 3, 3]);
  });

  it('sends all beavers of the newest home out first when it is full', () => {
    const city = fullTown(16).filter((p) => p.y !== 15);
    const theater = at('grand-theater', 4, 15);
    const walkers = walkersOf({ city: [...city, theater] }, [homeId(theater)]);
    expect(walkers).toHaveLength(WALKERS_MAX);
    expect(walkers.filter((w) => w.home.itemId === 'grand-theater')).toHaveLength(6);
    // The others are the ones who were out before, less the six who go home.
    const before = new Set(walkersOf({ city }).map((w) => w.id));
    expect(walkers.filter((w) => before.has(w.id))).toHaveLength(WALKERS_MAX - 6);
    expect(walkersOf({ city: TOWN }, ['bakery:2,1']).map((w) => w.id).sort()).toEqual(walkersOf({ city: TOWN }).map((w) => w.id).sort());
  });

  it('still knows the way home for those who lost their place', () => {
    const city = fullTown(16).filter((p) => p.y !== 15);
    const before = walkersOf({ city }).map((w) => w.id);
    const theater = at('grand-theater', 4, 15);
    const walkers = walkersOf({ city: [...city, theater] }, [homeId(theater)], before);
    expect(walkers).toHaveLength(WALKERS_MAX + 6);
    expect(before).toEqual(expect.arrayContaining(walkers.slice(WALKERS_MAX).map((w) => w.id)));
    expect(new Set(walkers.map((w) => w.id)).size).toBe(walkers.length);
  });

  it('uses the doors that face the player, one after the other', () => {
    const paths = [...row(0, 0, 4), ...row(3, 0, 4), ...street([0, 1], [0, 2], [4, 1], [4, 2])];
    const doors = walkersOf({ city: [at('grand-theater', 1, 1), ...paths] }).map((w) => tileKey(w.door.x, w.door.y));
    expect(new Set(doors)).toEqual(new Set(['4,1', '4,2', '1,3', '2,3', '3,3']));
    // Only a path at its back.
    expect(walkersOf({ city: [at('flower-kiosk', 1, 1), ...row(0, 0, 4)] })[0].door).toEqual({ x: 1, y: 0 });
  });

  it('knows the way from a home’s wall to its door', () => {
    for (const { home, door, route, wall } of walkersOf({ city: TOWN })) {
      const stands = walkerAt(route, steppedOut(route));
      expect([Math.floor(stands.x), Math.floor(stands.y)]).toEqual([door.x, door.y]);
      // Straight out of the wall: a step further back is inside the home.
      expect(wall.x * wall.y).toBeCloseTo(0);
      const inside = [stands.x + wall.x * 1.1, stands.y + wall.y * 1.1].map(Math.floor);
      expect(objectAt({ city: TOWN }, inside[0], inside[1])?.itemId).toBe(home.itemId);
    }
  });

  it('gives the same walks for the same town, in whatever order it was built', () => {
    const byId = (w: Walker[]) => [...w].sort((a, b) => a.id.localeCompare(b.id)).map(({ id, offset, route }) => ({ id, offset, route }));
    expect(byId(walkersOf({ city: [...TOWN].reverse() }))).toEqual(byId(walkersOf({ city: TOWN })));
  });

  it('lets the others walk on when a building is added', () => {
    const before = walkersOf({ city: TOWN });
    const after = new Map(walkersOf({ city: [...TOWN, at('flower-kiosk', 6, 4)] }).map((w) => [w.id, w]));
    expect(after.size).toBe(13);
    for (const w of before) expect(after.get(w.id)).toEqual(w);
  });

  it('keeps everyone on a path when a building or a path goes', () => {
    for (let gone = 0; gone < TOWN.length; gone++) {
      const city = TOWN.filter((_, i) => i !== gone);
      const paths = walkGraph({ city });
      for (const { route, door } of walkersOf({ city })) {
        expect(paths.has(tileKey(door.x, door.y))).toBe(true);
        expect(lotsOf(route).filter((lot) => !paths.has(lot))).toEqual([]);
      }
    }
  });
});

describe('a walk', () => {
  const towns: [string, Placed[]][] = [
    ['a small town', TOWN],
    ['a full 16 × 16 town', fullTown(16)],
    ['a full 26 × 26 town with negative lots', fullTown(26, -5)],
    ['a square of path', [...row(0, 0, 3), ...row(1, 0, 3), ...row(2, 0, 3), at('bakery', 1, 3)]],
  ];

  it.each(towns)('goes from neighbour to neighbour and turns back only in a dead end: %s', (_, city) => {
    const paths = walkGraph({ city });
    for (const { route } of walkersOf({ city })) {
      const lots = lotsOf(route);
      const wrong = lots.filter((lot, i) => {
        const before = lots[(i + lots.length - 1) % lots.length];
        const after = lots[(i + 1) % lots.length];
        const ways = paths.get(lot) ?? [];
        return !ways.includes(after) || (before === after && ways.length > 1);
      });
      expect(wrong).toEqual([]);
    }
  });

  it.each(towns)('stays on the path and never jumps: %s', (_, city) => {
    const paths = walkGraph({ city });
    // A few are enough: the big towns' loops are long.
    for (const { route } of walkersOf({ city }).slice(0, 6)) {
      let last = walkerAt(route, route.total - 0.05);
      let off = 0;
      let furthest = 0;
      follow(route, (p) => {
        if (!paths.has(tileKey(Math.floor(p.x), Math.floor(p.y)))) off++;
        furthest = Math.max(furthest, Math.hypot(p.x - last.x, p.y - last.y));
        last = p;
      });
      expect(off).toBe(0);
      // 0.05 s at the briskest pace is 0.03 lots; a U-turn swings a little faster.
      expect(furthest).toBeLessThan(0.08);
    }
  });

  it('keeps right of the middle', () => {
    // One street from west to east: heading east (+x), right is +y.
    const [{ route }] = walkersOf({ city: [...row(0, 0, 9), at('flower-kiosk', 4, 1)] });
    let seen = 0;
    follow(route, (p) => {
      if (p.x < 1 || p.x > 9) return;
      expect(Math.sign(p.y - 0.5)).toBe(p.dx);
      seen++;
    });
    expect(seen).toBeGreaterThan(100);
  });

  it('stops now and then, on the spot', () => {
    const [{ route }] = walkersOf({ city: fullTown(16) });
    let stops = 0;
    let last = walkerAt(route, 0);
    follow(route, (p) => {
      if (!p.walking && last.walking) stops++;
      if (!p.walking && !last.walking) expect([p.x, p.y]).toEqual([last.x, last.y]);
      last = p;
    });
    expect(stops).toBeGreaterThan(0);
    expect(stops).toBeLessThan(route.outs.length / 3);
  });

  it('repeats for ever, from any time', () => {
    const [{ route }] = walkersOf({ city: TOWN });
    for (const time of [0, 3.3, route.total - 0.01]) {
      const pose = walkerAt(route, time);
      for (const again of [time + route.total, time + 50 * route.total, time - route.total]) {
        const p = walkerAt(route, again);
        expect(p.x).toBeCloseTo(pose.x, 6);
        expect(p.y).toBeCloseTo(pose.y, 6);
      }
    }
  });

  it('is standing still on a path tile of its own', () => {
    const walkers = walkersOf({ city: [...street([3, 3]), at('bakery', 4, 3)] });
    expect(walkers).toHaveLength(2);
    for (const { route } of walkers) {
      for (const time of [0, 7, 1000]) expect(walkerAt(route, time)).toEqual({ x: 3.5, y: 3.5, dx: 0, dy: 1, walking: false });
    }
  });
});
