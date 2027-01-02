// Where the pack summary puts its small cards and its progress cards, between the header and the buttons.

const PER_ROW = 3;
/** Between two cards, in both directions. */
const GAP = 10;
/** The least space under the header, under the small cards and above the buttons. */
const MIN_SPACE = 12;
const MAX_SCALE = 0.42;
/** Smaller than this, a card can't be recognised any more; only very large text on a short phone needs it. */
const MIN_SCALE = 0.15;

export interface SummaryGrid {
  /** Size of a small card, relative to a card of the revealed stack. */
  scale: number;
  /** Each card's centre, from the middle of the screen. */
  slots: { x: number; y: number }[];
  /** The space under the header, under the cards and above the buttons: the same everywhere. */
  space: number;
  /** The progress cards share one card: three would make the small cards smaller. */
  oneCard: boolean;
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
  /** The progress cards together, with "Set complete!" above them. 0 without any. */
  progressH: number;
  /** How much less height they need as one card. */
  oneCardSaves: number;
  /** Where the buttons start. */
  buttonsTop: number;
}

/**
 * The cards are as big as the screen's width allows, and the height that is left is shared out
 * evenly. Where the rows are too tall for that, as on a short phone or with large text, the progress
 * cards become one, and if that isn't enough the small cards shrink.
 */
export function summaryGrid(screen: Screen): SummaryGrid {
  const { width, height, cardW, cardH, count, headerBottom, progressH, oneCardSaves, buttonsTop } = screen;
  const rows = Math.ceil(count / PER_ROW);
  const gaps = (rows - 1) * GAP;
  const spaces = progressH > 0 ? 3 : 2;
  const byWidth = Math.min(MAX_SCALE, (width - 60) / (PER_ROW * cardW));
  const byHeight = (free: number) => (free - spaces * MIN_SPACE - gaps) / (rows * cardH);

  const freeAsIs = buttonsTop - headerBottom - progressH;
  const oneCard = progressH > 0 && byHeight(freeAsIs) < byWidth;
  const free = freeAsIs + (oneCard ? oneCardSaves : 0);
  const scale = Math.min(byWidth, Math.max(MIN_SCALE, byHeight(free)));

  const w = cardW * scale;
  const h = cardH * scale;
  const gridH = rows * h + gaps;
  const space = Math.max(MIN_SPACE, (free - gridH) / spaces);
  const centre = headerBottom + space + gridH / 2;
  const slots = Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / PER_ROW);
    const inRow = Math.min(PER_ROW, count - row * PER_ROW);
    return {
      x: (i - row * PER_ROW - (inRow - 1) / 2) * (w + GAP),
      y: centre - height / 2 + (row - (rows - 1) / 2) * (h + GAP),
    };
  });
  return { scale, slots, space, oneCard };
}
