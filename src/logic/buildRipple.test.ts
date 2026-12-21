import { RIPPLE_GAP_MS, RIPPLE_MAX, TILE_VARIANTS, rippleDelays } from './buildRipple';

describe('rippleDelays', () => {
  it('plays nothing for no tiles', () => {
    expect(rippleDelays(0)).toEqual([]);
    expect(rippleDelays(-2)).toEqual([]);
  });

  it('plays one click at once for one tile', () => {
    expect(rippleDelays(1)).toEqual([{ delayMs: 0, variant: 0 }]);
  });

  it('spaces the clicks evenly and caps a long line', () => {
    const clicks = rippleDelays(20);
    expect(clicks).toHaveLength(RIPPLE_MAX);
    expect(clicks.map((c) => c.delayMs)).toEqual(clicks.map((_, i) => i * RIPPLE_GAP_MS));
  });

  it('rises from the lowest to the highest pitch without going down', () => {
    for (let n = 2; n <= RIPPLE_MAX; n++) {
      const variants = rippleDelays(n).map((c) => c.variant);
      expect(variants[0]).toBe(0);
      expect(variants.every((v, i) => i === 0 || v >= variants[i - 1])).toBe(true);
      expect(Math.max(...variants)).toBeLessThan(TILE_VARIANTS);
    }
    expect(rippleDelays(RIPPLE_MAX).map((c) => c.variant)).toEqual([0, 0, 1, 1, 2, 2]);
    expect(rippleDelays(2).map((c) => c.variant)).toEqual([0, 1]);
  });
});
