// The Expand card (`ExpandConfirm`): how much padding its side buttons get, how many rows
// they take, and whether the Expand button's price goes under its label. The map frames the
// lawn above the card before the card has laid out, so both ask here instead of measuring.

/** The card's room for the buttons: the screen without the map's, the card's own and its inner margins. */
const AROUND = 70;
/** A label at font scale 1: the average of "North", "East", "South" and "West" in 12 px bold. */
const LABEL = 31;
/** The arrow (13), its gap to the label (3.5) and the border (4). */
const FIXED = 20.5;

export const CHIP_PADDING = { normal: 8.75, compact: 7 };
export const CHIP_GAP = { normal: 8, compact: 6 };

/**
 * `compact`: with their normal padding the buttons miss one row by a little, as on a 360 dp
 * phone. Two rows always use the normal padding.
 */
export function sideChips(width: number, fontScale: number, count: number): { compact: boolean; rows: number } {
  const fits = (size: 'normal' | 'compact') =>
    count * (LABEL * fontScale + FIXED + 2 * CHIP_PADDING[size]) + (count - 1) * CHIP_GAP[size] <= width - AROUND;
  if (fits('normal')) return { compact: false, rows: 1 };
  return fits('compact') ? { compact: true, rows: 1 } : { compact: false, rows: 2 };
}

/** "Cancel", "Expand", "·" and the widest price ("2,000") at font scale 1, in 16 px bold. */
const BUTTON_TEXT = 169;
/**
 * The gap after Cancel (7), Expand's padding (42), the dot's margins (14) and the Wood chip with
 * its gap (29.25), plus 3 to spare: Android rounds a font size up to whole pixels.
 */
const BUTTON_FIXED = 95.25;

/**
 * True when Expand and its price don't fit beside Cancel, as on a 360 dp phone at font scale
 * 1.3: the word would break in two (#309). Asks for the widest price, so the card looks the
 * same for every strip.
 */
export function priceGoesBelow(width: number, fontScale: number): boolean {
  return BUTTON_TEXT * fontScale + BUTTON_FIXED > width - AROUND;
}

/** About how tall the card is. Its text grows with the font size. */
export function expandCardHeight(width: number, fontScale: number, count: number): number {
  const chipLine = 16 * fontScale;
  const secondRow = sideChips(width, fontScale, count).rows > 1 ? 23 + chipLine : 0;
  const button = Math.max(56, 14 + (priceGoesBelow(width, fontScale) ? 2 : 1) * 24 * fontScale);
  return 56 + 40 * fontScale + chipLine + secondRow + button;
}
