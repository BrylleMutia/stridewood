/**
 * Whether the City's card row goes back to its start, given how many kinds of card
 * it showed and shows now. Fewer kinds means another player's cards (a reset, or
 * another account): building and recycling never take a kind off the row.
 */
export function cardRowRestarts(before: number, now: number): boolean {
  return now < before;
}
