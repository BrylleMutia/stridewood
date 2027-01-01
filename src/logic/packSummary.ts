// Where the pack summary puts its small cards: between the header and the text and buttons at the bottom.

const PER_ROW = 3;
/** Between two cards, in both directions. */
const GAP = 10;
/** Between the header and the first row. */
const HEADER_GAP = 8;
/** Between the last row and the text under it. */
const TEXT_GAP = 12;
const MAX_SCALE = 0.42;
/** Smaller than this, a card can't be recognised any more; only very large text on a short phone needs it. */
const MIN_SCALE = 0.15;

export interface SummaryGrid {
  /** Size of a small card, relative to a card of the revealed stack. */
  scale: number;
  /** Each card's centre, from the middle of the screen. */
  slots: { x: number; y: number }[];
}

interface Screen {
  width: number;
  height: number;
  /** A card of the revealed stack. */
  cardW: number;
  cardH: number;
  count: number;
  /** Where the header ends. */
  headerBottom: number;
  /** Where the summary's text starts. */
  textTop: number;
}

/**
 * The cards are as big as the screen's width allows. Where the rows are then too tall, as on a
 * short phone or with large text, they shrink until they fit between the header and the text.
 */
export function summaryGrid({ width, height, cardW, cardH, count, headerBottom, textTop }: Screen): SummaryGrid {
  const rows = Math.ceil(count / PER_ROW);
  const gaps = (rows - 1) * GAP;
  const top = headerBottom + HEADER_GAP;
  const bottom = textTop - TEXT_GAP;

  const byWidth = Math.min(MAX_SCALE, (width - 60) / (PER_ROW * cardW));
  const byHeight = (bottom - top - gaps) / (rows * cardH);
  const scale = Math.min(byWidth, Math.max(MIN_SCALE, byHeight));

  const w = cardW * scale;
  const h = cardH * scale;
  const gridH = rows * h + gaps;
  // A little above the middle, or higher when the text needs the room.
  const centre = Math.max(top + gridH / 2, Math.min(height * 0.47, bottom - gridH / 2));
  const slots = Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / PER_ROW);
    const inRow = Math.min(PER_ROW, count - row * PER_ROW);
    return {
      x: (i - row * PER_ROW - (inRow - 1) / 2) * (w + GAP),
      y: centre - height / 2 + (row - (rows - 1) / 2) * (h + GAP),
    };
  });
  return { scale, slots };
}
