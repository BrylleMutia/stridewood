import { cellsOf, footprintLabel, isFoilReward, itemColor, sameFootprint, sizeOf } from './items';
import { FOIL_REWARD_COLOR, RARITY_COLOR } from './rarity';
import { PLAYABLE_SETS } from './sets';

// Must match the server's items.cells (migration item_footprints).
describe('item footprints', () => {
  it('reads every shape mask into lots', () => {
    expect(cellsOf('lamp-post')).toEqual([[0, 0]]);
    expect(cellsOf('brick-townhouse')).toEqual([[0, 0], [0, 1]]);
    expect(cellsOf('bakery')).toEqual([[0, 0], [1, 0]]);
    expect(cellsOf('bookshop')).toEqual([[0, 0], [1, 0]]);
    expect(cellsOf('corner-cafe')).toEqual([[0, 0], [1, 0], [0, 1]]);
    expect(cellsOf('fountain-plaza')).toEqual([[0, 0], [1, 0], [0, 1], [1, 1]]);
    expect(cellsOf('grand-theater')).toEqual([[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]]);
  });

  it('knows sizes, labels and matching shapes', () => {
    expect(sizeOf('grand-theater')).toEqual([3, 2]);
    expect(sizeOf('brick-townhouse')).toEqual([1, 2]);
    expect(footprintLabel('lamp-post')).toBeNull();
    expect(footprintLabel('bakery')).toBe('2×1');
    expect(footprintLabel('corner-cafe')).toBe('3 lots');
    expect(sameFootprint('bakery', 'bookshop')).toBe(true);
    expect(sameFootprint('bakery', 'brick-townhouse')).toBe(false);
  });
});

describe('Neon Harbor (Series 2)', () => {
  it('pins the new footprint shapes (must match the server)', () => {
    expect(cellsOf('neon-diner')).toEqual([[0, 0], [1, 0], [1, 1]]); // mirrored L, notch front-left
    expect(cellsOf('retro-arcade')).toEqual([[0, 0], [1, 0], [2, 0]]);
    expect(cellsOf('boathouse')).toEqual([[0, 0], [0, 1]]);
    expect(cellsOf('fish-market')).toEqual([[0, 0], [1, 0]]);
    expect(cellsOf('cargo-crane')).toEqual([[0, 0], [1, 0], [0, 1], [1, 1]]);
    expect(sizeOf('ferris-wheel')).toEqual([2, 3]);
    expect(cellsOf('ferris-wheel')).toHaveLength(6);
    expect(footprintLabel('retro-arcade')).toBe('3×1');
    expect(footprintLabel('ferris-wheel')).toBe('2×3');
  });
});

describe('foil rewards', () => {
  it("knows a set's reward from what its packs hold", () => {
    expect(PLAYABLE_SETS.map((s) => isFoilReward(s.reward.id))).toEqual([true, true, true]);
    expect(PLAYABLE_SETS.flatMap((s) => s.items).some((i) => isFoilReward(i.id))).toBe(false);
    expect(isFoilReward('not-in-this-app-version' as never)).toBe(false);
    expect(isFoilReward(undefined as never)).toBe(false);
  });

  it("have a colour of their own, and every other item its rarity's", () => {
    for (const set of PLAYABLE_SETS) {
      expect(itemColor(set.reward.id)).toBe(FOIL_REWARD_COLOR);
      for (const item of set.items) expect(itemColor(item.id)).toBe(RARITY_COLOR[item.rarity]);
    }
    expect(itemColor('not-in-this-app-version' as never)).toBe(RARITY_COLOR.common);
  });

  it('pins their footprints (must match the server)', () => {
    expect(cellsOf('golden-carousel')).toEqual([[0, 0], [1, 0], [0, 1], [1, 1]]);
    for (const id of ['starlight-steamer', 'lantern-lake'] as const) {
      expect(cellsOf(id)).toEqual([[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]]);
      expect(footprintLabel(id)).toBe('3×2');
    }
  });
});
