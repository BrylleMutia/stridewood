/** An action without its text: icon, the gap after it and the padding around both (dp). */
const ACTION_FRAME = 37;
/** Padding and edges of the box around the actions. */
const BOX_FRAME = 11;
/** A label's width at the normal text size: a fixed part plus this per letter. Measured from "Move" to "Put away 7 tiles". */
const LABEL = 13;
const LETTER = 5;

/** What a second row of actions adds to the card's height. */
export const ACTION_ROW = 44;

/**
 * Splits the detail card's actions into rows that fit into `room` dp. Wrapping would do that too, but
 * a wrapped box takes all the width there is and covers the map for nothing.
 */
export function actionRows<T extends { label: string }>(actions: readonly T[], room: number, fontScale: number): T[][] {
  const rows: T[][] = [];
  let used = 0;
  for (const action of actions) {
    const width = ACTION_FRAME + (LABEL + LETTER * action.label.length) * fontScale;
    if (rows.length === 0 || used + width > room) {
      rows.push([]);
      used = BOX_FRAME;
    }
    rows[rows.length - 1].push(action);
    used += width;
  }
  return rows;
}
