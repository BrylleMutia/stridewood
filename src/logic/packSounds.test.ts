import type { Rarity } from '../data/rarity';
import { packSounds } from './packSounds';

const card = (rarity: Rarity, foilWood = 0) => ({ rarity, foil: foilWood > 0, foilWood });
const TEAR = ['tear-grain-1', 'tear-grain-2', 'tear-grain-3', 'tear-open'];

describe('packSounds', () => {
  it('loads the tear first, then each rarity once in card order', () => {
    expect(packSounds([card('common'), card('common'), card('uncommon'), card('rare')])).toEqual([
      ...TEAR,
      'reveal-common',
      'reveal-uncommon',
      'reveal-rare',
      'pity-tick',
    ]);
  });

  it('adds the shimmer and the payout of the pack’s own foils', () => {
    expect(packSounds([card('common', 10), card('rare'), card('epic', 100)])).toEqual([
      ...TEAR,
      'reveal-common',
      'foil-shimmer',
      'payout-common',
      'reveal-rare',
      'reveal-epic',
      'payout-epic',
      'pity-tick',
    ]);
  });

  it('adds the celebration of a finished set, and the jackpot of a finished foil set', () => {
    const cards = [card('common')];
    expect(packSounds(cards)).not.toContain('reveal-epic');
    expect(packSounds(cards, { completed: true })).toContain('reveal-epic');
    expect(packSounds(cards, { completed: true })).not.toContain('payout-legendary');
    expect(packSounds(cards, { foilReward: true })).toEqual(expect.arrayContaining(['reveal-epic', 'payout-legendary']));
  });

  it('never loads the City’s build sounds', () => {
    const all = (['common', 'uncommon', 'rare', 'epic', 'legendary'] as const).map((r) => card(r, 10));
    expect(packSounds(all, { completed: true, foilReward: true }).filter((s) => s.startsWith('build-'))).toEqual([]);
  });
});
