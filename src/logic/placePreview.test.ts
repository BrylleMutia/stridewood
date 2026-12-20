import { canUndoBuild, panToKeep, placeTap } from './placePreview';

describe('placeTap', () => {
  it('shows a building first and builds it on a second tap on the same lot', () => {
    expect(placeTap('bakery', null, { x: 3, y: 4 })).toBe('show');
    expect(placeTap('bakery', { x: 3, y: 4 }, { x: 3, y: 4 })).toBe('build');
  });

  it('moves the ghost when another lot is tapped, one under its own footprint too', () => {
    expect(placeTap('bakery', { x: 3, y: 4 }, { x: 4, y: 4 })).toBe('show');
  });

  it('handles the negative lots of an expanded city', () => {
    expect(placeTap('lamp-post', { x: -2, y: -5 }, { x: -2, y: -5 })).toBe('build');
  });

  it('builds paths at once', () => {
    expect(placeTap('cobblestone-street', null, { x: 0, y: 0 })).toBe('build');
  });
});

describe('canUndoBuild', () => {
  const built = { cityId: 'a', itemId: 'bakery', x: 3, y: 4 } as const;
  const s = { activeCityId: 'a', cities: [], city: [{ itemId: 'bakery', x: 3, y: 4 } as const] };

  it('is true while the building stands where it was built', () => {
    expect(canUndoBuild(s, built)).toBe(true);
  });

  it('is false once it was put away, replaced, or another city is on screen', () => {
    expect(canUndoBuild({ ...s, city: [] }, built)).toBe(false);
    expect(canUndoBuild({ ...s, city: [{ itemId: 'lamp-post', x: 3, y: 4 }] }, built)).toBe(false);
    expect(canUndoBuild({ ...s, activeCityId: 'b' }, built)).toBe(false);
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
