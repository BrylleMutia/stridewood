import { townObjects } from '../components/city/townScene';
import { cellsOf } from '../data/items';
import type { ItemId } from '../data/sets/types';
import type { Placed } from '../state/gameLogic';
import { lotKey } from './cityGeometry';
import { behind, type Rect } from './depthOrder';
import { homeId, residentsOf, walkerAt, walkersOf, waysIn, type Route } from './residents';
import {
  drawnAt,
  firstDrawn,
  HEART,
  heartsAt,
  HOP,
  layerCounts,
  LOOK,
  moversAfter,
  nextDoor,
  pictureOf,
  sameSpotOn,
  sameTown,
  spotAt,
  spotsOf,
  stampsAt,
  STANDING,
  strollsOf,
  takenLots,
  type Crowd,
  type Layers,
  type Mover,
  type Stroll,
} from './strolls';

jest.mock('@shopify/react-native-skia', () => ({}));

const at = (itemId: ItemId, x: number, y: number): Placed => ({ itemId, x, y });
const street = (...lots: [number, number][]) => lots.map(([x, y]) => at('cobblestone-street', x, y));
const row = (y: number, from: number, to: number) =>
  street(...Array.from({ length: to - from + 1 }, (_, i): [number, number] => [from + i, y]));

/** A ring of street with a side street, and buildings of every shape inside and around it. */
const TOWN: Placed[] = [
  ...row(0, 0, 4),
  ...row(3, 0, 4),
  ...street([0, 1], [0, 2], [4, 1], [4, 2], [5, 3], [6, 3], [7, 3]),
  at('clock-tower', 1, 1),
  at('bakery', 2, 1),
  at('grand-theater', 5, 0),
  at('corner-cafe', 1, 4),
  at('neon-diner', 5, 4),
];

const strolls = (city: Placed[], before: Stroll[] = []) => strollsOf(walkersOf({ city }), before);

/** Everyone in `list` can be on the map, and the first `out` are. */
const crowd = (list: Stroll[], out = list.length, city = TOWN): Crowd => ({ strolls: list, out, doors: waysIn({ city }), added: [] });

/** What the map works out for a town. */
function mapOf(city: Placed[], routes: Route[]) {
  const spots = spotsOf(routes);
  const scene = townObjects(city, [...spots.values()]);
  const layerOf = Object.fromEntries([...spots.keys()].map((key, i) => [key, scene.layerOf[i]]));
  return { ...scene, layerOf };
}

/** How far a beaver's picture reaches to each side, tail included, in lots along the ground. */
const WIDE = 0.23;

/** Every moment on these walks at which a beaver is on the wrong side of a building. */
function mistakes(city: Placed[]): string[] {
  const routes = walkersOf({ city }).map((w) => w.route);
  const { objects, layers, layerOf } = mapOf(city, routes);
  const boxes: Rect[] = objects.map((o) => ({ x: o.x + o.rect[0], y: o.y + o.rect[1], w: o.rect[2], d: o.rect[3] }));
  const wrong: string[] = [];
  for (const route of routes) {
    for (let time = 0; time < Math.min(route.total, 120); time += 0.11) {
      const { x, y } = walkerAt(route, time);
      const layer = layerOf[spotAt(x, y)];
      if (layer === undefined) {
        wrong.push(`no layer at ${x},${y}`);
        continue;
      }
      const body = { x: x - WIDE, y: y - WIDE, w: 2 * WIDE, d: 2 * WIDE };
      boxes.forEach((box, i) => {
        const drawnBefore = i < layers[layer];
        if (behind(body, box) && drawnBefore) wrong.push(`${objects[i].itemId} should hide the beaver at ${x},${y}`);
        if (behind(box, body) && !drawnBefore) wrong.push(`the beaver at ${x},${y} should cover ${objects[i].itemId}`);
      });
    }
  }
  return wrong;
}

/** The same random numbers in every run. */
function dice(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return (s >>> 8) % n;
  };
}

