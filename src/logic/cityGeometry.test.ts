import { SAMPLE_DAYS } from '../components/share/sampleDays';
import { getItemArt } from '../components/items/itemShapes';
import { sizeOf } from '../data/items';
import { START_BOUNDS, type Bounds, type Placed } from '../state/gameLogic';
import {
  cityView,
  COS30,
  fitLawn,
  isoToPlan,
  K,
  keyX,
  keyY,
  lotKey,
  openingCamera,
  panForView,
  placement,
  TILE,
  WHOLE_LAWN,
  type Camera,
  type Placement,
  type Size,
} from './cityGeometry';

describe('isoToPlan', () => {
  it('undoes the isometric projection on the ground', () => {
    for (const [X, Y] of [[0, 0], [12, 4], [-20, 7.5], [64, 64]]) {
      const [x, y] = isoToPlan((X - Y) * COS30, (X + Y) / 2);
      expect(x).toBeCloseTo(X, 10);
      expect(y).toBeCloseTo(Y, 10);
    }
  });
});

describe('cityView', () => {
  it('gives a 16×16 lawn the numbers the map used before cities could grow', () => {
    const v = cityView(START_BOUNDS);
    // Lawn centre at (0, N/2) with N = 64; the old fit's world box; no extra top-view scale.
    expect(v.cx).toBeCloseTo(0, 10);
    expect(v.cy).toBe(32);
    expect(v.top).toBe(0);
    expect(v.lawnH).toBe(64);
    expect(v.worldW).toBeCloseTo(2 * 16 * 4 * 0.8660254, 10);
    expect(v.worldH).toBeCloseTo(16 * 4 + 1.6 + 10, 10);
    expect(v.topFit).toBe(1);
    expect(v.maxZoom).toBe(3.5);
  });

  it('centres an expanded lawn on its own middle, negative lots included', () => {
    const v = cityView({ x: -5, y: -5, w: 21, h: 21 });
    expect(v.Xc).toBe(22);
    expect(v.Yc).toBe(22);
    expect(v.cx).toBeCloseTo(0, 10);
    expect(v.top).toBe(-20); // the north corner moved up by 5 lots
    expect(v.cy).toBe(v.top + v.lawnH / 2);
    const east = cityView({ x: 0, y: 0, w: 21, h: 16 });
    expect(east.cx).toBeGreaterThan(0); // more lawn to the right
  });

  it('shrinks the top view of a long lawn so it keeps fitting, never grows it', () => {
    const long = cityView({ x: -5, y: 0, w: 26, h: 16 });
    expect(long.topFit).toBeCloseTo(0.8077, 3);
    // Its top-down width keeps the 16×16 share of the iso box.
    const share = (v: ReturnType<typeof cityView>) => (v.bounds.w * v.topFit) / v.worldW;
    expect(share(long)).toBeCloseTo(share(cityView(START_BOUNDS)), 10);
    expect(cityView({ x: -5, y: -5, w: 26, h: 26 }).topFit).toBeLessThanOrEqual(1);
  });

  it('lets bigger lawns zoom in further, so a lot never ends up larger than today', () => {
    expect(cityView({ x: -5, y: -5, w: 26, h: 26 }).maxZoom).toBeCloseTo(3.5 * 52 / 32, 10);
    expect(cityView(START_BOUNDS).buildZoom).toBe(1.8);
    expect(cityView({ x: -5, y: -5, w: 26, h: 26 }).buildZoom).toBeCloseTo(1.8 * 52 / 32, 10);
  });
});

/** The map view on the Pixel 10 Pro and on a 360 × 640 dp phone. */
const SCREENS: [string, Size][] = [
  ['a tall phone', { w: 387, h: 560 }],
  ['a small phone', { w: 336, h: 330 }],
];
const GROWN: Bounds = { x: -5, y: -5, w: 26, h: 26 };

/** Where a point of the drawing ends up in the map view. */
function onScreen(bounds: Bounds, size: Size, cam: Camera, x: number, y: number) {
  const fit = fitLawn(cityView(bounds), size);
  return {
    x: (fit.ox + fit.unit * x - size.w / 2) * cam.zoom + size.w / 2 + cam.tx,
    y: (fit.oy + fit.unit * y - size.h / 2) * cam.zoom + size.h / 2 + cam.ty,
  };
}

