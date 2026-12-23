import {
  GROUND,
  LAYERS,
  SCENE_W,
  SETTLED,
  birdAt,
  hintOpacity,
  layerDrop,
  layerPath,
  lightAt,
  makeLights,
  nameMove,
  pineBase,
  pines,
  ridgeY,
} from './openingScene';

const FRONT = LAYERS.length - 1;
/** Narrow phone, usual phone, tablet, in scene units. */
const WIDTHS = [187, SCENE_W, 219, 340];
const BIRDS = [0, 1, 2];

describe('the forest', () => {
  it.each(WIDTHS)('covers both edges and leaves the middle open at %i units', (width) => {
    const front = pines(FRONT, width);
    const covers = (x: number) => front.some((p) => Math.abs(p.x - x) < p.half);
    expect(covers(0)).toBe(true);
    expect(covers(width)).toBe(true);
    const inner = front.map((p) => (p.x < width / 2 ? p.x + p.half : p.x - p.half));
    expect(Math.min(...inner.filter((x) => x > width / 2)) - Math.max(...inner.filter((x) => x < width / 2))).toBeGreaterThan(
      width * 0.3,
    );
  });

  it.each(WIDTHS)('has trees from edge to edge in the layers behind at %i units', (width) => {
    for (let layer = 0; layer < FRONT; layer++) {
      const xs = pines(layer, width).map((p) => p.x);
      expect(Math.min(...xs)).toBeLessThan(0);
      expect(Math.max(...xs)).toBeGreaterThan(width);
    }
  });

  it('is the same on every run', () => {
    for (let layer = 0; layer <= FRONT; layer++) expect(layerPath(layer, SCENE_W)).toBe(layerPath(layer, SCENE_W));
    expect(makeLights(16, SCENE_W)).toEqual(makeLights(16, SCENE_W));
  });

  it('draws only finite numbers', () => {
    for (let layer = 0; layer <= FRONT; layer++) expect(layerPath(layer, SCENE_W)).not.toMatch(/NaN|Infinity/);
  });

  it('keeps every ridge above the one in front of it, and above the ground', () => {
    for (let x = 0; x <= SCENE_W; x += 5) {
      for (let layer = 1; layer <= FRONT; layer++) expect(ridgeY(layer, x)).toBeGreaterThan(ridgeY(layer - 1, x));
      expect(ridgeY(FRONT, x)).toBeLessThan(GROUND);
    }
  });
});

describe('the motion', () => {
  it('starts as the launch splash: no forest, the name in its place, no hint', () => {
    for (let layer = 0; layer <= FRONT; layer++) {
      const tallest = Math.max(...pines(layer, SCENE_W).map((p) => p.h - pineBase(layer, p)));
      expect(layerDrop(layer, 0) - tallest).toBeGreaterThanOrEqual(GROUND);
    }
    expect(nameMove(0)).toBe(0);
    expect(hintOpacity(0)).toBe(0);
    for (const l of makeLights(16, SCENE_W)) expect(lightAt(l, 0).r).toBe(0);
  });

  it('has everything in place once settled', () => {
    for (let layer = 0; layer <= FRONT; layer++) expect(layerDrop(layer, SETTLED)).toBe(0);
    expect(nameMove(SETTLED)).toBe(1);
    expect(hintOpacity(SETTLED)).toBeGreaterThan(0.7);
  });

  it('starts birds and lights again out of sight', () => {
    const step = 1 / 60;
    const lights = makeLights(16, SCENE_W);
    for (let t = 0; t < 60; t += step) {
      for (const i of BIRDS) {
        const a = birdAt(i, t, SCENE_W);
        const b = birdAt(i, t + step, SCENE_W);
        if (b.x < a.x) {
          expect(a.x).toBeGreaterThan(SCENE_W + 10);
          expect(b.x).toBeLessThan(-10);
        }
      }
      for (const l of lights) {
        const a = lightAt(l, t);
        const b = lightAt(l, t + step);
        if (b.y - a.y > 50) expect(Math.max(a.r, b.r)).toBeLessThan(0.05);
      }
    }
  });
});
