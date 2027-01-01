import { cellsOf } from '../data/items';
import { addCards, boundsOf, fits, initialData, placeItem, type GameData } from '../state/gameLogic';
import { lotKey } from './cityGeometry';
import {
  buttonArea,
  buttonSpot,
  confirmLabel,
  ghostHint,
  hitsBox,
  landing,
  lineLots,
  lotOwners,
  markTap,
  panToKeep,
  pathTap,
  placeTap,
  planBuilding,
  planLine,
  tilesOnLine,
  tilesToPutBack,
  undoLots,
} from './placePreview';

const xs = (lots: { x: number; y: number }[]) => lots.map((l) => `${l.x},${l.y}`);

/** A 16×16 city with `cards` path cards of Cobblestone Street (4 tiles each) and a lamp post at (3, 0). */
function city(cards: number): GameData {
  const s = addCards(initialData(), [
    ...Array.from({ length: cards }, () => ({ item: { id: 'cobblestone-street' as const }, foil: false })),
    { item: { id: 'lamp-post' as const }, foil: false },
  ]);
  return placeItem(s, 'lamp-post', 3, 0)!;
}

describe('placeTap (buildings)', () => {
  it('shows a building first and builds it on a second tap on the same lot', () => {
    expect(placeTap(null, { x: 3, y: 4 })).toBe('show');
    expect(placeTap({ x: 3, y: 4 }, { x: 3, y: 4 })).toBe('build');
  });

  it('moves the ghost when another lot is tapped', () => {
    expect(placeTap({ x: 3, y: 4 }, { x: 4, y: 4 })).toBe('show');
  });

  it('handles the negative lots of an expanded city', () => {
    expect(placeTap({ x: -2, y: -5 }, { x: -2, y: -5 })).toBe('build');
  });
});

describe('lineLots', () => {
  it('runs along a row or a column, from the start, either way', () => {
    expect(xs(lineLots({ x: 1, y: 2 }, { x: 4, y: 2 }))).toEqual(['1,2', '2,2', '3,2', '4,2']);
    expect(xs(lineLots({ x: 1, y: 2 }, { x: 1, y: 0 }))).toEqual(['1,2', '1,1', '1,0']);
    expect(xs(lineLots({ x: -3, y: -1 }, { x: -5, y: -1 }))).toEqual(['-3,-1', '-4,-1', '-5,-1']);
  });

  it('snaps a diagonal end to the longer axis, along x on a tie', () => {
    expect(xs(lineLots({ x: 0, y: 0 }, { x: 3, y: 1 }))).toEqual(['0,0', '1,0', '2,0', '3,0']);
    expect(xs(lineLots({ x: 0, y: 0 }, { x: 1, y: -2 }))).toEqual(['0,0', '0,-1', '0,-2']);
    expect(xs(lineLots({ x: 0, y: 0 }, { x: 2, y: 2 }))).toEqual(['0,0', '1,0', '2,0']);
  });

  it('is the start alone when both ends are the same lot', () => {
    expect(xs(lineLots({ x: 5, y: 5 }, { x: 5, y: 5 }))).toEqual(['5,5']);
  });
});

describe('pathTap', () => {
  const start = { x: 0, y: 0 };
  const line = { start, end: { x: 4, y: 0 } };

  it('starts a line, then sets its end, or builds the start lot alone when tapped again', () => {
    expect(pathTap(null, start)).toBe('start');
    expect(pathTap({ start }, { x: 4, y: 1 })).toBe('end');
    expect(pathTap({ start }, start)).toBe('build-one');
  });

  it('builds on a tap anywhere on the line, and begins anew off it', () => {
    expect(pathTap(line, { x: 0, y: 0 })).toBe('build');
    expect(pathTap(line, { x: 2, y: 0 })).toBe('build');
    expect(pathTap(line, { x: 4, y: 0 })).toBe('build');
    expect(pathTap(line, { x: 2, y: 1 })).toBe('start');
    expect(pathTap(line, { x: 5, y: 0 })).toBe('start');
  });
});

