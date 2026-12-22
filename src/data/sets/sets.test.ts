import { RARITY_ORDER } from '../rarity';
import { rollPack } from '../../logic/openPack';
import { ALL_ITEMS, getItem, setOf } from '../items';
import {
  PLAYABLE_SETS,
  SET_LISTINGS,
  bannerSubtitle,
  cheapestListing,
  featuredListings,
  isStarterListing,
  listingDiscount,
  setCountLabel,
} from '.';

describe('playable sets', () => {
  it('all three sets can be opened, in Shop order', () => {
    expect(PLAYABLE_SETS.map((s) => s.id)).toEqual(['cozy-downtown', 'neon-harbor', 'blossom-gardens']);
    expect(SET_LISTINGS.every((l) => l.set)).toBe(true);
  });

  it('every set has at least one item of every rarity (the server rolls rarity first)', () => {
    for (const set of PLAYABLE_SETS) {
      for (const r of RARITY_ORDER) expect(set.items.some((i) => i.rarity === r)).toBe(true);
    }
  });

  it('item ids are unique across sets and know their set', () => {
    const ids = PLAYABLE_SETS.flatMap((s) => [...s.items, s.reward].map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(setOf('ferris-wheel')?.id).toBe('neon-harbor');
    expect(getItem('boardwalk-planks')?.walkable).toBe(true);
    expect(setOf('great-cherry-tree')?.id).toBe('blossom-gardens');
    expect(getItem('stepping-stones')?.tilesPerCard).toBe(4);
  });

  it('follows the set guideline: commons are mostly walkable paths, uncommon and up are buildings', () => {
    for (const set of PLAYABLE_SETS) {
      const commons = set.items.filter((i) => i.rarity === 'common');
      expect(commons.filter((i) => i.kind === 'path' && i.walkable).length).toBeGreaterThanOrEqual(3);
      for (const i of set.items.filter((it) => it.rarity !== 'common')) expect(i.kind).toBe('building');
      // every shape's anchor (row 0, col 0) is covered
      for (const i of set.items) expect(i.shape[0][0]).toBe('#');
    }
  });

  it('every set has an exclusive foil reward: a legendary building outside its items', () => {
    const inPacks = new Set(PLAYABLE_SETS.flatMap((s) => s.items.map((i) => i.id)));
    for (const set of PLAYABLE_SETS) {
      const { reward } = set;
      expect(reward).toMatchObject({ rarity: 'legendary', kind: 'building' });
      expect(reward.name).toBeTruthy();
      expect(reward.flavor).toBeTruthy();
      expect(reward.shape[0][0]).toBe('#');
      expect(inPacks.has(reward.id)).toBe(false);
      // The set still counts to 13, but the lookups know the reward.
      expect(set.items).toHaveLength(13);
      expect(getItem(reward.id)).toBe(reward);
      expect(setOf(reward.id)).toBe(set);
      expect(ALL_ITEMS).toContain(reward);
    }
    expect(PLAYABLE_SETS.map((s) => s.reward.id)).toEqual(['golden-carousel', 'starlight-steamer', 'lantern-lake']);
  });

  it('packs never hold a foil reward, whatever the dice say', () => {
    // Each card draws rarity, item, foil: a grid over the first two reaches every item of a set.
    const steps = 100;
    for (const set of PLAYABLE_SETS) {
      const seen = new Set<string>();
      for (let rarity = 0; rarity < steps; rarity++) {
        for (let item = 0; item < steps; item++) {
          const rolls = [rarity / steps, item / steps, 0.5];
          let n = 0;
          for (const card of rollPack(set, () => rolls[n++ % 3])) seen.add(card.item.id);
        }
      }
      for (const card of rollPack(set, () => 0, { forceLegendary: true })) seen.add(card.item.id);
      expect([...seen].sort()).toEqual(set.items.map((i) => i.id).sort());
    }
  });

  it('puts every live set in the featured carousel, in Shop order, each with its own title', () => {
    const slides = featuredListings();
    expect(slides.map((l) => l.id)).toEqual(['cozy-downtown', 'neon-harbor', 'blossom-gardens']);
    expect(new Set(slides.map((l) => l.shopTitle)).size).toBe(slides.length);
    expect(featuredListings([...SET_LISTINGS, { ...SET_LISTINGS[0], id: 'next', set: undefined }])).toHaveLength(3);
    expect(featuredListings([{ ...SET_LISTINGS[1], shopBanner: undefined }])).toEqual([]);
  });

  it('writes each slide subtitle from the set, calling out the cheapest one', () => {
    expect(bannerSubtitle(SET_LISTINGS[0])).toBe('Cozy Downtown · cheapest packs, 13 to collect');
    expect(bannerSubtitle(SET_LISTINGS[1])).toBe('Neon Harbor · 13 to collect');
    // A tie for the lowest price isn't "cheapest".
    const tied = SET_LISTINGS.map((l) => ({ ...l, price: 500 }));
    expect(bannerSubtitle(tied[0], tied)).toBe('Cozy Downtown · 13 to collect');
  });

  it('shows no discount without a real regular price (#151)', () => {
    // Cozy Downtown is cheaper than the other sets, but it never cost 500.
    for (const listing of SET_LISTINGS) expect(listingDiscount(listing)).toBeNull();
  });

  it('shows a discount only against the regular price of that same pack', () => {
    const neon = SET_LISTINGS[1];
    expect(listingDiscount({ ...neon, price: 400, regularPrice: 500 })).toEqual({ percent: 20, regular: 500 });
    // At or below the price is no sale.
    expect(listingDiscount({ ...neon, regularPrice: 500 })).toBeNull();
    expect(listingDiscount({ ...neon, regularPrice: 450 })).toBeNull();
    // A set that isn't out yet has no pack to discount.
    expect(listingDiscount({ ...neon, price: 400, regularPrice: 500, set: undefined })).toBeNull();
  });

  it('marks only the cheapest live set as the starter set', () => {
    const [cozy, neon, blossom] = SET_LISTINGS;
    expect(isStarterListing(cozy)).toBe(true);
    expect(isStarterListing(neon)).toBe(false);
    expect(isStarterListing(blossom)).toBe(false);
    // A tie for the lowest price has no starter set.
    const flat = SET_LISTINGS.map((l) => ({ ...l, price: 500 }));
    expect(flat.some((l) => isStarterListing(l, flat))).toBe(false);
    // A cheaper set that isn't out yet neither wears the chip nor takes it away.
    const soon = { ...neon, id: 'next', price: 100, set: undefined };
    expect(isStarterListing(soon, [...SET_LISTINGS, soon])).toBe(false);
    expect(isStarterListing(cozy, [...SET_LISTINGS, soon])).toBe(true);
    // One live set alone isn't a "starter" among others.
    expect(isStarterListing(cozy, [cozy])).toBe(false);
  });

  it('finds the cheapest pack among live sets only', () => {
    expect(cheapestListing()?.id).toBe('cozy-downtown');
    // A cheaper set that isn't out yet can't be bought.
    const soon = { ...SET_LISTINGS[1], id: 'next', price: 100, set: undefined };
    expect(cheapestListing([...SET_LISTINGS, soon])?.id).toBe('cozy-downtown');
    // A tie keeps Shop order.
    expect(cheapestListing(SET_LISTINGS.slice(1))?.id).toBe('neon-harbor');
    expect(cheapestListing([soon])).toBeUndefined();
  });

  it('counts sets that are out vs coming soon', () => {
    expect(setCountLabel()).toBe('3 sets');
    expect(setCountLabel([...SET_LISTINGS, { ...SET_LISTINGS[0], id: 'next', set: undefined }])).toBe('3 out · 1 soon');
  });

  it('matches the Wood prices on the server', () => {
    expect(SET_LISTINGS.map((l) => [l.id, l.price])).toEqual([
      ['cozy-downtown', 300],
      ['neon-harbor', 500],
      ['blossom-gardens', 500],
    ]);
  });
});
