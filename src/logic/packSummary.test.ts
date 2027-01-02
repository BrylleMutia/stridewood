import { summaryGrid } from './packSummary';

const ASPECT = 1.4;

/** The progress cards' and the buttons' heights, from font size 1.0 to 1.3 with "Set complete!". */
const SMALL = { progressH: 101, buttonsH: 56 };
const NORMAL = { progressH: 148, buttonsH: 122 };
const LARGE = { progressH: 187, buttonsH: 150 };

interface Heights {
  progressH: number;
  buttonsH: number;
}

/** The cards' edges on the screen, and the three spaces around them. */
function layOut(width: number, height: number, { progressH, buttonsH }: Heights, { count = 5, headerBottom = 78 } = {}) {
  const cardW = Math.floor(Math.min(width * 0.74, 300, (height * 0.6) / ASPECT));
  const cardH = cardW * ASPECT;
  const buttonsTop = height - 28 - buttonsH;
  const grid = summaryGrid({ width, height, cardW, cardH, count, headerBottom, progressH, oneCardSaves: 36, buttonsTop });
  const w = cardW * grid.scale;
  const h = cardH * grid.scale;
  const cards = grid.slots.map(({ x, y }) => ({
    left: width / 2 + x - w / 2,
    right: width / 2 + x + w / 2,
    top: height / 2 + y - h / 2,
    bottom: height / 2 + y + h / 2,
  }));
  const progressTop = buttonsTop - grid.space - progressH + (grid.oneCard ? 36 : 0);
  return {
    ...grid,
    w,
    cards,
    underHeader: cards[0].top - headerBottom,
    underCards: progressTop - cards[cards.length - 1].bottom,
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

  it('puts the progress on one card only where three would make the cards smaller', () => {
    expect(layOut(427, 952, LARGE).oneCard).toBe(false);
    const short = layOut(360, 640, NORMAL);
    expect(short.oneCard).toBe(true);
    expect(short.w).toBeGreaterThan(layOut(360, 640, { ...NORMAL, progressH: NORMAL.progressH + 36 }).w);
    expect(layOut(360, 640, { progressH: 0, buttonsH: 300 }).oneCard).toBe(false);
  });

  it('shares the space in two without progress cards', () => {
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