function randomTown(seed: number, size: number): Placed[] {
  const roll = dice(seed);
  const taken = new Set<number>();
  const city: Placed[] = [];
  const put = (itemId: ItemId, x: number, y: number) => {
    const lots = cellsOf(itemId).map(([dx, dy]) => [x + dx, y + dy]);
    if (lots.some(([lx, ly]) => lx >= size || ly >= size || taken.has(lotKey(lx, ly)))) return;
    for (const [lx, ly] of lots) taken.add(lotKey(lx, ly));
    city.push(at(itemId, x, y));
  };
  for (let i = 0; i < 4; i++) {
    const line = roll(size);
    for (let j = 0; j < size; j++) if (i % 2 === 0) put('cobblestone-street', j, line);
    else put('cobblestone-street', line, j);
  }
  const buildings: ItemId[] = ['grand-theater', 'corner-cafe', 'neon-diner', 'garden-shop', 'great-cherry-tree', 'brick-townhouse', 'bakery', 'lamp-post'];
  for (let i = 0; i < size * size; i++) put(buildings[roll(buildings.length)], roll(size), roll(size));
  return city;
}

describe('the drawing order', () => {
  it('puts beavers behind and in front of buildings of every shape', () => {
    expect(mistakes(TOWN)).toEqual([]);
  });

  it('is right in random towns too', () => {
    for (let seed = 1; seed <= 25; seed++) expect(mistakes(randomTown(seed, 10))).toEqual([]);
  });

  it('keeps every building, in a valid order', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const city = randomTown(seed, 14);
      const { objects, layers } = mapOf(city, walkersOf({ city }).map((w) => w.route));
      expect(objects).toHaveLength(townObjects(city).objects.length);
      const boxes = objects.map((o) => ({ x: o.x + o.rect[0], y: o.y + o.rect[1], w: o.rect[2], d: o.rect[3] }));
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => expect(behind(b, a)).toBe(false)));
      expect([...layers].sort((a, b) => a - b)).toEqual(layers);
    }
  });

  it('has no layers without beavers', () => {
    expect(townObjects(TOWN).layers).toEqual([]);
    expect(mapOf(row(0, 0, 3), []).layers).toEqual([]);
  });
});

describe('the places of a town', () => {
  it('leaves out the ones under a building, for beavers whose path was built over', () => {
    const routes = walkersOf({ city: TOWN }).map((w) => w.route);
    const taken = takenLots([at('bakery', 2, 0), at('cobblestone-street', 0, 0)]);
    expect(taken).toEqual(new Set([lotKey(2, 0), lotKey(3, 0)]));
    const all = spotsOf(routes);
    const free = spotsOf(routes, taken);
    expect(free.size).toBeLessThan(all.size);
    for (const { x, y, w, d } of free.values()) {
      expect(taken.has(lotKey(x, y)) || taken.has(lotKey(x + w - 1, y + d - 1))).toBe(false);
    }
  });

  it('leaves room in every layer for all who pass', () => {
    const list = strolls(TOWN);
    const { layers, layerOf } = mapOf(TOWN, list.map((s) => s.route));
    const counts = layerCounts(list.map((s) => s.route), layerOf, layers.length);
    const movers = moversAfter([], crowd(list), 0, true);
    for (let clock = 0; clock < 60; clock += 0.3) {
      stampsAt(movers, layerOf, layers.length, clock, 1, false).forEach((l, i) => expect(l.length).toBeLessThanOrEqual(counts[i]));
    }
  });

  it('knows a town that only came in again', () => {
    expect(sameTown(TOWN, TOWN.map((p) => ({ ...p })))).toBe(true);
    expect(sameTown(TOWN, TOWN.slice(1))).toBe(false);
    expect(sameTown(TOWN, [...TOWN.slice(1), at('bakery', 9, 9)])).toBe(false);
  });
});

describe('spotAt', () => {
  it('tells the middle of a lot from its borders, on negative lots too', () => {
    expect(spotAt(-0.5, 2.5)).toBe(lotKey(-1, 2) * 3);
    // The border between two lots is one place, from either side.
    expect(spotAt(0.9, 2.5)).toBe(spotAt(1.1, 2.5));
    expect(spotAt(0.5, -0.1)).toBe(spotAt(0.5, 0.1));
    expect(spotAt(0.9, 2.5)).not.toBe(spotAt(0.5, 2.9));
  });
});

