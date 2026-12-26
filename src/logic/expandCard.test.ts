import { expandCardHeight, priceGoesBelow, sideChips } from './expandCard';

describe('sideChips', () => {
  it('fits all four on one row of a 360 dp phone with less padding (#274)', () => {
    expect(sideChips(360, 1, 4)).toEqual({ compact: true, rows: 1 });
  });

  it('keeps the normal padding where that already fits', () => {
    expect(sideChips(427, 1, 4)).toEqual({ compact: false, rows: 1 });
    expect(sideChips(412, 1, 4)).toEqual({ compact: false, rows: 1 });
    expect(sideChips(412, 1.3, 4)).toEqual({ compact: false, rows: 1 });
  });

  it('takes two rows, with the normal padding, when less padding is not enough', () => {
    expect(sideChips(360, 1.15, 4)).toEqual({ compact: false, rows: 2 });
    expect(sideChips(360, 1.3, 4)).toEqual({ compact: false, rows: 2 });
    expect(sideChips(320, 1, 4)).toEqual({ compact: false, rows: 2 });
  });

  it('needs one row for the two sides left once the lawn is full one way', () => {
    expect(sideChips(360, 1.3, 2)).toEqual({ compact: false, rows: 1 });
  });
});

describe('priceGoesBelow', () => {
  it('puts the price under "Expand" where the word would break beside it (#309)', () => {
    expect(priceGoesBelow(360, 1.3)).toBe(true);
    expect(priceGoesBelow(360, 2)).toBe(true);
    expect(priceGoesBelow(412, 2)).toBe(true);
    expect(priceGoesBelow(320, 1)).toBe(true);
  });

  it('keeps them on one line where both fit', () => {
    expect(priceGoesBelow(360, 1)).toBe(false);
    expect(priceGoesBelow(360, 1.15)).toBe(false);
    expect(priceGoesBelow(412, 1.3)).toBe(false);
    expect(priceGoesBelow(427, 1)).toBe(false);
  });
});

describe('expandCardHeight', () => {
  it('is the same on every phone with one row of buttons', () => {
    expect(expandCardHeight(360, 1, 4)).toBe(168);
    expect(expandCardHeight(427, 1, 4)).toBe(168);
  });

  it('adds a row of buttons only when they take one', () => {
    expect(expandCardHeight(360, 1.15, 4) - expandCardHeight(412, 1.15, 4)).toBeCloseTo(23 + 16 * 1.15);
  });

  it('adds what the Expand button grows by with the price on a second line', () => {
    // 14 padding and two lines of 24, instead of the button's least height of 56.
    expect(expandCardHeight(360, 1.3, 2) - expandCardHeight(412, 1.3, 2)).toBeCloseTo(14 + 2 * 24 * 1.3 - 56);
  });
});
