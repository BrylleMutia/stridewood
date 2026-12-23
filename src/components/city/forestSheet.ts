import { createPicture, drawAsImageFromPicture, Skia, type SkImage, type SkRect, type SkRSXform } from '@shopify/react-native-skia';

import { PINE_HALF, pinePath, type ForestTree } from '../../logic/cityForest';
import { colors } from '../../theme/tokens';
import { shade } from '../items/iso';

/**
 * The forest around the lawn, drawn as stamps: one small picture per shade, and every
 * tree is a resized copy of one of them (Skia's Atlas, a single draw call). As paths the
 * same trees made panning the map about 60% slower: Skia re-cut every edge in each frame.
 */

/** Each shade's tree and its side turned away from the light: near, middle, far, nearly mist. */
const SHADES = [
  [shade(colors.pine.near, 0.12), colors.pine.near],
  [colors.pine.mid, shade(colors.pine.mid, -0.08)],
  [colors.pine.far, shade(colors.pine.far, -0.06)],
  [shade(colors.pine.far, 0.4), shade(colors.pine.far, 0.28)],
] as const;

/** Height of a stamp's tree in pixels: about life size on the 1x map, still clean when zoomed in. */
const TREE = 240;
/** Clear pixels around it, so neighbours never bleed in; the rounded foot reaches below the tree's base. */
const PAD = 4;
const FOOT = Math.ceil(TREE * PINE_HALF * 0.35) + PAD;
const CELL_W = Math.ceil(TREE * PINE_HALF * 2) + PAD * 2;
const CELL_H = TREE + PAD + FOOT;

let sheet: SkImage | null = null;

/** The four stamps side by side, drawn once per app run. */
export function forestSheet(): SkImage | null {
  sheet ??= drawAsImageFromPicture(
    createPicture((canvas) => {
      const paint = Skia.Paint();
      paint.setAntiAlias(true);
      SHADES.forEach((tones, i) => {
        tones.forEach((color, side) => {
          const path = Skia.Path.MakeFromSVGString(pinePath(CELL_W * (i + 0.5), PAD + TREE, TREE, side === 0));
          if (!path) return;
          paint.setColor(Skia.Color(color));
          canvas.drawPath(path, paint);
        });
      });
    }),
    { width: CELL_W * SHADES.length, height: CELL_H },
  );
  return sheet;
}

/** Which stamp each tree uses and where it goes, in the order given. */
export function forestStamps(trees: readonly ForestTree[]): { sprites: SkRect[]; transforms: SkRSXform[] } {
  const cells = SHADES.map((_, i) => Skia.XYWHRect(CELL_W * i, 0, CELL_W, CELL_H));
  return {
    sprites: trees.map((t) => cells[t.shade]),
    transforms: trees.map((t) => {
      const scale = t.h / TREE;
      return Skia.RSXform(scale, 0, t.x - (CELL_W / 2) * scale, t.y - (PAD + TREE) * scale);
    }),
  };
}
