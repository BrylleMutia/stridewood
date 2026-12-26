import { Group, PaintStyle, Path, Skia, createPicture, type SkCanvas, type SkPicture } from '@shopify/react-native-skia';
import React, { memo, useMemo } from 'react';

import type { ItemId } from '../../data/sets/types';
import { project } from './iso';
import { getItemArt, type ItemArtDef } from './itemShapes';

interface Props {
  id: ItemId;
  /** Box (in canvas coordinates) the illustration is fitted into. */
  x: number;
  y: number;
  width: number;
  height: number;
  /**
   * Draws the item as a mystery: every shape in this one colour (opaque), without its
   * see-through glows and contact shadow.
   */
  silhouette?: string;
}

/** Iso units per lot (the drawings use a 4×4 footprint per lot). */
const LOT = 4;
const COS30 = 0.8660254;
/** Breathing room around the footprint, in iso units. */
const MARGIN_W = 0.5;
/** Slab thickness plus the contact shadow below it. */
const BELOW = 0.55;
/**
 * Outline of a silhouette, in iso units. Faces that share an edge are antialiased one by
 * one, which leaves hairline seams in a single colour; the outline covers them.
 */
const SEAM = 0.05;

/** Where the drawing (tile units) lands in its box, and the contact shadow under its slab. */
function fitArt(art: ItemArtDef, x: number, y: number, width: number, height: number) {
  const W = art.size[0] * LOT;
  const D = art.size[1] * LOT;
  // The footprint diamond spans x from −D·cos30 to W·cos30 and y from 0 to (W + D)/2.
  const spanW = (W + D) * COS30 + MARGIN_W * 2;
  const spanH = art.height + (W + D) / 2 + BELOW;
  const unit = Math.min(width / spanW, height / spanH);
  const centreX = ((W - D) / 2) * COS30;
  const pt = (px: number, py: number) => {
    const [sx, sy] = project(px, py, 0);
    return `${sx.toFixed(2)} ${(sy + 0.4).toFixed(2)}`;
  };
  return {
    unit,
    originX: x + width / 2 - centreX * unit,
    originY: y + (height - spanH * unit) / 2 + art.height * unit,
    // contact shadow under the slab: the footprint's bounding diamond, nudged down
    shadow: `M${pt(0, 0)} L${pt(W, 0)} L${pt(W, D)} L${pt(0, D)} Z`,
  };
}

const SHADOW_COLOR = 'rgba(30,20,10,0.16)';

/** What a silhouette is made of: everything but the see-through glows. */
const solidShapes = (art: ItemArtDef) =>
  art.pieces.flatMap((piece) => piece.shapes.filter((s) => !s.color.startsWith('rgba')));

/** Draws SVG path strings onto a recording canvas. */
export function pen(canvas: SkCanvas) {
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  const draw = (d: string, color: string) => {
    const path = Skia.Path.MakeFromSVGString(d);
    if (!path) return;
    paint.setColor(Skia.Color(color));
    canvas.drawPath(path, paint);
    return path;
  };
  return { paint, draw };
}

const pictures = new Map<string, SkPicture>();

/**
 * `ItemArt` recorded once, for `<Picture>`: a big building is ~270 shapes, and mounting that
 * many elements twice (mystery and colour) kept the foil set's unlock waiting. Kept for good,
 * so only for the few items and sizes that need it.
 */
export function itemArtPicture({ id, x, y, width, height, silhouette }: Props): SkPicture {
  const key = [id, x, y, width, height, silhouette].join('|');
  const known = pictures.get(key);
  if (known) return known;
  const art = getItemArt(id);
  const { unit, originX, originY, shadow } = fitArt(art, x, y, width, height);
  const picture = createPicture((canvas) => {
    canvas.translate(originX, originY);
    canvas.scale(unit, unit);
    const { paint, draw } = pen(canvas);
    if (silhouette) {
      const solid = solidShapes(art);
      for (const s of solid) draw(s.d, silhouette);
      paint.setStyle(PaintStyle.Stroke);
      paint.setStrokeWidth(SEAM);
      draw(solid.map((s) => s.d).join(' '), silhouette);
    } else {
      draw(shadow, SHADOW_COLOR);
      for (const piece of art.pieces) for (const s of piece.shapes) draw(s.d, s.color);
    }
  });
  pictures.set(key, picture);
  return picture;
}

interface MapArt {
  picture: SkPicture;
  /** The drawing's highest point (tile units, negative: up from the anchor's back corner). */
  top: number;
}

const mapArts = new Map<string, MapArt>();

/**
 * An item as it stands in the city: tile units, its anchor lot's back corner at 0,0. One
 * recording, so the placement preview appears at once however many shapes it has.
 * `piece` records only that piece: among other buildings, each is sorted on its own.
 */
export function itemMapArt(id: ItemId, piece?: number): MapArt {
  const key = `${id}|${piece ?? ''}`;
  const known = mapArts.get(key);
  if (known) return known;
  const art = getItemArt(id);
  const [W, D] = [art.size[0] * LOT, art.size[1] * LOT];
  let top = 0;
  const picture = createPicture(
    (canvas) => {
      const { draw } = pen(canvas);
      for (const { shapes } of piece === undefined ? art.pieces : [art.pieces[piece]]) {
        for (const s of shapes) {
          const path = draw(s.d, s.color);
          if (path) top = Math.min(top, path.getBounds().y);
        }
      }
    },
    // Without bounds a recording starts at 0,0, and most of the drawing lies up and left of it.
    Skia.XYWHRect(-(D + LOT) * COS30, -art.height - LOT, (W + D + 2 * LOT) * COS30, art.height + (W + D) / 2 + 2 * LOT),
  );
  const made = { picture, top };
  mapArts.set(key, made);
  return made;
}

/**
 * Draws an item's isometric illustration. Must be rendered inside a Skia
 * <Canvas>. The shapes live in tile units, so one group transform scales the
 * whole drawing to fit the requested box. Multi-lot items are fitted by their
 * whole footprint, so a 3×2 theater shows smaller than a 1×1 lamp: its size
 * is part of what the card says.
 */
export const ItemArt = memo(function ItemArt({ id, x, y, width, height, silhouette }: Props) {
  const art = getItemArt(id);
  const { transform, shadow } = useMemo(() => {
    const fit = fitArt(art, x, y, width, height);
    return {
      transform: [{ translateX: fit.originX }, { translateY: fit.originY }, { scale: fit.unit }],
      shadow: fit.shadow,
    };
  }, [art, x, y, width, height]);

  if (silhouette) {
    const solid = solidShapes(art);
    return (
      <Group transform={transform} color={silhouette}>
        {solid.map((s, i) => (
          <Path key={i} path={s.d} />
        ))}
        <Path path={solid.map((s) => s.d).join(' ')} style="stroke" strokeWidth={SEAM} />
      </Group>
    );
  }

  return (
    <Group transform={transform}>
      <Path path={shadow} color={SHADOW_COLOR} />
      {art.pieces.map((piece, p) =>
        piece.shapes.map((s, i) => <Path key={`${p}-${i}`} path={s.d} color={s.color} />),
      )}
    </Group>
  );
});