describe('sameSpotOn', () => {
  it('finds every moment of a walk on that walk itself', () => {
    for (const { route } of strolls(TOWN)) {
      for (let time = 0; time < route.total; time += 0.37) expect(sameSpotOn(route, time, route)).toBeCloseTo(time, 6);
    }
  });

  it('is null for another way through the lot, or another lot', () => {
    const [here] = strolls([...row(0, 0, 2), at('flower-kiosk', 1, 1)]);
    const [there] = strolls([...row(5, 0, 2), at('flower-kiosk', 1, 6)]);
    expect(sameSpotOn(here.route, 1, there.route)).toBeNull();
  });

  it('knows a beaver standing on a tile of its own', () => {
    const [alone] = strolls([...street([0, 0]), at('flower-kiosk', 1, 0)]);
    const [walks] = strolls([...row(0, 0, 2), at('flower-kiosk', 1, 1)]);
    expect(sameSpotOn(alone.route, 4, alone.route)).toBe(4);
    expect(sameSpotOn(alone.route, 4, walks.route)).toBeNull();
    expect(sameSpotOn(walks.route, 4, alone.route)).toBeNull();
  });
});

describe('a changed town', () => {
  const steady = (list: Stroll[]) => moversAfter([], crowd(list), 0, true);
  const where = (m: Mover, clock: number) => walkerAt(m.route, m.fading === 'out' ? m.offset : clock + m.offset);

  it('keeps unchanged routes as the same objects', () => {
    const before = strolls(TOWN);
    const after = strolls([...TOWN, at('lamp-post', 6, 5)], before);
    after.forEach((s, i) => expect(s.route).toBe(before[i].route));
  });

  it('lets nobody jump, whichever path or building comes or goes', () => {
    const clock = 33.3;
    const before = strolls(TOWN);
    const old = steady(before);
    const changes = [
      ...TOWN.map((_, gone) => TOWN.filter((_p, i) => i !== gone)),
      ...[[8, 3], [2, 5], [0, 4], [4, 4]].map(([x, y]) => [...TOWN, ...street([x, y])]),
    ];
    let walkedOn = 0;
    for (const city of changes) {
      const next = strolls(city, before);
      const movers = moversAfter(old, crowd(next, next.length, city), clock, false);
      for (const m of movers) {
        const was = old.find((o) => o.id === m.id)!;
        if (m.fading === 'in') continue;
        const [a, b] = [where(was, clock), where(m, clock)];
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-6);
        if (m.fading === null) walkedOn++;
      }
      // Everyone who is out is there once, and nobody else stays.
      const staying = movers.filter((m) => m.fading !== 'out').map((m) => m.id);
      expect(staying.sort()).toEqual(next.map((s) => s.id).sort());
    }
    // Most of them don't even fade.
    expect(walkedOn).toBeGreaterThan((changes.length * before.length) / 2);
  });

  it('fades beavers in and out where they are, and forgets the ones that left', () => {
    const [one, ...others] = strolls(TOWN);
    const moved = moversAfter(steady([one, ...others]), crowd(others), 5, false);
    expect(moved.filter((m) => m.fading === 'out').map((m) => m.id)).toEqual([one.id]);
    const back = moversAfter(moved, crowd([one, ...others]), 6, false);
    expect(back.filter((m) => m.fading === 'out')).toEqual([]);
    expect(back.filter((m) => m.fading === 'in').map((m) => m.id)).toEqual([one.id]);
  });

  it('shows another town at once', () => {
    const list = strolls(TOWN);
    const movers = moversAfter(steady(strolls([...row(0, 0, 2), at('bakery', 0, 1)])), crowd(list), 9, true);
    expect(movers.map((m) => m.id)).toEqual(list.map((s) => s.id));
    expect(movers.every((m) => m.fading === null)).toBe(true);
  });
});