describe('planLine', () => {
  it('skips taken lots and gives every free lot a tile when there are enough', () => {
    const plan = planLine(city(2), 'cobblestone-street', { start: { x: 0, y: 0 }, end: { x: 5, y: 0 } });
    expect(xs(plan.build)).toEqual(['0,0', '1,0', '2,0', '4,0', '5,0']);
    expect(plan.missing).toEqual([]);
  });

  it('hands the tiles out from the start when short, the rest missing', () => {
    const plan = planLine(city(1), 'cobblestone-street', { start: { x: 6, y: 0 }, end: { x: 0, y: 0 } });
    expect(xs(plan.build)).toEqual(['6,0', '5,0', '4,0', '2,0']);
    expect(xs(plan.missing)).toEqual(['1,0', '0,0']);
  });

  it('shows the start alone before an end is tapped, missing when none are left', () => {
    expect(xs(planLine(city(1), 'cobblestone-street', { start: { x: 0, y: 5 } }).build)).toEqual(['0,5']);
    const none = planLine(city(0), 'cobblestone-street', { start: { x: 0, y: 5 } });
    expect(none.build).toEqual([]);
    expect(xs(none.missing)).toEqual(['0,5']);
  });
});

describe('planBuilding', () => {
  it('is every lot of the footprint, green where it fits and red where it does not', () => {
    const s = addCards(city(0), [{ item: { id: 'bakery' }, foil: false }]);
    expect(xs(planBuilding(s, 'bakery', { x: 0, y: 0 }).build)).toEqual(['0,0', '1,0']);
    const blocked = planBuilding(s, 'bakery', { x: 2, y: 0 }); // its right half is on the lamp post
    expect(blocked.build).toEqual([]);
    expect(xs(blocked.missing)).toEqual(['2,0', '3,0']);
  });
});

describe('ghostHint', () => {
  const lots = (n: number) => Array.from({ length: n }, (_, x) => ({ x, y: 0 }));
  const plan = (build: number, missing: number) => ({ build: lots(build), missing: lots(missing) });

  it('asks for a second tap on a building that fits, another lot otherwise', () => {
    expect(ghostHint('building', plan(2, 0), false)).toBe('Tap again to build, or hold to move');
    expect(ghostHint('building', plan(0, 2), false)).toBe('Doesn’t fit here. Tap another lot');
  });

  it('walks a path line through start, end and short of tiles', () => {
    expect(ghostHint('path', plan(1, 0), false)).toBe('Tap again for one tile, or tap where the path ends');
    expect(ghostHint('path', plan(1, 0), true)).toBe('Tap the path to build 1 tile');
    expect(ghostHint('path', plan(6, 0), true)).toBe('Tap the path to build 6 tiles');
    expect(ghostHint('path', plan(4, 3), true)).toBe('4 of 7 tiles on hand. Tap the path to build them');
    expect(ghostHint('path', plan(0, 3), true)).toBe('No tiles left to lay');
    expect(ghostHint('path', plan(0, 0), true)).toBe('Every lot on this line is taken. Tap another lot');
  });
});

describe('hitsBox', () => {
  // A 2×1 building, 6 units tall, anchored on lot (1, 1).
  const box = { x0: 4, y0: 4, x1: 12, y1: 8, height: 6 };

  it('is hit on its ground, and on the walls and roof drawn over the lots behind it', () => {
    expect(hitsBox(5, 5, box)).toBe(true);
    expect(hitsBox(0, 0, box)).toBe(true); // 4 to 6 units up its back corner
    expect(hitsBox(-1, -1, box)).toBe(true);
  });

  it('is missed above its roof, in front of it and beside it', () => {
    expect(hitsBox(-3, -3, box)).toBe(false);
    expect(hitsBox(13, 9, box)).toBe(false);
    expect(hitsBox(14, 5, box)).toBe(false);
    expect(hitsBox(5, 9, box)).toBe(false);
  });

  it('is only its ground when flat', () => {
    expect(hitsBox(5, 5, { ...box, height: 0 })).toBe(true);
    expect(hitsBox(3, 3, { ...box, height: 0 })).toBe(false);
  });
});

describe('landing', () => {
  const cells = (id: Parameters<typeof cellsOf>[0]) => cellsOf(id).flat();

  it('agrees with fits on every lot, for each footprint, on a grown lawn too', () => {
    const start = placeItem(addCards(city(0), [{ item: { id: 'bakery' }, foil: false }]), 'bakery', 6, 6)!;
    const grown = {
      ...start,
      activeCityId: 'a',
      cities: [{ id: 'a', name: '', lots: 0, bounds: { x: -5, y: 0, w: 21, h: 16 }, expansions: 1 }],
    } as unknown as GameData;
    expect(boundsOf(grown).x).toBe(-5);
    for (const s of [start, grown]) {
      const owners = lotOwners(s.city);
      for (const id of ['lamp-post', 'bakery', 'corner-cafe', 'grand-theater', 'great-cherry-tree'] as const) {
        for (let x = -7; x < 18; x++) {
          for (let y = -2; y < 18; y++) {
            expect([id, x, y, landing(cells(id), x, y, boundsOf(s), owners) === 'free']).toEqual([id, x, y, fits(s, id, x, y)]);
          }
        }
      }
    }
  });

  it('tells a taken lot from one off the lawn, and ignores the object being moved', () => {
    const s = city(0); // a lamp post on (3, 0)
    const owners = lotOwners(s.city);
    expect(landing(cells('bakery'), 2, 0, boundsOf(s), owners)).toBe('taken');
    expect(landing(cells('bakery'), 15, 0, boundsOf(s), owners)).toBe('off');
    expect(landing(cells('lamp-post'), 3, 0, boundsOf(s), owners, lotKey(3, 0))).toBe('free');
  });
});

