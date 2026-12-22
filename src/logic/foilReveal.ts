import type { FoilPayout } from '../state/gameLogic';
import type { PackCard } from './openPack';

/**
 * How far a pack's foil Wood has been shown: the cards whose foil has had its
 * moment (a count from the top of the stack), or `all` once the summary is up.
 */
export type FoilsShown = number | 'all';

/**
 * Wood the header must leave out. The server pays foils when the pack is bought,
 * so the balance above a sealed pack would give them away. A finished foil set's
 * prize waits for the summary: no single card reveals it.
 */
export function hiddenFoilWood(
  cards: readonly Pick<PackCard, 'foilWood'>[],
  reward: FoilPayout['reward'] | undefined,
  shown: FoilsShown,
): number {
  if (shown === 'all') return 0;
  return cards.slice(shown).reduce((sum, c) => sum + c.foilWood, reward?.wood ?? 0);
}

/** What a screen reader says for the card on top: "Bakery, uncommon, foil, plus 20 Wood". */
export function revealA11yLabel(card: PackCard): string {
  return [card.item.name, card.rarity, card.foil && 'foil', card.foilWood > 0 && `plus ${card.foilWood} Wood`]
    .filter(Boolean)
    .join(', ');
}

/** The summary's foil texts, "5/13 foils" and "Foil bonus: +30 Wood", or null for a pack without foils. */
export function foilSummary(
  cards: readonly Pick<PackCard, 'foil'>[],
  foil: { wood: number; after: number },
  total: number,
): { count: string; bonus: string | null } | null {
  if (!cards.some((c) => c.foil)) return null;
  return {
    count: `${foil.after}/${total} foils`,
    // An older server says nothing about foil Wood: don't claim a bonus of 0.
    bonus: foil.wood > 0 ? `Foil bonus: +${foil.wood.toLocaleString('en-US')} Wood` : null,
  };
}