/** The box around what is built, roofs included, in the map view. */
function townOnScreen(placed: readonly Placed[], bounds: Bounds, size: Size, cam: Camera) {
  const corners = placed.flatMap(({ itemId, x, y }) => {
    const [w, d] = sizeOf(itemId);
    const point = (X: number, Y: number, up = 0) => onScreen(bounds, size, cam, (X - Y) * TILE * COS30, ((X + Y) * TILE) / 2 - up);
    return [point(x, y, getItemArt(itemId).height), point(x + w, y), point(x, y + d), point(x + w, y + d)];
  });
  const [xs, ys] = [corners.map((c) => c.x), corners.map((c) => c.y)];
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

const at = (itemId: Placed['itemId'], x: number, y: number): Placed => ({ itemId, x, y });

describe.each(SCREENS)('openingCamera on %s', (_, size) => {
  const open = (placed: Placed[], bounds = START_BOUNDS) => openingCamera(cityView(bounds), placed, size);

  function expectAllInView(placed: Placed[], bounds: Bounds, cam: Camera) {
    const town = townOnScreen(placed, bounds, size, cam);
    expect(town.left).toBeGreaterThanOrEqual(0);
    expect(town.top).toBeGreaterThanOrEqual(0);
    expect(town.right).toBeLessThanOrEqual(size.w);
    expect(town.bottom).toBeLessThanOrEqual(size.h);
    // Where the player could have panned to, so the first drag doesn't jump.
    expect(Math.abs(cam.tx)).toBeLessThanOrEqual((size.w / 2) * cam.zoom);
    expect(Math.abs(cam.ty)).toBeLessThanOrEqual((size.h / 2) * cam.zoom);
  }

  it('shows the whole lawn of an empty town, and of a town all over its lawn', () => {
    expect(open([])).toEqual(WHOLE_LAWN);
    expect(open([], GROWN)).toEqual(WHOLE_LAWN);
    expect(open([...SAMPLE_DAYS.full.placed])).toEqual(WHOLE_LAWN);
    expect(open([...SAMPLE_DAYS.wide.placed], GROWN)).toEqual(WHOLE_LAWN);
    // Two opposite corners are enough.
    expect(open([at('lamp-post', 0, 15), at('lamp-post', 15, 0)])).toEqual(WHOLE_LAWN);
  });

  it('opens on a single building at building zoom, in the middle', () => {
    const placed = [at('bakery', 3, 9)];
    const cam = open(placed);
    expect(cam.zoom).toBe(1.8);
    const town = townOnScreen(placed, START_BOUNDS, size, cam);
    expect((town.left + town.right) / 2).toBeCloseTo(size.w / 2, 6);
    expect(Math.abs((town.top + town.bottom) / 2 - size.h / 2)).toBeLessThan(size.h * 0.05);
    expectAllInView(placed, START_BOUNDS, cam);
  });

  it.each([
    [0, 0],
    [15, 0],
    [0, 15],
    [15, 15],
  ])('keeps a town in the corner at %i,%i in view', (x, y) => {
    // The tallest building.
    const placed = [at('clock-tower', x, y)];
    const cam = open(placed);
    expect(cam.zoom).toBe(1.8);
    expectAllInView(placed, START_BOUNDS, cam);
  });

  it('zooms out as far as a bigger town needs, never past the whole lawn', () => {
    const town = (n: number) => [at('clock-tower', 1, 1), at('clock-tower', 1 + n, 1 + n), at('clock-tower', 1 + n, 1), at('clock-tower', 1, 1 + n)];
    const zooms = Array.from({ length: 14 }, (_, n) => {
      const cam = open(town(n));
      expectAllInView(town(n), START_BOUNDS, cam);
      return cam.zoom;
    });
    expect(zooms).toEqual([...zooms].sort((a, b) => b - a));
    expect(zooms[0]).toBe(1.8);
    expect(zooms[6]).toBeGreaterThan(1);
    expect(zooms[13]).toBe(1);
  });

  it('opens a few buildings on a grown lawn with lots as large as on a new one', () => {
    const placed = [at('bakery', -4, -4)];
    const cam = open(placed, GROWN);
    expect(cam.zoom).toBe(cityView(GROWN).buildZoom);
    expectAllInView(placed, GROWN, cam);
    // The same town, seen from as close as possible, whether or not land was bought.
    const lot = (bounds: Bounds, c: Camera) => fitLawn(cityView(bounds), size).unit * c.zoom;
    expect(lot(GROWN, cam) / lot(START_BOUNDS, open([at('bakery', 3, 9)]))).toBeCloseTo(1, 0);
  });
});

describe('panForView', () => {
  const LONG: Bounds = { x: -5, y: 0, w: 26, h: 16 };

  it('leaves the whole lawn where it is', () => {
    expect(panForView(cityView(START_BOUNDS), 0, 0, 'top')).toEqual([0, 0]);
    expect(panForView(cityView(START_BOUNDS), 0, 0, 'iso')).toEqual([0, 0]);
  });

  it.each([START_BOUNDS, LONG])('keeps a lot in the middle of the screen in the other view', (bounds) => {
    const g = cityView(bounds);
    const [size, zoom] = [{ w: 387, h: 560 }, 1.8];
    const { unit } = fitLawn(g, size);
    for (const [x, y] of [[2.5, 1], [13, 4], [8, 8]]) {
      const [X, Y] = [x * TILE - g.Xc, y * TILE - g.Yc];
      const iso = [-(X - Y) * COS30, -(X + Y) / 2].map((v) => v * unit * zoom);
      const top = [-X, -Y].map((v) => v * K * g.topFit * unit * zoom);
      const there = panForView(g, iso[0], iso[1], 'top');
      expect(there[0]).toBeCloseTo(top[0], 6);
      expect(there[1]).toBeCloseTo(top[1], 6);
      const back = panForView(g, ...there, 'iso');
      expect(back[0]).toBeCloseTo(iso[0], 6);
      expect(back[1]).toBeCloseTo(iso[1], 6);
    }
  });
});

describe('placement', () => {
  const size = { w: 387, h: 560 };
  const LONG = cityView({ x: -5, y: 0, w: 26, h: 16 });
  /** Where a list of Skia transforms puts a point: the last one comes first. */
  const put = (transforms: Placement[keyof Placement], [x, y]: [number, number]): [number, number] =>
    [...transforms].reverse().reduce<[number, number]>(
      ([px, py], t) => {
        if ('translateX' in t) return [px + t.translateX, py];
        if ('translateY' in t) return [px, py + t.translateY];
        if ('scale' in t) return [px * t.scale, py * t.scale];
        if ('scaleY' in t) return [px, py * t.scaleY];
        if ('rotate' in t) return [px * Math.cos(t.rotate) - py * Math.sin(t.rotate), px * Math.sin(t.rotate) + py * Math.cos(t.rotate)];
        throw new Error(`Not used here: ${JSON.stringify(t)}`);
      },
      [x, y],
    );
  const expectAt = (got: [number, number], [x, y]: [number, number]) => {
    expect(got[0]).toBeCloseTo(x, 6);
    expect(got[1]).toBeCloseTo(y, 6);
  };

  it('zooms around the middle of the view, then pans', () => {
    const { camera } = placement(LONG, { tx: 10, ty: -20, zoom: 2 }, size, 0);
    expectAt(put(camera, [size.w / 2, size.h / 2]), [size.w / 2 + 10, size.h / 2 - 20]);
    expectAt(put(camera, [size.w / 2 + 30, size.h / 2]), [size.w / 2 + 70, size.h / 2 - 20]);
  });

  it('leaves the drawing as it is in the 3D view', () => {
    const { fitTop, ground } = placement(LONG, WHOLE_LAWN, size, 0);
    for (const at of [fitTop, ground]) expectAt(put(at, [3, 7]), [3, 7]);
  });

  it('lays the lawn flat in the top view, scaled around its centre', () => {
    const { fitTop, ground } = placement(LONG, WHOLE_LAWN, size, 1);
    // The far corner of lot (20, 15), in plan units and in the 3D drawing.
    const [X, Y] = [21 * TILE, 16 * TILE];
    const flat = put(ground, [(X - Y) * COS30, (X + Y) / 2]);
    expectAt(flat, [LONG.cx + K * (X - LONG.Xc), LONG.cy + K * (Y - LONG.Yc)]);
    expect(LONG.topFit).toBeLessThan(1);
    expectAt(put(fitTop, flat), [LONG.cx + K * LONG.topFit * (X - LONG.Xc), LONG.cy + K * LONG.topFit * (Y - LONG.Yc)]);
  });
});

describe('lotKey', () => {
  it('round-trips every lot the server can hold, all ≥ 0', () => {
    for (const [x, y] of [[-32, -32], [-5, 3], [0, 0], [15, 15], [63, 63]]) {
      const k = lotKey(x, y);
      expect(k).toBeGreaterThanOrEqual(0);
      expect([keyX(k), keyY(k)]).toEqual([x, y]);
    }
    expect(lotKey(-1, -1)).not.toBe(lotKey(0, 0));
  });
});