describe('buttonSpot', () => {
  const size = { w: 96, h: 44 };
  const free = { left: 12, top: 56, right: 300, bottom: 400 };
  const spot = (above: [number, number], below: [number, number]) =>
    buttonSpot({ x: above[0], y: above[1] }, { x: below[0], y: below[1] }, size, free);

  it('is centred above the ghost', () => {
    expect(spot([150, 200], [150, 260])).toEqual({ x: 102, y: 148 });
  });

  it('goes below it when the top has no room', () => {
    expect(spot([150, 90], [150, 160])).toEqual({ x: 102, y: 168 });
  });

  it('stays reachable for a ghost near or past any edge', () => {
    expect(spot([5, 200], [5, 260]).x).toBe(12);
    expect(spot([390, 200], [390, 260]).x).toBe(204);
    expect(spot([150, 900], [150, 960]).y).toBe(356);
    expect(spot([150, -300], [150, -240]).y).toBe(56);
    // Zoomed in so far that neither side has room.
    expect(spot([150, 20], [150, 390]).y).toBe(56);
  });
});

describe('buttonArea', () => {
  const size = { w: 98, h: 44 };
  const map = { w: 339, h: 328 };
  /** The hint's bottom edge: 10.5 from the top, 7 of padding above and below, and lines of 16 dp at font size 1. */
  const hint = (lines: number, fontScale: number) => Math.ceil(10.5 + 14 + lines * 16 * fontScale);
  /** Where the buttons go for a ghost whose top and bottom edges are at these heights. */
  const y = (hintBottom: number, above: number, below: number) =>
    buttonSpot({ x: 150, y: above }, { x: 150, y: below }, size, buttonArea(map, hintBottom, 149)).y;

  it('is the same under any hint with one line, also at font size 1.3', () => {
    for (const bottom of [0, hint(1, 1), hint(1, 1.3)]) {
      expect(buttonArea(map, bottom, 149)).toEqual({ left: 12, top: 56, right: 267, bottom: 171 });
    }
  });

  it('keeps the buttons clear of a taller hint, for a ghost anywhere', () => {
    for (const bottom of [hint(2, 1), hint(2, 1.3), hint(3, 1.3)]) {
      for (let above = -200; above <= 400; above += 5) {
        for (const height of [20, 60, 200]) expect(y(bottom, above, above + height)).toBeGreaterThanOrEqual(bottom + 8);
      }
    }
  });

  it('sends them below the ghost when a taller hint takes the room above it', () => {
    expect(y(hint(1, 1.3), 110, 115)).toBe(58);
    expect(y(hint(2, 1.3), 110, 115)).toBe(123);
  });

  it('has less room than a button when large text fills a short map', () => {
    const { top, bottom } = buttonArea({ w: 339, h: 286 }, hint(2, 2), 194);
    expect(bottom - top).toBeLessThan(size.h);
  });
});

describe('confirmLabel', () => {
  const lots = (n: number) => Array.from({ length: n }, (_, x) => ({ x, y: 0 }));

  it('names what gets built, with the number of tiles for a longer path', () => {
    expect(confirmLabel('Bakery', 'building', { build: lots(2), missing: [] })).toBe('Build Bakery here');
    expect(confirmLabel('Brick Sidewalk', 'path', { build: lots(1), missing: [] })).toBe('Build Brick Sidewalk here');
    expect(confirmLabel('Brick Sidewalk', 'path', { build: lots(4), missing: lots(2) })).toBe('Build 4 Brick Sidewalk tiles');
  });
});

