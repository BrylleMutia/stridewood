import { RECYCLE_WOOD } from '../data/rarity';
import { PLAYABLE_SETS } from '../data/sets';
import type { CardSet, ItemDef, ItemId } from '../data/sets/types';
import { quickPicks, spareCards, type GameData, type RecyclePick } from '../state/gameLogic';

/** What the Recycle page shows and says; which cards are spare and what they pay is in `gameLogic.ts`. */

type OwnedAndPlaced = Pick<GameData, 'collection' | 'city' | 'placedElsewhere'>;

/** Cards the player asked for per item. May be more than is still spare: read it through `fittingPicks`. */
export type Wanted = Partial<Record<ItemId, number>>;

export interface SpareRow {
  item: ItemDef;
  spare: number;
}

export interface SpareSection {
  set: CardSet;
  rows: SpareRow[];
}

/** Every item with spare cards, by set in Shop order, rarest first (a set lists its items common to legendary). */
export function spareSections(s: OwnedAndPlaced): SpareSection[] {
  return PLAYABLE_SETS.map((set) => ({
    set,
    rows: [...set.items]
      .reverse()
      .map((item) => ({ item, spare: spareCards(s, item.id) }))
      .filter((row) => row.spare > 0),
  })).filter((section) => section.rows.length > 0);
}

/** The picks that can be recycled right now: another phone may have built or recycled some since. */
export function fittingPicks(sections: readonly SpareSection[], wanted: Wanted): RecyclePick[] {
  return sections
    .flatMap((section) => section.rows)
    .map(({ item, spare }) => ({ itemId: item.id, cards: Math.min(wanted[item.id] ?? 0, spare) }))
    .filter((pick) => pick.cards > 0);
}

/** One card more or less of an item, within what is spare. */
export function stepPick(wanted: Wanted, itemId: ItemId, spare: number, by: 1 | -1): Wanted {
  const now = Math.min(wanted[itemId] ?? 0, spare);
  return { ...wanted, [itemId]: Math.max(0, Math.min(spare, now + by)) };
}

/** "Select spares": every common to rare one, next to the epics and legendaries already picked by hand. */
export function withQuickPicks(s: OwnedAndPlaced, wanted: Wanted): Wanted {
  return { ...wanted, ...Object.fromEntries(quickPicks(s).map((p) => [p.itemId, p.cards])) };
}

export const pickedCards = (picks: readonly RecyclePick[]) => picks.reduce((n, p) => n + p.cards, 0);

export const cardsText = (n: number) => (n === 1 ? '1 card' : `${n} cards`);

/** "5 spare cards", and what that is in tiles for paths. */
export function spareText({ item, spare }: SpareRow): string {
  const cards = spare === 1 ? '1 spare card' : `${spare} spare cards`;
  return item.kind === 'path' ? `${cards} · ${spare * (item.tilesPerCard ?? 1)} tiles` : cards;
}

/** "Bakery, uncommon, 5 spare cards, 5 Wood each". */
export function spareA11yLabel(row: SpareRow): string {
  const { name, rarity } = row.item;
  return [name, rarity, spareText(row).replace(' · ', ', '), `${RECYCLE_WOOD[rarity]} Wood each`].join(', ');
}

/** The page's one button. */
export function recycleLabel(cards: number, wood: number): string {
  return cards > 0 ? `Recycle ${cardsText(cards)} · +${wood.toLocaleString('en-US')} Wood` : 'Pick cards to recycle';
}
