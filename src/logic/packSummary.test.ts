import { summaryGrid } from './packSummary';

const ASPECT = 1.4;

/** The progress card's and the buttons' heights, from font size 1.0 to 1.3 with "Set complete!". */
const SMALL = { progressH: 81, buttonsH: 56 };
const NORMAL = { progressH: 106, buttonsH: 122 };
const LARGE = { progressH: 160, buttonsH: 150 };

interface Heights {
  progressH: number;
  buttonsH: number;
}

/** The cards' edges on the screen, and the three spaces around them. */
function layOut(width: number, height: number, { progressH, buttonsH }: Heights, { count = 5, headerBottom = 78 } = {}) {
  const cardW = Math.floor(Math.min(width * 0.74, 300, (height * 0.6) / ASPECT));
  const cardH = cardW * ASPECT;
  const buttonsTop = height - 28 - buttonsH;
  const grid = summaryGrid({ width, height, cardW, cardH, count, headerBottom, progressH, buttonsTop });
  const w = cardW * grid.scale;
  const h = cardH * grid.scale;
  const cards = grid.slots.map(({ x, y }) => ({
    left: width / 2 + x - w / 2,
    right: width / 2 + x + w / 2,
    top: height / 2 + y - h / 2,
    bottom: height / 2 + y + h / 2,
  }));
  const progressBottom = buttonsTop - grid.space;
  return {
    ...grid,
    w,
    cards,
    underHeader: cards[0].top - headerBottom,
    underCards: progressBottom - progressH - cards[cards.length - 1].bottom,
  };
}

describe('summaryGrid', () => {
  it.each([
    [320, 640, LARGE],
    [360, 640, SMALL],
    [360, 640, NORMAL],
    [360, 640, LARGE],
    [411, 731, LARGE],
    [427, 952, SMALL],
    [427, 952, NORMAL],
    [427, 952, LARGE],
  ])('leaves the same space everywhere, at least 12, on %i x %i with %o', (width, height, heights) => {
    const { cards, space, underHeader, underCards } = layOut(width, height, heights);
    expect(space).toBeGreaterThanOrEqual(12);
    expect(underHeader).toBeCloseTo(space);
    expect(underCards).toBeCloseTo(space);
    for (const card of cards) {
      expect(card.left).toBeGreaterThanOrEqual(0);
      expect(card.right).toBeLessThanOrEqual(width);
    }
  });

  it('makes the cards smaller only where the height is short', () => {
    const short = layOut(360, 640, LARGE);
    expect(short.space).toBeCloseTo(12);
    expect(short.w).toBeLessThan(layOut(360, 640, SMALL).w);
    const tall = layOut(427, 952, LARGE);
    expect(tall.scale).toBeCloseTo((427 - 60) / 900);
    expect(tall.w).toBe(layOut(427, 952, SMALL).w);
    expect(tall.space).toBeGreaterThan(12);
  });

  it('shares the space in two without a progress card', () => {
    const { space, underHeader, cards } = layOut(427, 952, { progressH: 0, buttonsH: 122 });
    expect(underHeader).toBeCloseTo(space);
    expect(952 - 28 - 122 - cards[4].bottom).toBeCloseTo(space);
  });

  it('puts three cards in the first row and centres the rest under them', () => {
    const { cards, w } = layOut(360, 640, NORMAL);
    expect(new Set(cards.slice(0, 3).map((c) => c.top)).size).toBe(1);
    expect(cards[1].left - cards[0].right).toBeCloseTo(10);
    expect(cards[3].top - cards[0].bottom).toBeCloseTo(10);
    expect(cards[3].left + cards[4].right).toBeCloseTo(360);
    expect(cards[1].left + w / 2).toBeCloseTo(180);
  });

  it('never makes them too small to recognise, or places them over the header', () => {
    const { scale, underHeader } = layOut(360, 640, { progressH: 260, buttonsH: 190 });
    expect(scale).toBe(0.15);
    expect(underHeader).toBeCloseTo(12);
  });
});
