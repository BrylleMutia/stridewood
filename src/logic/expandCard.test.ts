import { expandCardHeight, sideChips } from './expandCard';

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

describe('expandCardHeight', () => {
  it('is the same on every phone with one row of buttons', () => {
    expect(expandCardHeight(360, 1, 4)).toBe(168);
    expect(expandCardHeight(427, 1, 4)).toBe(168);
  });

  it('adds a row of buttons only when they take one', () => {
    expect(expandCardHeight(360, 1.3, 4) - expandCardHeight(412, 1.3, 4)).toBeCloseTo(23 + 16 * 1.3);
  });
});
