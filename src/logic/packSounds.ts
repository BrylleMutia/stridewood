import type { Rarity } from '../data/rarity';
import type { PackCard } from './openPack';

export type PackSound =
  | `reveal-${Rarity}`
  | `payout-${Rarity}`
  | 'foil-shimmer'
  | 'tear-grain-1'
  | 'tear-grain-2'
  | 'tear-grain-3'
  | 'tear-open'
  | 'pity-tick';

/**
 * The sounds one pack can play, in the order it plays them, so each is loaded
 * by the time it's needed: loading one holds the JS thread for ~0.1 s, so they
 * load one at a time once the pack is on screen (#231).
 */
export function packSounds(
  cards: readonly Pick<PackCard, 'rarity' | 'foil' | 'foilWood'>[],
  { completed = false, foilReward = false }: { completed?: boolean; foilReward?: boolean } = {},
): PackSound[] {
  const sounds = new Set<PackSound>(['tear-grain-1', 'tear-grain-2', 'tear-grain-3', 'tear-open']);
  for (const c of cards) {
    sounds.add(`reveal-${c.rarity}`);
    if (c.foil) sounds.add('foil-shimmer');
    if (c.foilWood > 0) sounds.add(`payout-${c.rarity}`);
  }
  sounds.add('pity-tick');
  // "Set complete!" and the foil set's unlock celebrate with the epic chime.
  if (completed || foilReward) sounds.add('reveal-epic');
  // A finished foil set pays its prize with the jackpot (FoilSetUnlockedModal).
  if (foilReward) sounds.add('payout-legendary');
  return [...sounds];
}