describe('the first drawing of a changed town', () => {
  const clock = 33.3;
  const before = strolls(TOWN);
  const old = moversAfter([], crowd(before), 0, true);
  const { layers, layerOf } = mapOf(TOWN, before.map((s) => s.route));
  const order: Layers = { layerOf, layers: layers.length };
  const spot = ({ x, y }: { x: number; y: number }) => `${x.toFixed(4)} ${y.toFixed(4)}`;
  const built = [...TOWN, at('clock-tower', 6, 4)];
  const kiosk = [...TOWN, at('flower-kiosk', 3, 2)];
  const moved = [...TOWN.filter((p) => p.itemId !== 'clock-tower'), at('clock-tower', 6, 4)];

  /** The town as the map draws it once it has changed to `city`, and how many each layer has room for. */
  function changed(city: Placed[]) {
    const next = strolls(city, before);
    const routes = next.map((s) => s.route);
    const left = before.map((s) => s.route).filter((r) => !routes.includes(r));
    const spots = new Map([...spotsOf(left, takenLots(city)), ...spotsOf(routes)]);
    const scene = townObjects(city, [...spots.values()]);
    const layerIn = Object.fromEntries([...spots.keys()].map((key, i) => [key, scene.layerOf[i]]));
    const town = { ...crowd(next, next.length, city), layerOf: layerIn, layers: scene.layers.length };
    return { town, room: layerCounts([...routes, ...left], layerIn, scene.layers.length) };
  }

  for (const [name, city] of [['build', built], ['build between beavers', kiosk], ['move', moved]] as const) {
    for (const still of [false, true]) {
      it(`has everyone who was out where they were, after a ${name}${still ? ' with reduced motion' : ''}`, () => {
        const was = drawnAt(old, order, clock, 1, still).flat();
        const { town, room } = changed(city);
        const drawn = firstDrawn(old, town, clock, false, [], still);
        const seen = drawn.flat().filter((s) => s.opacity === 1);
        expect(was).toHaveLength(before.length);
        expect(seen.map(spot).sort()).toEqual(was.map(spot).sort());
        drawn.slice(0, town.layers).forEach((layer, i) => expect(layer.length).toBeLessThanOrEqual(room[i]));
      });
    }
  }

  it('doesn’t have those yet who move in', () => {
    const { town } = changed(built);
    const home = homeId(at('clock-tower', 6, 4));
    expect(town.strolls.some((s) => s.id.startsWith(`${home}:`))).toBe(true);
    expect(firstDrawn(old, town, clock, false, [home], false).flat()).toHaveLength(before.length);
  });

  it('has everyone when a city opens', () => {
    const drawn = firstDrawn([], { ...crowd(before), ...order }, 0, true, [], false).flat();
    expect(drawn.map((s) => s.opacity)).toEqual(new Array(before.length).fill(1));
  });
});

