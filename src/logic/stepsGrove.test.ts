import { PINE_HALF } from './cityForest';
import { GROVE_H, GROVE_MIN_W, GROVE_TREES, placeGrove, treesGrown } from './stepsGrove';

describe('treesGrown', () => {
  it.each([
    [0, 0],
    [999, 0],
    [1000, 1],
    [4200, 4],
    [9999, 9],
    [10_000, 10],
    [25_000, 10],
  ])('%i of 10,000 steps → %i trees', (steps, trees) => {
    expect(treesGrown(steps, 10_000)).toBe(trees);
  });

  it('turns a tree green on the exact tenth for every goal a player can set', () => {
    for (let goal = 1000; goal <= 30_000; goal += 500) {
      for (let n = 1; n <= GROVE_TREES.length; n++) {
        expect(treesGrown((goal * n) / 10, goal)).toBe(n);
        expect(treesGrown((goal * n) / 10 - 1, goal)).toBe(n - 1);
      }
    }
  });

  it('has no trees without a goal', () => {
    expect(treesGrown(5000, 0)).toBe(0);
  });
});

describe('placeGrove', () => {
  it.each([GROVE_MIN_W, 63, 130, 260])('keeps every tree inside a grove %i dp wide', (width) => {
    for (const { x, y, h } of placeGrove(width)) {
      expect(x - h * PINE_HALF).toBeGreaterThanOrEqual(-0.001);
      expect(x + h * PINE_HALF).toBeLessThanOrEqual(width + 0.001);
      expect(y - h).toBeGreaterThan(0);
      expect(y).toBeLessThan(GROVE_H);
    }
  });
});
