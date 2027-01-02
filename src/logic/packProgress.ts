/** How long one of the summary's progress cards takes to rise in. The bar before it is at rest by then. */
export const CARD_MS = 250;
/** How long a bar on such a card takes to fill. */
export const BAR_MS = 600;
/** The "Set complete!" confetti's run. */
export const COMPLETE_MS = 1000;

export interface PartTimes {
  /** Its card starts to rise. */
  card: number;
  /** Its bar or meter starts to move: the card is there. */
  bar: number;
}

export interface SummaryTimes {
  collection: PartTimes;
  /** "Set complete!": the collection bar is full. */
  complete: number;
  foils: PartTimes;
  /** The Legendary meter; it's always the last one. */
  pity: PartTimes;
}

/**
 * When each part of the summary moves, one after another, in ms from the moment the cards are
 * dealt. A bar with nothing new only takes its card's time. Under reduced motion nothing waits.
 */
export function summaryTimes(
  /** What is new. `foils` is null for a pack without foils, which has no foil card. */
  found: { items: number; foils: number | null; completed: boolean },
  reduceMotion: boolean,
): SummaryTimes {
  const cardMs = reduceMotion ? 0 : CARD_MS;
  const barMs = reduceMotion ? 0 : BAR_MS;
  const part = (card: number): PartTimes => ({ card, bar: card + cardMs });
  const end = ({ bar }: PartTimes, fills: boolean) => bar + (fills ? barMs : 0);

  const collection = part(0);
  const complete = end(collection, found.items > 0);
  const foils = part(complete + (found.completed && !reduceMotion ? COMPLETE_MS : 0));
  const pity = part(found.foils === null ? foils.card : end(foils, found.foils > 0));
  return { collection, complete, foils, pity };
}

/** What a screen reader says for the collection bar: "7 of 13 collected, 4 new". */
export function collectionA11yLabel({ before, after, total }: { before: number; after: number; total: number }): string {
  return `${after} of ${total} collected${after > before ? `, ${after - before} new` : ''}`;
}
