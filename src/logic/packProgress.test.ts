import { BAR_MS, COMPLETE_MS, collectionA11yLabel, summaryTimes } from './packProgress';

describe('summaryTimes', () => {
  const times = (items: number, foils: number, completed = false, reduceMotion = false) =>
    summaryTimes({ items, foils, completed }, reduceMotion);

  it('moves one thing at a time', () => {
    expect(times(4, 2)).toEqual({ collection: 0, complete: BAR_MS, foils: BAR_MS, pity: 2 * BAR_MS });
  });
  it('lets the confetti of a finished set end before the foils', () => {
    const t = times(1, 1, true);
    expect(t.complete).toBe(BAR_MS);
    expect(t.foils).toBe(t.complete + COMPLETE_MS);
    expect(t.pity).toBe(t.foils + BAR_MS);
  });
  it('doesn’t wait for a bar with nothing new', () => {
    expect(times(0, 0).pity).toBe(0);
    expect(times(0, 2)).toMatchObject({ foils: 0, pity: BAR_MS });
    expect(times(3, 0).pity).toBe(BAR_MS);
  });
  it('shows everything at once with reduced motion', () => {
    expect(times(4, 2, true, true)).toEqual({ collection: 0, complete: 0, foils: 0, pity: 0 });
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
