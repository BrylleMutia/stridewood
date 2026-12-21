/**
 * The click ripple a laid path line plays (`sound.tiles`): one click per tile, up
 * to `RIPPLE_MAX`, `RIPPLE_GAP_MS` apart, rising through the tile sounds' pitches so
 * the line sounds like it runs away from the finger. All tiles are built at once;
 * the ripple only says "many" without holding the player up.
 */

/** More clicks than this blur into a buzz; a long line just plays the full ripple. */
export const RIPPLE_MAX = 6;
export const RIPPLE_GAP_MS = 45;
/** build-tile-1..3, lowest pitch first. */
export const TILE_VARIANTS = 3;

export type RippleClick = { delayMs: number; variant: number };

/** The clicks for a line of `tiles` tiles (none for 0). Variants never go down. */
export function rippleDelays(tiles: number): RippleClick[] {
  const count = Math.min(Math.max(0, Math.floor(tiles)), RIPPLE_MAX);
  return Array.from({ length: count }, (_, i) => ({
    delayMs: i * RIPPLE_GAP_MS,
    variant: Math.floor((i * TILE_VARIANTS) / count),
  }));
}
