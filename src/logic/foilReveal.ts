import { getItem } from '../data/items';
import type { FoilPayout } from '../state/gameLogic';
import type { PackCard } from './openPack';

/**
 * How far a pack's foil Wood has been shown: the cards whose foil has had its
 * moment (a count from the top of the stack), `cards` once the summary is up, or
 * `all` once a finished foil set's own Wood has been shown too.
 */
export type FoilsShown = number | 'cards' | 'all';

/**
 * Wood the header must leave out. The server pays foils when the pack is bought,
 * so the balance above a sealed pack would give them away. A finished foil set's
 * prize waits for its own celebration after the summary (`FoilSetUnlockedModal`).
 */
export function hiddenFoilWood(
  cards: readonly Pick<PackCard, 'foilWood'>[],
  reward: FoilPayout['reward'] | undefined,
  shown: FoilsShown,
): number {
  if (shown === 'all') return 0;
  const waiting = shown === 'cards' ? [] : cards.slice(shown);
  return waiting.reduce((sum, c) => sum + c.foilWood, reward?.wood ?? 0);
}

/**
 * What the City should have in hand after this pack: the building a finished foil set
 * just won, else the rarest building or prop pulled (cards are sorted, best last).
 * Paths aren't worth a spotlight.
 */
export function bestToPlace(
  cards: readonly Pick<PackCard, 'item'>[],
  reward: FoilPayout['reward'] | undefined,
): string | undefined {
  if (reward) return reward.itemId;
  return cards.findLast((c) => getItem(c.item.id)?.kind !== 'path')?.item.id;
}

/**
 * What a screen reader says for the card on top: "Bakery, uncommon, foil, plus 20 Wood", or
 * "… new foil, 5 of 13, …" when it raised the set's foil count (`newFoil` = the count with it).
 */
export function revealA11yLabel(card: PackCard, newFoil?: number, total?: number): string {
  const foil = newFoil ? `new foil, ${newFoil} of ${total}` : card.foil && 'foil';
  return [card.item.name, card.rarity, foil, card.foilWood > 0 && `plus ${card.foilWood} Wood`]
    .filter(Boolean)
    .join(', ');
}

/** The summary's foil row: this pack's foil Wood ("+290") and the read-out. Null for a pack without foils. */
export function foilSummary(
  cards: readonly Pick<PackCard, 'foil'>[],
  foil: { wood: number; before: number; after: number },
  total: number,
): { wood: string | null; a11y: string } | null {
  if (!cards.some((c) => c.foil)) return null;
  const found = foil.after - foil.before;
  // An older server says nothing about foil Wood: don't claim a bonus of 0.
  const wood = foil.wood > 0 ? foil.wood.toLocaleString('en-US') : null;
  return {
    wood: wood && `+${wood}`,
    a11y: [`${foil.after} of ${total} foils`, found > 0 && `${found} new`, wood && `plus ${wood} Wood`]
      .filter(Boolean)
      .join(', '),
  };
}
