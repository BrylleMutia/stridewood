/** How long a bar on the summary's card takes to fill. */
export const BAR_MS = 450;
/** The "Set complete!" confetti's run. */
export const COMPLETE_MS = 1000;

export interface SummaryTimes {
  /** The collection bar starts to fill. */
  collection: number;
  /** "Set complete!": the collection bar is full. */
  complete: number;
  /** The foil bar starts to fill. */
  foils: number;
  /** The Legendary meter starts; it's always the last one. */
  pity: number;
}

/**
 * When each part of the summary moves, one after another, in ms from the moment the cards are
 * dealt. What has nothing new takes no time. Under reduced motion nothing waits.
 */
export function summaryTimes(
  found: { items: number; foils: number; completed: boolean },
  reduceMotion: boolean,
): SummaryTimes {
  if (reduceMotion) return { collection: 0, complete: 0, foils: 0, pity: 0 };
  const complete = found.items > 0 ? BAR_MS : 0;
  const foils = complete + (found.completed ? COMPLETE_MS : 0);
  return { collection: 0, complete, foils, pity: foils + (found.foils > 0 ? BAR_MS : 0) };
}

/** What a screen reader says for the collection bar: "7 of 13 collected, 4 new". */
export function collectionA11yLabel({ before, after, total }: { before: number; after: number; total: number }): string {
  return `${after} of ${total} collected${after > before ? `, ${after - before} new` : ''}`;
}