describe('moving in', () => {
  const HOME = 'grand-theater:5,0';
  const before = strolls(TOWN.filter((p) => p.itemId !== 'grand-theater'));
  const after = strolls(TOWN, before);
  const { layers, layerOf } = mapOf(TOWN, after.map((s) => s.route));
  const start = 20;
  const movers = moversAfter(moversAfter([], crowd(before), 0, true), crowd(after), start, false, [HOME]);
  const comers = movers.filter((m) => m.arrives !== null);
  const only = (m: Mover, clock: number, fade = 1) => stampsAt([m], layerOf, layers.length, clock, fade, false).flat()[0];

  it('is for the beavers of the new home only, one after the other', () => {
    expect(comers.map((m) => m.id)).toEqual(Array.from({ length: 6 }, (_, i) => `${HOME}:${i}`));
    comers.slice(1).forEach((m, i) => expect(m.arrives!).toBeGreaterThan(comers[i].arrives!));
    expect(movers.filter((m) => m.arrives === null).every((m) => m.fading === null)).toBe(true);
    // Nobody said they would come: they're simply there.
    const added = residentsOf({ city: TOWN }).homes.map(homeId);
    expect(moversAfter([], { ...crowd(after), added }, start, false).every((m) => m.fading === 'in' && m.arrives === null)).toBe(true);
    expect(moversAfter([], crowd(after), start, true, [HOME]).every((m) => m.arrives === null)).toBe(true);
  });

  it('hops from the wall to the door, looks at the player and walks on, without a jump', () => {
    for (const m of comers) {
      const out = m.arrives!;
      expect(only(m, out - 0.01)).toBeUndefined();
      const lands = only(m, out + HOP + 0.01);
      expect(only(m, out + HOP / 2).y).toBeLessThan(lands.y - 1);
      expect(only(m, out + HOP + LOOK - 0.01)).toEqual(lands);
      expect(lands.picture).toBe(STANDING);
      expect(only(m, out + HOP + LOOK + 0.5)).not.toMatchObject({ x: lands.x, y: lands.y });
      let last = only(m, out + 0.01);
      for (let t = 0.02; t < 6; t += 0.01) {
        const now = only(m, out + t);
        expect(Math.hypot(now.x - last.x, now.y - last.y)).toBeLessThan(0.3);
        last = now;
      }
    }
  });

  it('shows one heart each, for a moment', () => {
    const [m] = comers;
    const hearts = (t: number) => heartsAt([m], m.arrives! + t, 1);
    expect(hearts(0)).toEqual([]);
    expect(hearts(0.8)).toMatchObject([{ picture: HEART, opacity: 1 }]);
    expect(hearts(1.2)[0].y).toBeLessThan(hearts(0.8)[0].y);
    expect(hearts(2)).toEqual([]);
    expect(heartsAt(movers.filter((o) => o.arrives === null), start + 1, 1)).toEqual([]);
  });

  it('goes on when the town changes meanwhile', () => {
    const more = strolls([...TOWN, at('flower-kiosk', 6, 4)], after);
    for (const at of [0.1, 0.6, 1.2, 2]) {
      const clock = start + at;
      const next = moversAfter(movers, crowd(more), clock, false);
      for (const m of comers) {
        const same = next.find((o) => o.id === m.id)!;
        for (const later of [0, 0.3, 1.5]) {
          const [a, b] = [only(m, clock + later), only(same, clock + later)];
          // Not out yet in one town: not in the other either.
          expect(b === undefined).toBe(a === undefined);
          if (a) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-6);
        }
      }
    }
  });

  it('is taken back by Undo: who is out fades, who isn’t never shows', () => {
    const clock = comers[1].arrives! + 0.3;
    const undone = moversAfter(movers, crowd(before), clock, false).filter((m) => m.id.startsWith(HOME));
    expect(undone.map((m) => [m.id, m.fading])).toEqual([[`${HOME}:0`, 'out'], [`${HOME}:1`, 'out']]);
    expect(only(undone[1], clock, 0.5)).toMatchObject({ x: only(comers[1], clock).x, opacity: 0.5 });
  });
});

