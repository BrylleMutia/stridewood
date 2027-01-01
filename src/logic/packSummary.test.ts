import { summaryGrid } from './packSummary';

const ASPECT = 1.4;

/** The cards' edges on the screen, for a header and a text block of these heights. */
function layOut(width: number, height: number, textH: number, { count = 5, headerBottom = 88 } = {}) {
  const cardW = Math.floor(Math.min(width * 0.74, 300, (height * 0.6) / ASPECT));
  const cardH = cardW * ASPECT;
  const textTop = height - 24 - textH;
  const { scale, slots } = summaryGrid({ width, height, cardW, cardH, count, headerBottom, textTop });
  const w = cardW * scale;
  const h = cardH * scale;
  const cards = slots.map(({ x, y }) => ({
    left: width / 2 + x - w / 2,
    right: width / 2 + x + w / 2,
    top: height / 2 + y - h / 2,
    bottom: height / 2 + y + h / 2,
  }));
  return { w, scale, cards, headerBottom, textTop };
}

describe('summaryGrid', () => {
  // Text heights from a pack without foils at font size 1.0 to one with a wrapped foil line at 1.3.
  it.each([
    [360, 640, 250],
    [360, 640, 290],
    [360, 640, 345],
    [320, 640, 345],
    [411, 731, 345],
    [427, 952, 345],
  ])('keeps the cards between the header and the text on %i x %i with %i of text', (width, height, textH) => {
    const { cards, headerBottom, textTop } = layOut(width, height, textH);
    for (const card of cards) {
      expect(card.top).toBeGreaterThanOrEqual(headerBottom + 8 - 0.01);
      expect(card.bottom).toBeLessThanOrEqual(textTop - 12 + 0.01);
      expect(card.left).toBeGreaterThanOrEqual(0);
      expect(card.right).toBeLessThanOrEqual(width);
    }
  });

  it('makes them smaller as the text grows, but only where the height is short', () => {
    expect(layOut(360, 640, 290).w).toBeCloseTo(74.3, 1);
    expect(layOut(360, 640, 345).w).toBeLessThan(layOut(360, 640, 290).w);
    expect(layOut(427, 952, 345).w).toBe(layOut(427, 952, 250).w);
  });

  it('keeps full-size cards a little above the middle of a tall phone', () => {
    const { scale, cards } = layOut(427, 952, 290);
    expect(scale).toBeCloseTo((427 - 60) / 900);
    expect((cards[0].top + cards[4].bottom) / 2).toBeCloseTo(952 * 0.47);
  });

  it('puts three cards in the first row and centres the rest under them', () => {
    const { cards, w } = layOut(360, 640, 290);
    expect(new Set(cards.slice(0, 3).map((c) => c.top)).size).toBe(1);
    expect(cards[1].left - cards[0].right).toBeCloseTo(10);
    expect(cards[3].top - cards[0].bottom).toBeCloseTo(10);
    expect(cards[3].left + cards[4].right).toBeCloseTo(360);
    expect(cards[1].left + w / 2).toBeCloseTo(180);
  });

  it('never makes them too small to recognise, or places them over the header', () => {
    const { scale, cards, headerBottom } = layOut(360, 640, 480);
    expect(scale).toBe(0.15);
    expect(cards[0].top).toBeCloseTo(headerBottom + 8);
  });
});
