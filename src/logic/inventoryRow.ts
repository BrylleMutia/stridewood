// The City tab's card row (a horizontal scroll view over the inventory).

/**
 * Whether the row must go back to its start after its list changed. A shorter
 * list keeps the old offset, which can sit past its last card (a switch to an
 * account with fewer cards left the row empty until a swipe). A longer or equal
 * list keeps the player's position.
 */
export function inventoryRowResets(previousCount: number, count: number): boolean {
  return count < previousCount;
}
