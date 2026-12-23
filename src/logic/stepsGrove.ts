import { PINE_HALF, pinePath } from './cityForest';

/**
 * The ten pines on Home's steps card: one turns green for every tenth of
 * today's goal. Pure functions, in dp from the grove's top left corner.
 */

/** The card's height at the normal font size: the grove fills it, and stays at the bottom when larger text grows the card. */
export const GROVE_H = 90;
/** Narrower than this, ten trees are only a smudge: leave the grove out. */
export const GROVE_MIN_W = 52;
/** From this width on the trees have their full height. */
const FULL_W = 120;

interface GroveTree {
  /** 0 = touching the grove's left edge, 1 = its right edge. */
  x: number;
  /** Where it stands. */
  y: number;
  h: number;
  row: 'back' | 'front';
}

/** In the order they turn green: left to right, like a bar filling. */
export const GROVE_TREES: readonly GroveTree[] = [
  { x: 0.0, y: 83, h: 26, row: 'back' },
  { x: 0.1, y: 87, h: 21, row: 'front' },
  { x: 0.2, y: 80, h: 40, row: 'back' },
  { x: 0.36, y: 78, h: 54, row: 'back' },
  { x: 0.44, y: 86, h: 31, row: 'front' },
  { x: 0.56, y: 77, h: 45, row: 'back' },
  { x: 0.74, y: 76, h: 62, row: 'back' },
  { x: 0.72, y: 85, h: 30, row: 'front' },
  { x: 0.98, y: 76, h: 48, row: 'back' },
  { x: 0.92, y: 84, h: 35, row: 'front' },
];

/** How many trees today's steps have turned green. Multiplied first: `steps / goal` in decimals can miss a tenth by a hair. */
export function treesGrown(steps: number, goal: number): number {
  if (goal <= 0) return 0;
  const n = GROVE_TREES.length;
  return Math.max(0, Math.min(n, Math.floor((steps * n) / goal)));
}

export interface PlacedTree {
  /** The middle of its foot. */
  x: number;
  y: number;
  h: number;
  row: GroveTree['row'];
  /** The whole tree, and the half turned away from the light. */
  path: string;
  shade: string;
}

/** The trees for a grove `width` dp wide: spread over it, shorter when it is narrow, never past its edges. */
export function placeGrove(width: number): PlacedTree[] {
  const scale = Math.max(0.7, Math.min(1, width / FULL_W));
  return GROVE_TREES.map((t) => {
    const h = t.h * scale;
    const half = h * PINE_HALF;
    const x = half + t.x * (width - half * 2);
    return { x, y: t.y, h, row: t.row, path: pinePath(x, t.y, h, true), shade: pinePath(x, t.y, h, false) };
  });
}

/** The pale ground they stand on: it rises from nothing on the left, so it has no edge beside the text. */
export function groveGround(width: number): string {
  const w = width.toFixed(1);
  return `M0 ${GROVE_H} C${(width * 0.2).toFixed(1)} 77 ${(width * 0.55).toFixed(1)} 71 ${w} 71 L${w} ${GROVE_H} Z`;
}
