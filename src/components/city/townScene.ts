import type { SkImage, SkRect, SkRSXform } from '@shopify/react-native-skia';

import type { ItemId } from '../../data/sets/types';
import { FOREST_GAP, floorPath, forestTrees } from '../../logic/cityForest';
import { TILE } from '../../logic/cityGeometry';
import { depthOrder, layeredOrder, type Rect } from '../../logic/depthOrder';
import { pathMask, type Bounds, type Placed } from '../../state/gameLogic';
import { colors } from '../../theme/tokens';
import { project, shade, type Shape } from '../items/iso';
import { getItemArt, type ArtPiece } from '../items/itemShapes';
import { getPathShapes, isPathId } from '../items/pathShapes';
import { forestSheet, forestStamps } from './forestSheet';

/**
 * What a town is drawn from, back to front: the forest, the lawn, the paths, then the
 * buildings. Shared by the City tab's map and the picture a player shares, in the
 * CityMap drawing's units (see cityGeometry).
 */

export const GRASS_A = '#A3DC86';
export const GRASS_B = '#96D479';

/** The forest floor, outermost first: [lots past the lawn, colour]. */
const FOREST_FLOOR = [
  [17, shade(colors.mint.DEFAULT, 0.36)],
  [11, shade(colors.mint.DEFAULT, 0.16)],
] as const;
/** The clearing between the trees and the lawn: the panel's own colour. */
export const CLEARING = colors.mint.soft;

const fmt = (v: number) => Math.round(v * 1000) / 1000;

/** A lot on the ground. */
export function diamond(x: number, y: number): string {
  const pt = (px: number, py: number) => project(px * TILE, py * TILE, 0).map(fmt).join(' ');
  return `M${pt(x, y)} L${pt(x + 1, y)} L${pt(x + 1, y + 1)} L${pt(x, y + 1)} Z `;
}

/** The lots of a piece of land as two checker colours. */
export function buildGround(lawn: Bounds): { a: string; b: string } {
  let a = '';
  let b = '';
  for (let x = lawn.x; x < lawn.x + lawn.w; x++) {
    for (let y = lawn.y; y < lawn.y + lawn.h; y++) {
      // Same checker on every lot, negative ones too ((-1 + 0) % 2 is -1 in JS).
      if (Math.abs(x + y) % 2 === 0) a += diamond(x, y);
      else b += diamond(x, y);
    }
  }
  return { a, b };
}

export interface TownForest {
  floor: { color: string; path: string }[];
  clearing: string;
  /** The trees, as stamps of one image. */
  sheet: SkImage | null;
  sprites: SkRect[];
  transforms: SkRSXform[];
}

/** The forest around `cleared`: the lawn first, then any strips on sale. */
export function townForest(cleared: readonly Bounds[]): TownForest {
  return {
    floor: FOREST_FLOOR.map(([lots, color]) => ({ color, path: floorPath(cleared[0], lots) })),
    clearing: cleared.map((r) => floorPath(r, FOREST_GAP - 0.4)).join(' '),
    ...forestStamps(forestTrees(cleared)),
    sheet: forestSheet(),
  };
}

export interface TownPath {
  itemId: ItemId;
  x: number;
  y: number;
  shapes: Shape[];
}

export interface TownPiece extends TownPath {
  /** Which of the item's pieces this is (an L-shaped building has several). */
  piece: number;
  rect: ArtPiece['rect'];
}

/** A town's paths, and its buildings and props in drawing order. */
export interface TownObjects {
  paths: TownPath[];
  objects: TownPiece[];
  /** Per layer of beavers: how many of `objects` lie behind it. */
  layers: number[];
  /** The layer of each of `spots`. */
  layerOf: number[];
}

/**
 * A town's objects in drawing order, each path tile shaped by its walkable neighbours. `spots` are
 * where beavers may be: what stands there belongs between the objects.
 */
export function townObjects(placed: readonly Placed[], spots: readonly Rect[] = []): TownObjects {
  const city = { city: [...placed] };
  const paths = [...placed]
    .sort((p, q) => p.x + p.y - (q.x + q.y) || p.x - q.x)
    .flatMap((p) => (isPathId(p.itemId) ? [{ ...p, shapes: getPathShapes(p.itemId, pathMask(city, p.x, p.y)) }] : []));
  // Big and L-shaped objects break the x + y order: sort their pieces.
  const pieces = placed
    .filter((p) => !isPathId(p.itemId))
    .flatMap((p) => getItemArt(p.itemId).pieces.map((pc, i) => ({ ...p, piece: i, rect: pc.rect, shapes: pc.shapes })));
  const rects = pieces.map((p) => ({ x: p.x + p.rect[0], y: p.y + p.rect[1], w: p.rect[2], d: p.rect[3] }));
  if (spots.length === 0) return { paths, objects: depthOrder(rects).map((i) => pieces[i]), layers: [], layerOf: [] };

  const { steps, layerOf } = layeredOrder(rects, spots);
  const objects: TownPiece[] = [];
  const layers: number[] = [];
  for (const step of steps) {
    if (typeof step === 'number') objects.push(pieces[step]);
    else layers.push(objects.length);
  }
  return { paths, objects, layers, layerOf };
}