describe('markTap', () => {
  const start = { x: 1, y: 1 };
  const end = { x: 4, y: 3 };

  it('sets the end, and moves it on a tap beside the line', () => {
    expect(markTap({ start }, { x: 4, y: 1 })).toBe('end');
    expect(markTap({ start, end }, { x: 6, y: 1 })).toBe('end');
    // The line runs along row 1, so the lot tapped for its end isn't on it.
    expect(markTap({ start, end }, end)).toBe('end');
  });

  it('puts the line away on a tap on it, except on its start', () => {
    expect(markTap({ start, end }, { x: 2, y: 1 })).toBe('putAway');
    expect(markTap({ start, end }, { x: 4, y: 1 })).toBe('putAway');
    expect(markTap({ start, end }, start)).toBe('cancel');
    expect(markTap({ start }, start)).toBe('cancel');
  });
});

describe('tilesOnLine', () => {
  const s: Pick<GameData, 'city'> = {
    city: [
      { itemId: 'boardwalk-planks', x: 3, y: 0 },
      { itemId: 'cobblestone-street', x: -1, y: 0 },
      { itemId: 'lamp-post', x: 1, y: 0 },
      { itemId: 'bakery', x: 4, y: 0 },
      { itemId: 'cobblestone-street', x: -1, y: 2 },
    ],
  };
  const start = { x: -1, y: 0 };

  it('is every path tile from the start on, of any type, and nothing else', () => {
    expect(tilesOnLine(s, { start, end: { x: 6, y: 1 } }).map((t) => `${t.itemId} ${t.x},${t.y}`)).toEqual([
      'cobblestone-street -1,0',
      'boardwalk-planks 3,0',
    ]);
    expect(xs(tilesOnLine(s, { start, end: { x: -1, y: 5 } }))).toEqual(['-1,0', '-1,2']);
    expect(xs(tilesOnLine(s, { start }))).toEqual(['-1,0']);
  });
});

describe('tilesToPutBack', () => {
  const taken = {
    cityId: null,
    tiles: [
      { itemId: 'cobblestone-street', x: 2, y: 0 },
      { itemId: 'boardwalk-planks', x: 1, y: 0 },
      { itemId: 'cobblestone-street', x: 3, y: 0 },
      { itemId: 'cobblestone-street', x: 4, y: 0 },
    ] as GameData['city'],
  };

  it('is what still fits, per type, in the same city', () => {
    // The lamp post stands on (3, 0), and no planks are left.
    expect(tilesToPutBack(city(1), taken)).toEqual([{ itemId: 'cobblestone-street', lots: [{ x: 2, y: 0 }, { x: 4, y: 0 }] }]);
    expect(tilesToPutBack({ ...city(1), activeCityId: 'b' }, taken)).toEqual([]);
  });
});

describe('undoLots', () => {
  const built = { cityId: 'a', itemId: 'cobblestone-street', lots: [{ x: 0, y: 0 }, { x: 1, y: 0 }] } as const;
  const s = {
    activeCityId: 'a',
    cities: [],
    city: [
      { itemId: 'cobblestone-street', x: 0, y: 0 },
      { itemId: 'cobblestone-street', x: 1, y: 0 },
    ] as GameData['city'],
  };

  it('is every built lot while it still holds what was built', () => {
    expect(xs(undoLots(s, { ...built, lots: [...built.lots] }))).toEqual(['0,0', '1,0']);
  });

  it('drops lots that were cleared or rebuilt, and all of them in another city', () => {
    const b = { ...built, lots: [...built.lots] };
    expect(xs(undoLots({ ...s, city: [{ itemId: 'lamp-post', x: 1, y: 0 }] }, b))).toEqual([]);
    expect(xs(undoLots({ ...s, city: s.city.slice(1) }, b))).toEqual(['1,0']);
    expect(undoLots({ ...s, activeCityId: 'b' }, b)).toEqual([]);
  });
});

describe('panToKeep', () => {
  // The camera in CityMap: screen = middle + pan + zoom × (content − middle).
  const content = (at: number, extent: number, pan: number, zoom: number) => (at - extent / 2 - pan) / zoom + extent / 2;

  it('keeps the tapped point still, from any pan and zoom', () => {
    for (const [at, pan, from, to] of [[200, 0, 1, 1.8], [40, 0, 1, 1.8], [350, -60, 1.2, 1.8], [10, 35, 0.7, 2.9]]) {
      const next = panToKeep(at, 400, pan, from, to);
      expect(content(at, 400, next, to)).toBeCloseTo(content(at, 400, pan, from), 10);
      // Halfway along a shared spring as well.
      const [p, z] = [(pan + next) / 2, (from + to) / 2];
      expect(content(at, 400, p, z)).toBeCloseTo(content(at, 400, pan, from), 10);
    }
  });

  it('does not pan for a tap in the middle of a centred map', () => {
    expect(panToKeep(200, 400, 0, 1, 1.8)).toBeCloseTo(0, 10);
  });
});
