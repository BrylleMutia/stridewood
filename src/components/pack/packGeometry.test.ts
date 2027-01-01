import { flapTopY, makePackGeometry, packDrop, packFall } from './packGeometry';

/** The open wrapper on a screen, laid out as in PackSession. */
function openPack(width: number, height: number, safeTop = 60, maxDrop = 80) {
  const geo = makePackGeometry(Math.round(Math.min(width * 0.7, 360)));
  const flapTop = (height - geo.height) / 2 + flapTopY(1, geo.width, geo.tearY);
  return flapTop + packDrop(flapTop, safeTop, maxDrop);
}

describe('packDrop', () => {
  it('moves the flap down to the safe line, as far as there is room', () => {
    expect(packDrop(100, 60, 80)).toBe(0);
    expect(packDrop(10, 60, 80)).toBe(50);
    expect(packDrop(-90, 60, 80)).toBe(80);
    expect(packDrop(-90, 60, 0)).toBe(0);
  });
});

describe('packFall', () => {
  it.each([
    [360, 640],
    [320, 568],
    [427, 952],
    [412, 732],
    [600, 600],
  ])('takes the whole open wrapper off a %i x %i screen', (width, height) => {
    for (const maxDrop of [0, 80]) {
      const flapTop = openPack(width, height, 60, maxDrop);
      expect(flapTop + packFall(height, flapTop)).toBeGreaterThan(height);
    }
  });

  it('keeps the usual fall on a tall phone', () => {
    expect(packFall(952, openPack(427, 952))).toBeCloseTo(952 * 0.95);
  });
});
