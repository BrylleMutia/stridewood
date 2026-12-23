import { type Bounds, CITY_SIDES, expandedBounds, expandStrip, START_BOUNDS } from '../state/gameLogic';
import { COS30, TILE } from './cityGeometry';
import { FOREST_DEPTH, FOREST_GAP, forestTrees, pinePath, type ForestTree } from './cityForest';

const LAWNS: [string, Bounds][] = [
  ['16×16', START_BOUNDS],
  ['26×16', { x: -5, y: 0, w: 26, h: 16 }],
  ['16×26', { x: 0, y: -5, w: 16, h: 26 }],
  ['26×26', { x: -5, y: -5, w: 26, h: 26 }],
];

/** Lots past a new strip where a tree may still go: the gap, plus front trees left too short to draw. */
const NEXT_TO = 3;

const key = (t: ForestTree) => `${t.lx},${t.ly}`;

/** Straight-line lots between a tree's lot and a rectangle of lots (0 = standing on it). */
function lotsFrom(r: Bounds, t: ForestTree): number {
  const dx = Math.max(r.x - t.lx, t.lx - (r.x + r.w - 1), 0);
  const dy = Math.max(r.y - t.ly, t.ly - (r.y + r.h - 1), 0);
  return Math.hypot(dx, dy);
}

/** Whether a point of the drawing shows one of these lots (`project` undone, at ground level). */
function shows(r: Bounds, sx: number, sy: number): boolean {
  const across = sx / COS30;
  const [x, y] = [(sy + across / 2) / TILE, (sy - across / 2) / TILE];
  return x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;
}

/** The drawn outline reaches over these lots from the viewer's side (a tree behind them is covered instead). */
function reachesOver(r: Bounds, t: ForestTree): boolean {
  const numbers = pinePath(t.x, t.y, t.h, true).match(/-?[\d.]+/g)!.map(Number);
  for (let i = 0; i < numbers.length; i += 2) {
    const [sx, sy] = [numbers[i], numbers[i + 1]];
    if (!shows(r, sx, sy)) continue;
    let behind = false;
    for (let down = 0; down < 150 && !behind; down += 0.5) behind = shows(r, sx, t.y + down);
    if (!behind) return true;
  }
  return false;
}

describe.each(LAWNS)('the forest around a %s lawn', (_name, lawn) => {
  const trees = forestTrees([lawn]);

  it('stands on every side, clear of the lawn and the gap around it', () => {
    expect(trees.filter((t) => t.lx < lawn.x).length).toBeGreaterThan(50);
    expect(trees.filter((t) => t.ly < lawn.y).length).toBeGreaterThan(50);
    expect(trees.filter((t) => t.lx >= lawn.x + lawn.w).length).toBeGreaterThan(50);
    expect(trees.filter((t) => t.ly >= lawn.y + lawn.h).length).toBeGreaterThan(50);
    for (const t of trees) {
      expect(lotsFrom(lawn, t)).toBeGreaterThan(FOREST_GAP);
      expect(lotsFrom(lawn, t)).toBeLessThanOrEqual(FOREST_DEPTH);
    }
  });

  it('never reaches over the lawn from the front', () => {
    expect(trees.filter((t) => reachesOver(lawn, t))).toEqual([]);
  });

  it('gets paler with distance, down to the last shade', () => {
    const shades = [...trees].sort((a, b) => lotsFrom(lawn, a) - lotsFrom(lawn, b)).map((t) => t.shade);
    expect(shades).toEqual([...shades].sort((a, b) => a - b));
    expect(new Set(shades)).toEqual(new Set([0, 1, 2, 3]));
  });

  it('is painted from back to front', () => {
    const ys = trees.map((t) => t.y);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
  });
});

describe('forestTrees', () => {
  it('gives the same forest every time', () => {
    expect(forestTrees([START_BOUNDS])).toEqual(forestTrees([START_BOUNDS]));
  });

  describe.each(CITY_SIDES)('when land is bought in the %s', (side) => {
    const strip = expandStrip(START_BOUNDS, side);
    const before = forestTrees([START_BOUNDS]);
    const after = new Map(forestTrees([expandedBounds(START_BOUNDS, side)]).map((t) => [key(t), t]));

    it('only loses the trees on and next to the strip', () => {
      const lost = before.filter((t) => !after.has(key(t)));
      expect(lost.length).toBeGreaterThan(0);
      expect(Math.max(...lost.map((t) => lotsFrom(strip, t)))).toBeLessThanOrEqual(NEXT_TO);
    });

    it('keeps the others where they stand, and none gets taller', () => {
      for (const t of before) {
        const now = after.get(key(t));
        if (!now) continue;
        expect([now.x, now.y]).toEqual([t.x, t.y]);
        expect(now.h).toBeLessThanOrEqual(t.h);
      }
    });
  });

  it('stays off the strips on sale and never reaches over them', () => {
    const strips = CITY_SIDES.map((side) => expandStrip(START_BOUNDS, side));
    const trees = forestTrees([START_BOUNDS, ...strips]);
    for (const area of [START_BOUNDS, ...strips]) {
      expect(trees.filter((t) => lotsFrom(area, t) <= FOREST_GAP)).toEqual([]);
      expect(trees.filter((t) => reachesOver(area, t))).toEqual([]);
    }
  });
});

it('draws one closed tree standing on its foot', () => {
  const d = pinePath(50, 100, 80, true);
  expect(d.match(/M/g)).toHaveLength(1);
  expect(d.trim().endsWith('Z')).toBe(true);
  expect(d.startsWith('M50.00 20.00')).toBe(true);
  expect(d).not.toMatch(/NaN|Infinity/);
});
