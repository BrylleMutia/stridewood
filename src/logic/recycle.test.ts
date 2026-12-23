import { getItem } from '../data/items';
import type { ItemId } from '../data/sets/types';
import { initialData, type GameData } from '../state/gameLogic';
import {
  fittingPicks,
  pickedCards,
  recycleLabel,
  spareA11yLabel,
  spareSections,
  spareText,
  stepPick,
  withQuickPicks,
} from './recycle';

const owning = (counts: Partial<Record<ItemId, number>>, more: Partial<GameData> = {}): GameData => ({
  ...initialData(),
  collection: Object.fromEntries(Object.entries(counts).map(([id, count]) => [id, { count, foil: 0 }])),
  ...more,
});
const row = (id: ItemId, spare: number) => ({ item: getItem(id)!, spare });

describe('spareSections', () => {
  it('groups spares by set in Shop order, rarest first, and leaves out items and sets without any', () => {
    const sections = spareSections(
      owning({ 'ferris-wheel': 2, 'cobblestone-street': 12, bakery: 3, 'grand-theater': 2, bookshop: 1, 'koi-pond': 1 }),
    );
    expect(sections.map((s) => [s.set.id, s.rows.map((r) => [r.item.id, r.spare])])).toEqual([
      ['cozy-downtown', [['grand-theater', 1], ['bakery', 2], ['cobblestone-street', 2]]],
      ['neon-harbor', [['ferris-wheel', 1]]],
    ]);
  });

  it('is empty for a new player', () => {
    expect(spareSections(initialData())).toEqual([]);
  });
});

describe('picking', () => {
  const s = owning({ 'grand-theater': 3, bakery: 4, 'cobblestone-street': 12 });

  it('starts with nothing', () => {
    expect(fittingPicks(spareSections(s), {})).toEqual([]);
  });

  it('steps by one card, never below zero or above the spares', () => {
    expect(stepPick({}, 'bakery', 3, 1)).toEqual({ bakery: 1 });
    expect(stepPick({ bakery: 3 }, 'bakery', 3, 1)).toEqual({ bakery: 3 });
    expect(stepPick({}, 'bakery', 3, -1)).toEqual({ bakery: 0 });
  });

  it('steps from what is still spare, not from an older, higher pick', () => {
    expect(stepPick({ bakery: 9 }, 'bakery', 3, -1)).toEqual({ bakery: 2 });
  });

  it('selects common to rare spares, and keeps an epic or legendary picked by hand', () => {
    expect(withQuickPicks(s, {})).toEqual({ bakery: 3, 'cobblestone-street': 2 });
    expect(withQuickPicks(s, { 'grand-theater': 1, bakery: 1 })).toEqual({
      'grand-theater': 1,
      bakery: 3,
      'cobblestone-street': 2,
    });
  });

  it('caps picks at what is spare once the city or another phone used some', () => {
    const wanted = withQuickPicks(s, { 'grand-theater': 2 });
    const later = owning({ 'grand-theater': 3, bakery: 4 }, { placedElsewhere: { bakery: 3 } });
    const picks = fittingPicks(spareSections(later), wanted);
    expect(picks).toEqual([
      { itemId: 'grand-theater', cards: 2 },
      { itemId: 'bakery', cards: 1 },
    ]);
    expect(pickedCards(picks)).toBe(3);
  });
});

describe('texts', () => {
  it('counts spares in cards, and in tiles too for paths', () => {
    expect(spareText(row('bakery', 1))).toBe('1 spare card');
    expect(spareText(row('bakery', 5))).toBe('5 spare cards');
    expect(spareText(row('cobblestone-street', 5))).toBe('5 spare cards · 20 tiles');
  });

  it('reads a row out as one sentence', () => {
    expect(spareA11yLabel(row('cobblestone-street', 5))).toBe(
      'Cobblestone Street, common, 5 spare cards, 20 tiles, 2 Wood each',
    );
  });

  it('says on the button what it does, or what to do first', () => {
    expect(recycleLabel(14, 52)).toBe('Recycle 14 cards · +52 Wood');
    expect(recycleLabel(1, 1200)).toBe('Recycle 1 card · +1,200 Wood');
    expect(recycleLabel(0, 0)).toBe('Pick cards to recycle');
  });
});