describe('more or fewer beavers out', () => {
  const all = strolls(TOWN);
  const { layers, layerOf } = mapOf(TOWN, all.map((s) => s.route));
  const only = (m: Mover, clock: number) => stampsAt([m], layerOf, layers.length, clock, 1, false).flat()[0];
  const ids = (list: { id: string }[]) => list.map((m) => m.id);
  const after = (movers: Mover[], out: number, clock: number, still = false) => moversAfter(movers, crowd(all, out), clock, false, [], still);
  const seen = (movers: Mover[], clock: number) => stampsAt(movers, layerOf, layers.length, clock, 1, false).flat().length;
  const quarter = moversAfter([], crowd(all, 3), 0, true);
  /** By then everyone has passed a door. */
  const LATER = 500;

  it('shows the right number at once in a town that opens', () => {
    expect(ids(quarter)).toEqual(ids(all.slice(0, 3)));
    expect(quarter.every((m) => m.arrives === null && m.leaves === null)).toBe(true);
  });

  it('brings the next ones out of their doors, one by one and without hearts', () => {
    const movers = after(quarter, 7, 10);
    expect(ids(movers.slice(0, 3))).toEqual(ids(quarter));
    movers.slice(0, 3).forEach((m, i) => {
      expect(only(m, 12).x).toBeCloseTo(only(quarter[i], 12).x);
      expect(only(m, 12).y).toBeCloseTo(only(quarter[i], 12).y);
    });
    const comers = movers.slice(3);
    expect(ids(comers)).toEqual(ids(all.slice(3, 7)));
    comers.slice(1).forEach((m, i) => expect(m.arrives!).toBeGreaterThan(comers[i].arrives!));
    expect(seen(movers, 10)).toBe(3);
    expect(seen(movers, 20)).toBe(7);
    for (let clock = 10; clock < 20; clock += 0.1) expect(heartsAt(movers, clock, 1)).toEqual([]);
  });

  it('sends the last ones home through a door, while the others walk on', () => {
    const full = moversAfter([], crowd(all), 0, true);
    for (const clock of [0, 3.3, 47.1]) {
      const movers = after(full, 3, clock);
      expect(movers.filter((m) => m.leaves === null).map((m) => m.id)).toEqual(ids(quarter));
      expect(movers).toHaveLength(all.length);
      expect(seen(movers, clock)).toBe(all.length);
      expect(seen(movers, clock + LATER)).toBe(3);
      for (const m of movers) {
        const old = full.find((o) => o.id === m.id)!;
        const leaves = m.leaves?.at ?? clock + 5;
        // Its walk goes on as before, until it hops.
        for (const t of [clock, (clock + leaves) / 2, leaves]) {
          const [a, b] = [only(old, t), only(m, t)];
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-6);
        }
      }
    }
  });

  it('hops from the path to the wall, without a jump, and is gone', () => {
    const boxes = residentsOf({ city: TOWN }).homes.flatMap((h) => cellsOf(h.itemId).map(([x, y]) => lotKey(h.x + x, h.y + y)));
    for (const m of after(moversAfter([], crowd(all), 0, true), 1, 5).slice(1)) {
      const { at, wall } = m.leaves!;
      const pose = walkerAt(m.route, m.offset + at);
      expect(wall.x * wall.y).toBeCloseTo(0);
      // A step further is inside a home.
      expect(boxes).toContain(lotKey(Math.floor(pose.x + wall.x * 1.1), Math.floor(pose.y + wall.y * 1.1)));
      let last = only(m, at - 0.05);
      for (let t = -0.04; t < HOP - 0.005; t += 0.01) {
        const now = only(m, at + t);
        expect(Math.hypot(now.x - last.x, now.y - last.y)).toBeLessThan(0.5);
        last = now;
      }
      expect(only(m, at + HOP / 2).picture).not.toBe(STANDING);
      expect(only(m, at + HOP + 0.01)).toBeUndefined();
    }
  });

  it('takes the first door on the way, and never waits for more than one round', () => {
    const doors = waysIn({ city: TOWN });
    for (const s of all) {
      for (let time = 0; time < s.route.total * 2; time += 0.7) {
        const door = nextDoor(s, time, doors);
        expect(door.time).toBeGreaterThanOrEqual(time);
        expect(door.time - time).toBeLessThanOrEqual(s.route.total + 1e-6);
        const own = nextDoor(s, time, {});
        expect(door.time).toBeLessThanOrEqual(own.time + 1e-6);
      }
    }
  });

  it('changes its mind on the way home, and comes out again after it', () => {
    const going = after(moversAfter([], crowd(all), 0, true), 3, 5);
    const last = going.find((m) => m.id === all[6].id)!;
    const stay = after(going, 7, 5 + 0.01).find((m) => m.id === last.id)!;
    expect(stay.leaves).toBeNull();
    expect(stay.arrives).toBeNull();
    // Halfway through the door: it goes in, and is the one that comes out again.
    const again = after(going, 7, last.leaves!.at + HOP / 2).filter((m) => m.id === last.id);
    expect(again.map((m) => [m.leaves !== null, m.arrives !== null])).toEqual([[true, false], [false, true]]);
    // It doesn't fade in again on the way.
    expect(again[0].fading).toBeNull();
    expect(after(again, 7, LATER).filter((m) => m.id === last.id)).toHaveLength(1);
  });

  it('forgets those who haven’t come out yet when they aren’t needed any more', () => {
    const coming = after(quarter, 9, 10);
    const second = coming[4].arrives!;
    const movers = after(coming, 3, second + 0.05);
    expect(ids(movers)).toEqual(ids(all.slice(0, 5)));
    expect(movers.slice(3).every((m) => m.leaves !== null)).toBe(true);
  });

  it('comes and goes at once with reduced motion', () => {
    const more = after(quarter, 8, 0, true);
    expect(more).toHaveLength(8);
    expect(more.every((m) => m.arrives === null && m.leaves === null)).toBe(true);
    expect(ids(after(more, 3, 0, true))).toEqual(ids(quarter));
  });

  it('greets with everyone who moves in, and then has the right number again', () => {
    const HOME = 'grand-theater:5,0';
    const list = strollsOf(walkersOf({ city: TOWN }, [HOME]), all);
    const old = moversAfter([], crowd(strolls(TOWN.filter((p) => p.itemId !== 'grand-theater')), 2), 0, true);
    const movers = moversAfter(old, crowd(list, 3), 10, false, [HOME]);
    const comers = movers.filter((m) => m.heart);
    expect(comers).toHaveLength(6);
    expect(comers.filter((m) => m.leaves !== null)).toHaveLength(3);
    // The surplus goes back in through the door it came out of.
    for (const m of comers) {
      expect(heartsAt([m], m.arrives! + 0.8, 1)).toHaveLength(1);
      if (m.leaves) expect(m.leaves).toEqual({ at: m.arrives! + HOP + LOOK, wall: m.wall });
    }
    expect(seen(movers, 10 + LATER)).toBe(3);
  });

  it('fades someone whose home or path is gone', () => {
    const full = moversAfter([], crowd(all), 0, true);
    const city = TOWN.filter((p) => p.itemId !== 'corner-cafe');
    const movers = moversAfter(full, crowd(strolls(city, all), 2, city), 5, false);
    expect(movers.filter((m) => m.fading === 'out').map((m) => m.id.split(':')[0])).toEqual(['corner-cafe', 'corner-cafe', 'corner-cafe']);
  });
});

