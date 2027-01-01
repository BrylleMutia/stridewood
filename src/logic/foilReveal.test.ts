import { cozyDowntown } from '../data/sets/cozyDowntown';
import { bestToPlace, foilSummary, hiddenFoilWood, revealA11yLabel } from './foilReveal';
import { rollPack } from './openPack';

const pack = (...foilWood: number[]) => foilWood.map((w) => ({ foilWood: w, foil: w > 0 }));
const REWARD = { itemId: cozyDowntown.reward.id, wood: 1000 };

describe('hiddenFoilWood', () => {
  it('hides every foil of a sealed pack, so the header shows only the price paid', () => {
    expect(hiddenFoilWood(pack(10, 0, 20, 0, 250), null, 0)).toBe(280);
  });

  it('gives each foil back when its card has had its moment, and nothing for plain cards', () => {
    const cards = pack(10, 0, 20, 0, 250);
    expect([0, 1, 2, 3, 4, 5].map((n) => hiddenFoilWood(cards, null, n))).toEqual([280, 270, 270, 250, 250, 0]);
  });

  it('keeps a finished set’s prize hidden through the summary, until it has been celebrated', () => {
    const cards = pack(10, 0, 0, 0, 40);
    expect(hiddenFoilWood(cards, REWARD, 0)).toBe(1050);
    expect(hiddenFoilWood(cards, REWARD, 5)).toBe(1000);
    expect(hiddenFoilWood(cards, REWARD, 'cards')).toBe(1000);
    expect(hiddenFoilWood(cards, REWARD, 'all')).toBe(0);
  });

  it('hides nothing in the summary of a pack that won no prize', () => {
    expect(hiddenFoilWood(pack(10, 0, 0, 0, 40), null, 'cards')).toBe(0);
  });

  it('hides nothing in a pack without foils, or without news', () => {
    expect(hiddenFoilWood(pack(0, 0, 0, 0, 0), null, 0)).toBe(0);
    expect(hiddenFoilWood(pack(0, 0, 0, 0, 0), undefined, 0)).toBe(0);
  });

  it('adds up to exactly what a real all-foil pack paid', () => {
    const cards = rollPack(cozyDowntown, Math.random, { forceFoil: true, forceLegendary: true });
    const paid = cards.reduce((sum, c) => sum + c.foilWood, 0);
    expect(hiddenFoilWood(cards, null, 0)).toBe(paid);
    expect(hiddenFoilWood(cards, null, cards.length)).toBe(0);
  });
});

describe('bestToPlace', () => {
  const of = (...ids: string[]) =>
    ids.map((id) => ({ item: cozyDowntown.items.find((i) => i.id === id)! }));

  it('picks the building a finished foil set just won, over anything in the pack', () => {
    expect(bestToPlace(of('lamp-post', 'grand-theater'), REWARD)).toBe(cozyDowntown.reward.id);
  });
  it('picks the best building or prop, never a path', () => {
    expect(bestToPlace(of('lamp-post', 'bakery', 'cobblestone-street'), null)).toBe('bakery');
    expect(bestToPlace(of('cobblestone-street'), null)).toBeUndefined();
  });
});

describe('revealA11yLabel', () => {
  const [card] = rollPack(cozyDowntown);
  const bakery = { ...card, item: { ...card.item, name: 'Bakery' }, rarity: 'uncommon' as const };

  it('says the foil and its Wood', () => {
    expect(revealA11yLabel({ ...bakery, foil: true, foilWood: 20 })).toBe('Bakery, uncommon, foil, plus 20 Wood');
  });
  it('says that a foil is new, and how many the set has with it', () => {
    expect(revealA11yLabel({ ...bakery, foil: true, foilWood: 20 }, 5, 13)).toBe(
      'Bakery, uncommon, new foil, 5 of 13, plus 20 Wood',
    );
  });
  it('keeps a plain card short', () => {
    expect(revealA11yLabel({ ...bakery, foil: false, foilWood: 0 })).toBe('Bakery, uncommon');
  });
});

describe('foilSummary', () => {
  it('sums up the bonus and the foil set', () => {
    expect(foilSummary(pack(10, 0, 20), { wood: 30, before: 3, after: 5 }, 13)).toEqual({
      label: '2 new foils',
      a11y: '5 of 13 foils, 2 new',
      bonus: 'Foil bonus: +30 Wood',
    });
    expect(foilSummary(pack(250), { wood: 1250, before: 12, after: 13 }, 13)).toEqual({
      label: '1 new foil',
      a11y: '13 of 13 foils, 1 new',
      bonus: 'Foil bonus: +1,250 Wood',
    });
  });
  it('claims no progress for foils the player already had', () => {
    expect(foilSummary(pack(10), { wood: 10, before: 4, after: 4 }, 13)).toMatchObject({ label: 'Foils', a11y: '4 of 13 foils' });
  });
  it('says nothing for a pack without foils', () => {
    expect(foilSummary(pack(0, 0, 0), { wood: 0, before: 4, after: 4 }, 13)).toBeNull();
  });
  it('claims no bonus when the server sent none', () => {
    expect(foilSummary([{ foil: true }], { wood: 0, before: 4, after: 4 }, 13)?.bonus).toBeNull();
  });
});
