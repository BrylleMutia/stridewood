import type { Transforms3d } from '@shopify/react-native-skia';

import { sizeOf } from '../data/items';
import { LOT_MAX, LOT_MIN, START_GRID, type Bounds, type Placed } from '../state/gameLogic';

/**
 * Where a city's lawn sits in the CityMap drawing, from its bounds. Plan
 * coordinates are iso units (TILE per lot); the drawing is their isometric
 * projection `((X − Y)·cos30, (X + Y)/2)`. Everything a 16×16 lawn at 0,0 gets
 * here equals the constants the map used before cities could grow.
 */

/** One lot spans this many iso units (the item drawings use a 4×4 footprint). */
export const TILE = 4;
export const COS30 = 0.8660254;
/** Room kept free below the front edges: in the zoom-1 fit, and above the trees standing there. */
export const FRONT_ROOM = 1.6;
/** Headroom above the lawn for tall buildings, in the zoom-1 fit. */
const HEADROOM = 10;
/** Max zoom on a 16×16 lawn: ≈2.6 × 16/12 keeps the biggest building as large as on the old 12×12 lawn. */
const BASE_MAX_ZOOM = 3.5;
/** Zoom for placing a building on a 16×16 lawn: one lot is ~36 dp wide instead of ~20. */
const BASE_BUILD_ZOOM = 1.8;
/** How far below the middle of the view the lawn's centre sits, in drawing units: tall buildings need room above. */
const BELOW_MIDDLE = 4 - FRONT_ROOM / 2;

/**
 * Top-down view. The iso projection is the plan squashed to half height, so
 * stretching it back by √3 and turning it −45° (around the lawn centre) lays the
 * lawn flat as an axis-aligned grid, √2·cos30 per plan unit. Turning it makes
 * it narrower, so it also zooms in by TOP_ZOOM (√2 would fill a square iso
 * lawn's full width; a bit less keeps a margin clear of the map controls):
 * plan point (X, Y) lands at centre + K·(X − Xc, Y − Yc), whatever the lawn's
 * centre (Xc, Yc). A long lawn is scaled down further by `topFit` around the
 * same centre (the whole drawing).
 */
export const TOP_ZOOM = 1.3;
export const K = Math.SQRT2 * COS30 * TOP_ZOOM;

export interface CityView {
  bounds: Bounds;
  /** The lawn's centre in plan units. */
  Xc: number;
  Yc: number;
  /** The lawn's centre in the drawing (the top-down view turns around it). */
  cx: number;
  cy: number;
  /** Top corner of the lawn diamond in the drawing, and the diamond's height. */
  top: number;
  lawnH: number;
  /** The box fitted into the view at zoom 1 (lawn + front room + headroom). */
  worldW: number;
  worldH: number;
  /**
   * Extra scale of the top-down view (≤ 1): it keeps the same share of the
   * world box as on a 16×16 lawn, so a long, narrow lawn still fits on screen.
   */
  topFit: number;
  /** Bigger lawns draw smaller lots at zoom 1, so they may zoom in further. */
  maxZoom: number;
  /** The zoom the first placement tap eases to, the same lot size on every lawn. */
  buildZoom: number;
}

function box(w: number, h: number) {
  return { worldW: (w + h) * TILE * COS30, worldH: ((w + h) * TILE) / 2 + FRONT_ROOM + HEADROOM };
}

const START_BOX = box(START_GRID, START_GRID);

export function cityView(b: Bounds): CityView {
  const Xc = (b.x + b.w / 2) * TILE;
  const Yc = (b.y + b.h / 2) * TILE;
  const { worldW, worldH } = box(b.w, b.h);
  const lotShrink = Math.max(1, (b.w + b.h) / (2 * START_GRID));
  const topFit = Math.min(1, worldW / START_BOX.worldW / (b.w / START_GRID), worldH / START_BOX.worldH / (b.h / START_GRID));
  return {
    bounds: b,
    Xc,
    Yc,
    cx: (Xc - Yc) * COS30,
    cy: (Xc + Yc) / 2,
    top: (b.x + b.y) * TILE / 2,
    lawnH: ((b.w + b.h) * TILE) / 2,
    worldW,
    worldH,
    topFit,
    maxZoom: BASE_MAX_ZOOM * lotShrink,
    buildZoom: BASE_BUILD_ZOOM * lotShrink,
  };
}

/** The ground point (plan units) drawn at an isometric drawing point; works for distances too. */
export function isoToPlan(lx: number, ly: number): [number, number] {
  'worklet';
  return [ly + lx / COS30 / 2, ly - lx / COS30 / 2];
}