describe('stampsAt', () => {
  const list = strolls(TOWN);
  const { layers, layerOf } = mapOf(TOWN, list.map((s) => s.route));
  const movers = moversAfter([], crowd(list), 0, true);

  it('draws everyone once, back to front in each layer', () => {
    for (let clock = 0; clock < 60; clock += 0.7) {
      const stamps = stampsAt(movers, layerOf, layers.length, clock, 1, false);
      expect(stamps.flat()).toHaveLength(list.length);
      for (const layer of stamps) expect(layer.map((s) => s.y)).toEqual(layer.map((s) => s.y).sort((a, b) => a - b));
    }
  });

  it('fades only those who come or go', () => {
    const some = movers.map((m, i): Mover => ({ ...m, fading: i === 0 ? 'in' : i === 1 ? 'out' : null }));
    const opacities = (fade: number) => stampsAt(some, layerOf, layers.length, 1, fade, false).flat().map((s) => s.opacity).sort();
    expect(opacities(0.25).slice(0, 2)).toEqual([0.25, 0.75]);
    expect(opacities(1)).toEqual(new Array(list.length - 1).fill(1));
  });

  it('stands everyone still with reduced motion', () => {
    expect(new Set(stampsAt(movers, layerOf, layers.length, 0, 1, true).flat().map((s) => s.picture))).toEqual(new Set([STANDING]));
  });

  it('faces the way they walk, and the player while they rest', () => {
    const pose = { x: 0, y: 0, dx: 0, dy: 0, walking: true };
    const facing = (dx: number, dy: number) => Math.floor(pictureOf({ ...pose, dx, dy }, 1, 2) / 3);
    expect([facing(0, -1), facing(1, 0), facing(0, 1), facing(-1, 0)]).toEqual([0, 1, 2, 3]);
    expect(pictureOf({ ...pose, dx: 1, walking: false }, 1, 2)).toBe(STANDING);
  });
});
