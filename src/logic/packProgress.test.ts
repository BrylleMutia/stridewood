import { BAR_MS, CARD_MS, COMPLETE_MS, collectionA11yLabel, summaryTimes } from './packProgress';

describe('summaryTimes', () => {
  /** `foils` is null for a pack without foils. */
  const times = (items: number, foils: number | null, completed = false, reduceMotion = false) =>
    summaryTimes({ items, foils, completed }, reduceMotion);

  it('brings in one card after another, each bar once its card is there', () => {
    const { collection, foils, pity } = times(4, 2);
    expect(collection).toEqual({ card: 0, bar: CARD_MS });
    expect(foils.card).toBe(collection.bar + BAR_MS);
    expect(foils.bar).toBe(foils.card + CARD_MS);
    expect(pity.card).toBe(foils.bar + BAR_MS);
    expect(pity.bar).toBe(pity.card + CARD_MS);
  });
  it('lets the confetti of a finished set end before the next card', () => {
    const withFoils = times(1, 1, true);
    expect(withFoils.complete).toBe(withFoils.collection.bar + BAR_MS);
    expect(withFoils.foils.card).toBe(withFoils.complete + COMPLETE_MS);
    const without = times(1, null, true);
    expect(without.pity.card).toBe(without.complete + COMPLETE_MS);
  });
  it('gives a bar with nothing new only its card’s time', () => {
    expect(times(0, 2).foils.card).toBe(CARD_MS);
    expect(times(3, 0).pity.card).toBe(times(3, 0).foils.bar);
    expect(times(0, 0).pity).toEqual({ card: 2 * CARD_MS, bar: 3 * CARD_MS });
  });
  it('takes no time for the foil card of a pack without foils', () => {
    expect(times(3, null).pity.card).toBe(CARD_MS + BAR_MS);
    expect(times(0, null).pity.card).toBe(CARD_MS);
  });
  it('shows everything at once with reduced motion', () => {
    const now = { card: 0, bar: 0 };
    expect(times(4, 2, true, true)).toEqual({ collection: now, complete: 0, foils: now, pity: now });
  });
});

describe('collectionA11yLabel', () => {
  it('says how many were new', () => {
    expect(collectionA11yLabel({ before: 3, after: 7, total: 13 })).toBe('7 of 13 collected, 4 new');
  });
  it('claims nothing new when nothing was', () => {
    expect(collectionA11yLabel({ before: 7, after: 7, total: 13 })).toBe('7 of 13 collected');
  });
});