/** The smallest rectangle holding all of them. */
export function union(rects: readonly Bounds[]): Bounds {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const w = Math.max(...rects.map((r) => r.x + r.w)) - x;
  const h = Math.max(...rects.map((r) => r.y + r.h)) - y;
  return { x, y, w, h };
}

/** The map view on screen, in dp. */
export interface Size {
  w: number;
  h: number;
}

/** The zoom-1 placement of the drawing in the view: drawing point p lands at (ox, oy) + unit · p. */
export interface Fit {
  unit: number;
  ox: number;
  oy: number;
}

/** The whole lawn (plus room for tall buildings) in the view, centred. */
export function fitLawn(g: CityView, size: Size): Fit {
  const unit = Math.min((size.w * 0.94) / g.worldW, (size.h * 0.86) / g.worldH);
  return { unit, ox: size.w / 2 - g.cx * unit, oy: size.h / 2 + (BELOW_MIDDLE - g.cy) * unit };
}

/** The player's camera: it zooms around the middle of the view, then pans (dp). */
export interface Camera {
  tx: number;
  ty: number;
  zoom: number;
}

export const WHOLE_LAWN: Camera = { tx: 0, ty: 0, zoom: 1 };

/** Lawn kept in view around the town when a city opens, in lots. */
const TOWN_MARGIN = 1;

/**
 * Where the camera is when a city opens in the 3D view: on what is built, framed as if that
 * were the lawn, so a town that fills its lawn gets the whole lawn.
 */
export function openingCamera(g: CityView, placed: readonly Placed[], size: Size): Camera {
  if (placed.length === 0) return WHOLE_LAWN;
  const m = TOWN_MARGIN;
  const town = cityView(
    union(
      placed.map((p) => {
        const [w, h] = sizeOf(p.itemId);
        return { x: p.x - m, y: p.y - m, w: w + 2 * m, h: h + 2 * m };
      }),
    ),
  );
  const { unit } = fitLawn(g, size);
  const fits = fitLawn(town, size).unit / unit;
  if (fits <= 1) return WHOLE_LAWN;
  const zoom = Math.min(fits, g.buildZoom);
  return { tx: (g.cx - town.cx) * unit * zoom, ty: (g.cy - town.cy) * unit * zoom, zoom };
}

/** The pan that keeps the same spot of the lawn in the middle when the map switches to `view`. */
export function panForView(g: CityView, tx: number, ty: number, view: 'iso' | 'top'): [tx: number, ty: number] {
  'worklet';
  const k = K * g.topFit;
  if (view === 'iso') return [((tx - ty) / k) * COS30, (tx + ty) / k / 2];
  const [X, Y] = isoToPlan(tx, ty);
  return [X * k, Y * k];
}

/** The whole drawing's extra scale while the view turns (`top`: 0 = 3D view, 1 = top view). */
export function topScale(g: CityView, top: number): number {
  'worklet';
  return 1 + (g.topFit - 1) * top;
}

/** Where a city's drawing goes in the view, as Skia transforms from the outside in. `fitLawn` comes after `camera`. */
export interface Placement {
  camera: Transforms3d;
  fitTop: Transforms3d;
  /** The lawn, and everything flat on it. */
  ground: Transforms3d;
}

export function placement(g: CityView, camera: Camera, size: Size, top: number): Placement {
  'worklet';
  return {
    camera: [
      { translateX: size.w / 2 + camera.tx },
      { translateY: size.h / 2 + camera.ty },
      { scale: camera.zoom },
      { translateX: -size.w / 2 },
      { translateY: -size.h / 2 },
    ],
    fitTop: [
      { translateX: g.cx },
      { translateY: g.cy },
      { scale: topScale(g, top) },
      { translateX: -g.cx },
      { translateY: -g.cy },
    ],
    // It lies down: scale Y by √3, turn −45°, zoom in, around the centre.
    ground: [
      { translateX: g.cx },
      { translateY: g.cy },
      { scale: 1 + (TOP_ZOOM - 1) * top },
      { rotate: (-Math.PI / 4) * top },
      { scaleY: 1 + (Math.sqrt(3) - 1) * top },
      { translateX: -g.cx },
      { translateY: -g.cy },
    ],
  };
}

/**
 * A lot's key that doesn't depend on any city's bounds (every lot the server
 * can hold has one, and all are ≥ 0, so -1 can mean "none"). Buying a strip in
 * the north or west shifts row-major indices, but not these.
 */
const SPAN = LOT_MAX - LOT_MIN + 1;
export function lotKey(x: number, y: number): number {
  'worklet';
  return (y - LOT_MIN) * SPAN + (x - LOT_MIN);
}
export function keyX(key: number): number {
  'worklet';
  return (key % SPAN) + LOT_MIN;
}
export function keyY(key: number): number {
  'worklet';
  return Math.floor(key / SPAN) + LOT_MIN;
}
