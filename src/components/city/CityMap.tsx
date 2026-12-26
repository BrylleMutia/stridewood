import { Atlas, Canvas, DashPathEffect, Group, Path, PathOp, Picture, Skia, rrect, rect, vec, type SkPath } from '@shopify/react-native-skia';
import React, { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import {
  GestureDetector,
  useCompetingGestures,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import {
  Easing,
  ReduceMotion,
  interpolate,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { cellsOf, getItem, type Cell } from '../../data/items';
import { RARITY_COLOR } from '../../data/rarity';
import type { ItemId } from '../../data/sets/types';
import { haptic } from '../../lib/haptics';
import { depthOrder } from '../../logic/depthOrder';
import { FOREST_GAP, floorPath, forestTrees } from '../../logic/cityForest';
import { cityView, FRONT_ROOM, isoToPlan, keyX, keyY, lotKey, TILE, type CityView } from '../../logic/cityGeometry';
import {
  buttonSpot,
  HOLD_MS,
  hitsBox,
  landing,
  lotOwners,
  panToKeep,
  RING_DELAY_MS,
  type GhostPlan,
} from '../../logic/placePreview';
import {
  expandStrip,
  grownSide,
  inBounds,
  pathMask,
  stripRows,
  type Bounds,
  type CitySide,
  type Placed,
} from '../../state/gameLogic';
import { REDUCE_MOTION, SPRING } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { project, shade, type Shape } from '../items/iso';
import { ItemArt, itemMapArt } from '../items/ItemArt';
import { getItemArt, type ArtPiece } from '../items/itemShapes';
import { getPathShapes, isPathId } from '../items/pathShapes';
import { forestSheet, forestStamps } from './forestSheet';
import { PLACE_BUTTONS, PlaceButtons } from './PlaceButtons';

const C = 0.8660254;
const MIN_ZOOM = 0.7;
/** From this share of the building zoom on, `zoomToBuild` leaves the player's own zoom alone. */
const CLOSE_ENOUGH = 0.75;
// The whole lawn fits the view at zoom 1, so a bigger lawn draws smaller lots;
// its max zoom grows to match (`cityView(...).maxZoom`).
// Camera and view springs stay stiffness-based: they carry the fling velocity
// and are already calm (damping ratio ~0.86-0.9). Everything else is theme/motion.
const CAMERA_SPRING = { stiffness: 220, damping: 24, mass: 0.8 } as const;
const VIEW_SPRING = { stiffness: 150, damping: 20, mass: 0.9 } as const;

const GRASS_A = '#A3DC86';
const GRASS_B = '#96D479';

/**
 * Top-down view. The iso projection is the plan squashed to half height, so
 * stretching it back by √3 and turning it −45° (around the lawn centre) lays the
 * lawn flat as an axis-aligned grid, √2·cos30 per plan unit. Turning it makes
 * it narrower, so it also zooms in by TOP_ZOOM (√2 would fill a square iso
 * lawn's full width; a bit less keeps a margin clear of the map controls):
 * plan point (X, Y) lands at centre + K·(X − Xc, Y − Yc), whatever the lawn's
 * centre (Xc, Yc). A long lawn is scaled down further by `topFit` around the
 * same centre (the whole drawing, so hit-testing undoes it in `toLocal`).
 */
const TOP_ZOOM = 1.3;
const K = Math.SQRT2 * C * TOP_ZOOM;
const TOKEN = TILE * K - 0.6;

/** Plan coordinates (iso units) → top-down canvas coordinates (same space as the iso drawing). */
function toTop(g: CityView, X: number, Y: number): [number, number] {
  'worklet';
  return [g.cx + (X - g.Xc) * K, g.cy + (Y - g.Yc) * K];
}

/** The lot (`lotKey`) under a top-down canvas point, or -1 off the lawn. */
function topLot(g: CityView, lx: number, ly: number): number {
  'worklet';
  const gx = Math.floor(((lx - g.cx) / K + g.Xc) / TILE);
  const gy = Math.floor(((ly - g.cy) / K + g.Yc) / TILE);
  const b = g.bounds;
  return gx >= b.x && gy >= b.y && gx < b.x + b.w && gy < b.y + b.h ? lotKey(gx, gy) : -1;
}

export interface CityMapHandle {
  zoomBy: (factor: number) => void;
  recenter: () => void;
  /**
   * Zooms in to building size around a point of the map view, which stays where
   * it is on screen. Does nothing when the camera is already about that close.
   */
  zoomToBuild: (at: MapPoint) => void;
}

/** A point in the map view (dp from its top left corner). */
export interface MapPoint {
  x: number;
  y: number;
}

/**
 * What a picked card would cover: `build` lots are drawn green, `missing` ones
 * red (a building that doesn't fit, or a path line's lots past the tiles on hand).
 * The item itself stands on them, see-through.
 */
export interface PlaceGhost extends GhostPlan {
  itemId: ItemId;
  /** The lot its anchor stands on (where a path line starts). */
  at: { x: number; y: number };
  /** What its confirm button reads out. */
  confirmLabel: string;
}

interface Props {
  placed: Placed[];
  /** The city's lawn (it may have grown into negative lots). */
  bounds: Bounds;
  selected: { x: number; y: number } | null;
  /** 'top' shows the lawn from above, for editing (tokens + drag to move/swap). */
  view: 'iso' | 'top';
  /**
   * A lot was tapped (null off the lawn: every number is a real lot on some
   * city). A tap on a building's walls or roof reports that building's anchor;
   * a tap on the ground reports that lot. `at` is the finger, for `zoomToBuild`.
   */
  onTileTap: (lot: { x: number; y: number } | null, at: MapPoint) => void;
  /** The picked card's footprint (or path line) where it would be built. */
  placing?: PlaceGhost | null;
  /** The ghost's own buttons: take it away, or build it. */
  onPlaceRemove?: () => void;
  onPlaceConfirm?: () => void;
  /** The ghost of a building or prop was held and dragged: its anchor goes to this lot. */
  onPlaceCarry?: (lot: { x: number; y: number }) => void;
  /** Pixels at the bottom covered by the detail card: the ghost's buttons stay above it. */
  coverBottom?: number;
  /** Top view: an object was dragged so its anchor moves from one lot to another (same shape there = swap). */
  onMove: (fx: number, fy: number, tx: number, ty: number) => void;
  /**
   * The city on screen. The lawn's framing eases and a bought strip fades
   * in only while it stays the same city (a switch shows the new one at once).
   */
  cityId?: string | null;
  /**
   * Expand mode: the sides whose strip of land can be bought, drawn as ghost
   * strips and framed with the lawn. Taps then only pick a strip (`onGhostTap`).
   * Keep the same array while it doesn't change.
   */
  ghosts?: readonly CitySide[];
  /** The ghost strip picked for the confirm card. */
  picked?: CitySide | null;
  /** Expand mode: a tap on a ghost strip (null anywhere else). */
  onGhostTap?: (side: CitySide | null) => void;
  /**
   * Expand mode: pixels at the bottom covered by its card, framed above. Only
   * while ghost strips show, so the frame leaves expand mode in one move.
   */
  insetBottom?: number;
}

/** The zoom-1 placement of the drawing in the view: drawing point p lands at (ox, oy) + unit · p. */
interface Fit {
  unit: number;
  ox: number;
  oy: number;
}

/** The forest floor, outermost first: [lots past the lawn, colour]. */
const FOREST_FLOOR = [
  [17, shade(colors.mint.DEFAULT, 0.36)],
  [11, shade(colors.mint.DEFAULT, 0.16)],
] as const;
/** The clearing between the trees and the lawn: the panel's own colour. */
const CLEARING = colors.mint.soft;

/** The ghost's item, faded as one piece: a group's own opacity would fade each wall and show the ones behind. */
const SEE_THROUGH = Skia.Paint();
SEE_THROUGH.setAlphaf(0.6);

/** What the map's own controls cover, off limits for the ghost's buttons: the hint on top, the zoom column on the right. */
const CONTROLS = { left: 12, top: 56, right: 72 };

/** The hold ring's radius (dp): wide enough to show around a fingertip. */
const RING_R = 34;
const RING = Skia.PathBuilder.Make().addArc(rect(-RING_R, -RING_R, 2 * RING_R, 2 * RING_R), -90, 359.999).detach();

/** Has the finger been on the ghost since `downAt` (0: it isn't) for long enough to see the ring? */
function isHold(downAt: number): boolean {
  'worklet';
  return downAt > 0 && Date.now() - downAt >= RING_DELAY_MS;
}

/** The ghost of a building or prop, as gestures need it: what a finger can hold, and its footprint. */
interface GhostBody {
  x: number;
  y: number;
  /** Flat [dx, dy, dx, dy, …]. */
  cells: number[];
  /** Its pieces in plan units. */
  boxes: Parameters<typeof hitsBox>[2][];
}

/** Is this drawing point on the ghost: any lot of its token, or its walls and roof in the 3D view? */
function hitsGhost(g: CityView, body: GhostBody, lx: number, ly: number, topView: boolean): boolean {
  'worklet';
  if (topView) {
    const lot = topLot(g, lx, ly);
    if (lot < 0) return false;
    for (let i = 0; i < body.cells.length; i += 2) {
      if (lotKey(body.x + body.cells[i], body.y + body.cells[i + 1]) === lot) return true;
    }
    return false;
  }
  const [X, Y] = isoToPlan(lx, ly);
  return body.boxes.some((b) => hitsBox(X, Y, b));
}

/**
 * The ghost being carried by the finger. React only hears where it was dropped, a few frames
 * later, so until its `at` has caught up these values say where the ghost is.
 */
interface Carry {
  /** 1 while the finger holds it. */
  active: SharedValue<number>;
  /** Where it was picked up and dropped (`lotKey`); the same once React has caught up. */
  from: SharedValue<number>;
  to: SharedValue<number>;
  /** The art's anchor in lots, fractions included: it follows the finger 1:1. */
  x: SharedValue<number>;
  y: SharedValue<number>;
  /** The lot its anchor is over, and whether it fits there. */
  lotX: SharedValue<number>;
  lotY: SharedValue<number>;
  fits: SharedValue<boolean>;
  lift: SharedValue<number>;
}

/** Is the block of the ghost on lot `here` still where `carry` says, not where React says? */
function carried(c: Carry, here: number): boolean {
  'worklet';
  return c.active.value === 1 || (here === c.from.value && c.to.value !== c.from.value);
}

const NO_SIDES: readonly CitySide[] = [];
/** How far below its place a new row of land starts (drawing units): barely, level ground has nothing to rise out of. */
const RISE = 1.2;
/** The delay between rows. */
const RISE_STAGGER = 70;

const fmt = (v: number) => Math.round(v * 1000) / 1000;

/** A 1×1 piece (path tiles). */
const UNIT_RECT: ArtPiece['rect'] = [0, 0, 1, 1];

function diamond(x: number, y: number): string {
  const p = [
    project(x * TILE, y * TILE, 0),
    project((x + 1) * TILE, y * TILE, 0),
    project((x + 1) * TILE, (y + 1) * TILE, 0),
    project(x * TILE, (y + 1) * TILE, 0),
  ];
  return `M${fmt(p[0][0])} ${fmt(p[0][1])} L${fmt(p[1][0])} ${fmt(p[1][1])} L${fmt(p[2][0])} ${fmt(p[2][1])} L${fmt(p[3][0])} ${fmt(p[3][1])} Z `;
}

/** Moves a drawing from lot (0, 0) to this one. */
const lotOffset = (x: number, y: number) => {
  const [ox, oy] = project(x * TILE, y * TILE, 0);
  return [{ translateX: ox }, { translateY: oy }];
};

/**
 * Outline of a set of lots on the ground: only the edges that don't touch
 * another lot of the set, so a multi-lot object gets one border, not a grid.
 */
function outline(cells: readonly (readonly [number, number])[]): string {
  const has = new Set(cells.map(([x, y]) => `${x},${y}`));
  const pt = (x: number, y: number) => project(x * TILE, y * TILE, 0).map(fmt).join(' ');
  let d = '';
  for (const [x, y] of cells) {
    if (!has.has(`${x},${y - 1}`)) d += `M${pt(x, y)} L${pt(x + 1, y)} `;
    if (!has.has(`${x + 1},${y}`)) d += `M${pt(x + 1, y)} L${pt(x + 1, y + 1)} `;
    if (!has.has(`${x},${y + 1}`)) d += `M${pt(x + 1, y + 1)} L${pt(x, y + 1)} `;
    if (!has.has(`${x - 1},${y}`)) d += `M${pt(x, y + 1)} L${pt(x, y)} `;
  }
  return d;
}

/**
 * Top view: the token under an object, one rounded shape covering its whole
 * footprint (an L stays one L, without a seam between its pieces). Unit = one
 * lot on the top-down grid (TILE · K). Memoised per item.
 */
const tokenPaths = new Map<ItemId, SkPath>();
function tokenPath(itemId: ItemId): SkPath {
  let path = tokenPaths.get(itemId);
  if (path) return path;
  const L = TILE * K;
  const m = 0.3;
  const pieces = getItemArt(itemId).pieces;
  for (const pc of pieces) {
    const [dx, dy, w, d] = pc.rect;
    // Sides shared in full with another piece reach across the gap, so the union is seamless.
    const shared = (side: 'l' | 'r' | 't' | 'b') =>
      pieces.some((o) => {
        if (o === pc) return false;
        const [ox, oy, ow, od] = o.rect;
        if (side === 't') return oy + od === dy && ox <= dx && ox + ow >= dx + w;
        if (side === 'b') return oy === dy + d && ox <= dx && ox + ow >= dx + w;
        if (side === 'l') return ox + ow === dx && oy <= dy && oy + od >= dy + d;
        return ox === dx + w && oy <= dy && oy + od >= dy + d;
      });
    const x0 = dx * L + (shared('l') ? -m : m);
    const y0 = dy * L + (shared('t') ? -m : m);
    const x1 = (dx + w) * L - (shared('r') ? -m : m);
    const y1 = (dy + d) * L - (shared('b') ? -m : m);
    const one = Skia.PathBuilder.Make().addRRect(rrect(rect(x0, y0, x1 - x0, y1 - y0), 1, 1)).detach();
    path = path ? (Skia.Path.MakeFromOp(path, one, PathOp.Union) ?? path) : one;
  }
  tokenPaths.set(itemId, path!);
  return path!;
}

/** The lots of a piece of land as two checker colours. */
function buildGround(lawn: Bounds) {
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

/** The four edges of a rectangle of lots on the ground. */
function rectOutline(r: Bounds): string {
  const pt = (x: number, y: number) => project(x * TILE, y * TILE, 0).map(fmt).join(' ');
  const [x0, y0, x1, y1] = [r.x, r.y, r.x + r.w, r.y + r.h];
  return `M${pt(x0, y0)} L${pt(x1, y0)} L${pt(x1, y1)} L${pt(x0, y1)} Z`;
}

/** The smallest rectangle holding all of them. */
function union(rects: readonly Bounds[]): Bounds {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const w = Math.max(...rects.map((r) => r.x + r.w)) - x;
  const h = Math.max(...rects.map((r) => r.y + r.h)) - y;
  return { x, y, w, h };
}

/**
 * One row of a freshly bought strip: its lots fade in with a small lift, `index`
 * rows after the first. Invisible until its spring starts, so the new land never
 * flashes in at full size.
 */
const RisingRow = memo(function RisingRow({
  ground,
  index,
  onDone,
}: {
  ground: ReturnType<typeof buildGround>;
  index: number;
  onDone?: () => void;
}) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.set(
      withDelay(
        index * RISE_STAGGER,
        withSpring(1, SPRING.settle, (finished) => {
          if (finished && onDone) scheduleOnRN(onDone);
        }),
      ),
    );
  }, [p, index, onDone]);
  const transform = useDerivedValue(() => [{ translateY: (1 - p.value) * RISE }]);
  return (
    <Group transform={transform} opacity={p}>
      <Path path={ground.a} color={GRASS_A} />
      <Path path={ground.b} color={GRASS_B} />
    </Group>
  );
});

/**
 * A placed item that springs up out of the ground. Shapes come from the parent
 * so path tiles can change shape (re-connect) without remounting or re-popping.
 * Dimmed while it is being dragged in the top view.
 */
const Building = memo(function Building({
  shapes,
  x,
  y,
  rect: pieceRect,
  dragFrom,
}: {
  shapes: Shape[];
  /** The object's anchor lot. */
  x: number;
  y: number;
  /** This piece's lots relative to the anchor (the whole object for rectangles). */
  rect: ArtPiece['rect'];
  dragFrom: SharedValue<number>;
}) {
  const [ox, oy] = project(x * TILE, y * TILE, 0);
  const index = lotKey(x, y);
  const grow = useSharedValue(0);
  useEffect(() => {
    grow.set(withSpring(1, SPRING.pop));
  }, [grow]);
  const transform = useDerivedValue(() => [
    { scaleX: 0.6 + 0.4 * grow.value },
    { scaleY: grow.value },
  ]);
  const opacity = useDerivedValue(() => (dragFrom.value === index ? 0.3 : 1));
  return (
    <Group transform={[{ translateX: ox }, { translateY: oy }]} opacity={opacity}>
      {/* grow from the piece's front corner so it rises out of the ground */}
      <Group origin={vec(...project((pieceRect[0] + pieceRect[2]) * TILE, (pieceRect[1] + pieceRect[3]) * TILE, 0))} transform={transform}>
        {shapes.map((s, i) => (
          <Path key={i} path={s.d} color={s.color} />
        ))}
      </Group>
    </Group>
  );
});

/**
 * The tile behind a token: a rarity-tinted rounded shape covering the item's
 * footprint, with a soft drop shadow. Drawn from the anchor lot's top-left corner.
 */
function TokenFace({ itemId }: { itemId: ItemId }) {
  const tint = RARITY_COLOR[getItem(itemId)?.rarity ?? 'common'];
  const shape = tokenPath(itemId);
  const [w, d] = getItemArt(itemId).size;
  const bw = w * TILE * K;
  const bh = d * TILE * K;
  return (
    <>
      <Group transform={[{ translateX: 0.1 }, { translateY: 0.35 }]}>
        <Path path={shape} color="rgba(30,50,30,0.18)" />
      </Group>
      <Path path={shape} color={tint.light} />
      <Path path={shape} style="stroke" strokeWidth={0.16} color={tint.main} />
      {/* The art stands on its token and may rise above it: bigger, so it reads at map size. */}
      <ItemArt id={itemId} x={-0.1 * bw} y={-0.3 * bh} width={1.2 * bw} height={1.25 * bh} />
    </>
  );
}

/** The block under a building's ghost: green where it fits, red where it doesn't. Snaps from lot to lot while carried. */
function GhostBlock({
  itemId,
  x,
  y,
  fits,
  pulse,
  carry,
}: {
  itemId: ItemId;
  x: number;
  y: number;
  fits: boolean;
  pulse: SharedValue<number>;
  carry: Carry;
}) {
  const { fill, edge } = useMemo(() => {
    const cells = cellsOf(itemId);
    return { fill: cells.map(([dx, dy]) => diamond(dx, dy)).join(''), edge: outline(cells) };
  }, [itemId]);
  const here = lotKey(x, y);
  const transform = useDerivedValue(() => {
    const on = carried(carry, here);
    const X = (on ? carry.lotX.value : x) * TILE;
    const Y = (on ? carry.lotY.value : y) * TILE;
    return [{ translateX: (X - Y) * C }, { translateY: (X + Y) / 2 }];
  });
  const color = useDerivedValue(() =>
    (carried(carry, here) ? carry.fits.value : fits) ? colors.primary.DEFAULT : colors.danger.DEFAULT,
  );
  return (
    <Group transform={transform}>
      <Path path={fill} color={color} opacity={pulse} />
      {/* The white edge keeps the green readable on grass. */}
      <Path path={edge} style="stroke" strokeWidth={1} strokeCap="round" color="#FFFFFF" />
      <Path path={edge} style="stroke" strokeWidth={0.45} strokeCap="round" color={color} />
    </Group>
  );
}

/**
 * The picked building or prop on its ghost lots, see-through, in whichever view is showing.
 * Pops in on each new lot; carried, it follows the finger.
 */
const Preview = memo(function Preview({
  itemId,
  x,
  y,
  geo,
  isoLayer,
  tokenLayer,
  carry,
}: {
  itemId: ItemId;
  x: number;
  y: number;
  geo: CityView;
  isoLayer: SharedValue<number>;
  tokenLayer: SharedValue<number>;
  carry: Carry;
}) {
  const [w, d] = getItemArt(itemId).size;
  const here = lotKey(x, y);
  const pop = useSharedValue(0.9);
  useEffect(() => {
    // Just dropped here: it's settling already.
    if (carry.to.get() === here) {
      pop.set(1);
      return;
    }
    pop.set(0.9);
    pop.set(withSpring(1, SPRING.pop));
  }, [pop, here, carry]);
  /** The anchor in lots: under the finger while carried, then springing onto its lot. */
  const at = useDerivedValue(() =>
    carried(carry, here) || here === carry.to.value ? { x: carry.x.value, y: carry.y.value } : { x, y },
  );
  const isoAt = useDerivedValue(() => [
    { translateX: (at.value.x - at.value.y) * TILE * C },
    { translateY: ((at.value.x + at.value.y) * TILE) / 2 - 1.4 * carry.lift.value },
  ]);
  const topAt = useDerivedValue(() => {
    const [px, py] = toTop(geo, at.value.x * TILE, at.value.y * TILE);
    return [{ translateX: px }, { translateY: py - 0.4 * TOKEN * carry.lift.value }];
  });
  const scale = useDerivedValue(() => [{ scale: pop.value * (1 + 0.06 * carry.lift.value) }]);
  return (
    <Group layer={SEE_THROUGH}>
      <Group transform={isoAt} opacity={isoLayer}>
        <Group origin={vec(...project((w * TILE) / 2, (d * TILE) / 2, 0))} transform={scale}>
          <Picture picture={itemMapArt(itemId).picture} />
        </Group>
      </Group>
      <Group transform={topAt} opacity={tokenLayer}>
        <Group origin={vec((w * TILE * K) / 2, (d * TILE * K) / 2)} transform={scale}>
          <TokenFace itemId={itemId} />
        </Group>
      </Group>
    </Group>
  );
});

/** Top view: a building or prop as a flat token on its lot. Pops in when it lands. */
const Token = memo(function Token({
  itemId,
  x,
  y,
  geo,
  dragFrom,
}: {
  itemId: ItemId;
  x: number;
  y: number;
  geo: CityView;
  dragFrom: SharedValue<number>;
}) {
  const [w, d] = getItemArt(itemId).size;
  // Pops around the middle of its footprint.
  const [cx, cy] = toTop(geo, (x + w / 2) * TILE, (y + d / 2) * TILE);
  const index = lotKey(x, y);
  const pop = useSharedValue(0.9);
  useEffect(() => {
    pop.set(withSpring(1, SPRING.pop));
  }, [pop]);
  const transform = useDerivedValue(() => [
    { translateX: cx },
    { translateY: cy },
    { scale: pop.value },
    { translateX: (-w * TILE * K) / 2 },
    { translateY: (-d * TILE * K) / 2 },
  ]);
  const opacity = useDerivedValue(() => (dragFrom.value === index ? 0.3 : 1));
  return (
    <Group transform={transform} opacity={opacity}>
      <TokenFace itemId={itemId} />
    </Group>
  );
});

/**
 * The player's isometric city: its lawn (16×16 or bigger) drawn in one Skia canvas, with
 * camera pan (drag), zoom (pinch or the +/- buttons) and tile taps. The camera
 * lives in shared values and is applied as a Skia transform, so moving around
 * never re-renders React and stays sharp at any zoom.
 *
 * `view="top"` morphs the same drawing into a top-down editing view (one shared
 * value drives the ground transform and the cross-fade to tokens). There, a
 * press-and-hold on an object picks it up: drag it to another lot, drop it on a
 * taken lot to swap the two. A building's ghost can be held and carried in both views.
 */
export const CityMap = memo(
  forwardRef<CityMapHandle, Props>(function CityMap(
    {
      placed,
      bounds,
      selected,
      view,
      onTileTap,
      onMove,
      placing = null,
      onPlaceRemove,
      onPlaceConfirm,
      onPlaceCarry,
      coverBottom = 0,
      cityId = null,
      ghosts,
      picked = null,
      onGhostTap,
      insetBottom = 0,
    },
    ref,
  ) {
    const [size, setSize] = useState({ w: 0, h: 0 });
    const ground = useMemo(() => buildGround(bounds), [bounds]);
    const geo = useMemo(() => cityView(bounds), [bounds]);

    // Ghost strips belong to the lawn they were shown for: once it grows (our
    // purchase, or another phone's), they're stale, so the frame goes straight
    // to the new lawn instead of the new lawn plus strips that are about to go.
    const wantGhosts = !!ghosts && ghosts.length > 0;
    const [ghostBase, setGhostBase] = useState<Bounds | null>(null);
    if (wantGhosts && ghostBase === null) setGhostBase(bounds);
    if (!wantGhosts && ghostBase !== null) setGhostBase(null);
    const shownGhosts = wantGhosts && (ghostBase ?? bounds) === bounds ? ghosts : NO_SIDES;
    const strips = useMemo(() => shownGhosts.map((side) => ({ side, rect: expandStrip(bounds, side) })), [shownGhosts, bounds]);
    const ghostPaths = useMemo(
      () => strips.map(({ side, rect }) => { const g = buildGround(rect); return { side, fill: g.a + g.b, edge: rectOutline(rect) }; }),
      [strips],
    );
    // The town is a clearing: pines all around the lawn, off the strips on sale. One still
    // layer under everything, so it costs nothing until the camera moves.
    const forest = useMemo(() => {
      const cleared = [bounds, ...strips.map((g) => g.rect)];
      return {
        floor: FOREST_FLOOR.map(([lots, color]) => ({ color, path: floorPath(bounds, lots) })),
        clearing: cleared.map((r) => floorPath(r, FOREST_GAP - 0.4)).join(' '),
        ...forestStamps(forestTrees(cleared)),
        sheet: forestSheet(),
      };
    }, [bounds, strips]);
    /** What the zoom-1 view frames: the lawn, plus the ghost strips in expand mode. */
    const frameGeo = useMemo(
      () => (strips.length > 0 ? cityView(union([bounds, ...strips.map((g) => g.rect)])) : geo),
      [strips, bounds, geo],
    );
    // Worklets read the lawn from here, so a bigger lawn (bought on another
    // phone) applies without re-creating any gesture.
    const geoSV = useSharedValue(geo);
    useEffect(() => {
      geoSV.set(geo);
    }, [geo, geoSV]);

    const tx = useSharedValue(0);
    const ty = useSharedValue(0);
    const zoom = useSharedValue(1);
    const startX = useSharedValue(0);
    const startY = useSharedValue(0);
    const startZoom = useSharedValue(1);
    const pulse = useSharedValue(0.4);

    // 0 = isometric, 1 = top-down.
    const top = useSharedValue(view === 'top' ? 1 : 0);
    useEffect(() => {
      top.set(withSpring(view === 'top' ? 1 : 0, VIEW_SPRING));
    }, [view, top]);

    // Drag-to-move (top view): the lifted object's anchor lot (`lotKey`), which of its lots
    // the finger holds (offset from the anchor), where the finger is, and where
    // the anchor would land (may be off the lawn while dragging).
    const dragFrom = useSharedValue(-1);
    const grabX = useSharedValue(0);
    const grabY = useSharedValue(0);
    const hoverX = useSharedValue(0);
    const hoverY = useSharedValue(0);
    /** 0 nothing under the finger, 1 fits, 2 swap, 3 blocked or off the lawn. */
    const hoverState = useSharedValue(0);
    const dragX = useSharedValue(0);
    const dragY = useSharedValue(0);
    const lift = useSharedValue(0);
    const [dragItem, setDragItem] = useState<ItemId | null>(null);

    // For gesture worklets, all keyed by `lotKey`: the anchor covering each
    // taken lot, and each anchor's footprint as flat [dx, dy, dx, dy, …].
    const owner = useSharedValue<Record<number, number>>({});
    const shapeAt = useSharedValue<Record<number, number[]>>({});
    useEffect(() => {
      const shapes: Record<number, number[]> = {};
      for (const p of placed) shapes[lotKey(p.x, p.y)] = cellsOf(p.itemId).flat();
      owner.set(lotOwners(placed));
      shapeAt.set(shapes);
    }, [placed, owner, shapeAt]);

    /** Where the dragged object would land with its anchor on (ax, ay): fits, swap or blocked. */
    const judge = (ax: number, ay: number): number => {
      'worklet';
      const from = dragFrom.value;
      const cells = shapeAt.value[from] ?? [0, 0];
      const spot = landing(cells, ax, ay, geoSV.value.bounds, owner.value, from);
      if (spot !== 'taken') return spot === 'free' ? 1 : 3;
      // Swap: an object with the very same footprint anchored right there.
      const other = shapeAt.value[lotKey(ax, ay)];
      if (other && other.length === cells.length && other.every((v, i) => v === cells[i])) return 2;
      return 3;
    };

    useEffect(() => {
      pulse.set(
        withRepeat(
          withSequence(withTiming(0.85, { duration: 600 }), withTiming(0.35, { duration: 600 })),
          -1,
        ),
      );
    }, [pulse]);

    // Fit the whole lawn (plus room for tall buildings) into the view, centred
    // above any card covering the bottom.
    const fit = useMemo((): Fit => {
      const g = frameGeo;
      const h = Math.max(1, size.h - (strips.length > 0 ? insetBottom : 0));
      const unit = size.w > 0 ? Math.min((size.w * 0.94) / g.worldW, (h * 0.86) / g.worldH) : 1;
      return {
        unit,
        ox: size.w / 2 - g.cx * unit,
        oy: (h - (g.lawnH + FRONT_ROOM) * unit) / 2 + 4 * unit - g.top * unit,
      };
    }, [size, frameGeo, strips, insetBottom]);

    // Within one city, a new frame (expand mode on or off, a bought strip)
    // eases over from the old one, and a strip that was just bought fades in
    // row by row. Both start while rendering, so the first frame drawn with the
    // new lawn still shows the old framing and no new land yet.
    const [seen, setSeen] = useState({ cityId, bounds, fit, size });
    const [fitAnim, setFitAnim] = useState<{ id: number; from: Fit } | null>(null);
    const [growth, setGrowth] = useState<{ from: Bounds; to: Bounds; side: CitySide } | null>(null);
    if (seen.cityId !== cityId || seen.bounds !== bounds || seen.fit !== fit) {
      const animate = seen.cityId === cityId && seen.size === size && size.w > 0 && !REDUCE_MOTION;
      if (!animate) {
        setFitAnim(null);
        setGrowth(null);
      } else {
        if (seen.fit !== fit) setFitAnim({ id: (fitAnim?.id ?? 0) + 1, from: seen.fit });
        const side = seen.bounds !== bounds ? grownSide(seen.bounds, bounds) : null;
        if (side) setGrowth({ from: seen.bounds, to: bounds, side });
      }
      setSeen({ cityId, bounds, fit, size });
    }

    // 0 → 1 from `fitAnim.from` to `fit`. `flipId` says which ease `flip` is
    // running, so until the effect below starts this one, the old frame shows.
    const flip = useSharedValue(1);
    const flipId = useSharedValue(0);
    const fitMoving = useDerivedValue(() => {
      const q = fitAnim ? (flipId.value === fitAnim.id ? flip.value : 0) : 1;
      const a = fitAnim?.from ?? fit;
      return [
        { translateX: a.ox + (fit.ox - a.ox) * q },
        { translateY: a.oy + (fit.oy - a.oy) * q },
        { scale: a.unit + (fit.unit - a.unit) * q },
      ];
    });
    const endFit = (id: number) => setFitAnim((cur) => (cur?.id === id ? null : cur));
    useEffect(() => {
      if (!fitAnim) return;
      const id = fitAnim.id;
      flip.set(0);
      flipId.set(id);
      flip.set(
        withSpring(1, SPRING.settle, (finished) => {
          if (finished) scheduleOnRN(endFit, id);
        }),
      );
    }, [fitAnim, flip, flipId]);
    const fitStatic = useMemo(
      () => [{ translateX: fit.ox }, { translateY: fit.oy }, { scale: fit.unit }],
      [fit],
    );

    const growing = growth && growth.to === bounds ? growth : null;
    const growthLayers = useMemo(() => {
      if (!growing) return null;
      const rows = stripRows(growing.from, growing.side).map((r, i) => ({ ground: buildGround(r), index: i }));
      // Draw back to front: north and west strips lie behind the old lawn, their farthest row first.
      const behind = growing.side === 'north' || growing.side === 'west';
      return { old: buildGround(growing.from), behind, last: rows.length - 1, rows: behind ? [...rows].reverse() : rows };
    }, [growing]);
    const endGrowth = useCallback(() => setGrowth(null), []);
    // The picked strip breathes, softer than the selection (it's a big area).
    const ghostPulse = useDerivedValue(() => 0.3 + pulse.value * 0.3);

    const camera = useDerivedValue(() => [
      { translateX: size.w / 2 + tx.value },
      { translateY: size.h / 2 + ty.value },
      { scale: zoom.value },
      { translateX: -size.w / 2 },
      { translateY: -size.h / 2 },
    ]);

    // The lawn (and everything flat on it) lies down: scale Y by √3, turn −45°, zoom in, around the centre.
    const groundMorph = useDerivedValue(() => {
      const g = geoSV.value;
      return [
        { translateX: g.cx },
        { translateY: g.cy },
        { scale: 1 + (TOP_ZOOM - 1) * top.value },
        { rotate: (-Math.PI / 4) * top.value },
        { scaleY: 1 + (Math.sqrt(3) - 1) * top.value },
        { translateX: -g.cx },
        { translateY: -g.cy },
      ];
    });
    /** The whole drawing's extra top-view scale (1 in the iso view and for square lawns). */
    const topScale = (): number => {
      'worklet';
      return 1 + (geoSV.value.topFit - 1) * top.value;
    };
    const fitTop = useDerivedValue(() => {
      const g = geoSV.value;
      return [{ translateX: g.cx }, { translateY: g.cy }, { scale: topScale() }, { translateX: -g.cx }, { translateY: -g.cy }];
    });
    const isoLayer = useDerivedValue(() => interpolate(top.value, [0, 0.45], [1, 0], 'clamp'));
    const tokenLayer = useDerivedValue(() => interpolate(top.value, [0.5, 1], [0, 1], 'clamp'));

    useImperativeHandle(
      ref,
      () => ({
        zoomBy: (f) => {
          zoom.set(withSpring(Math.min(geo.maxZoom, Math.max(MIN_ZOOM, zoom.value * f)), CAMERA_SPRING));
        },
        recenter: () => {
          tx.set(withSpring(0, CAMERA_SPRING));
          ty.set(withSpring(0, CAMERA_SPRING));
          zoom.set(withSpring(1, CAMERA_SPRING));
        },
        zoomToBuild: (at) => {
          const [from, to] = [zoom.value, geo.buildZoom];
          if (from > to * CLOSE_ENOUGH) return;
          tx.set(withSpring(panToKeep(at.x, size.w, tx.value, from, to), CAMERA_SPRING));
          ty.set(withSpring(panToKeep(at.y, size.h, ty.value, from, to), CAMERA_SPRING));
          zoom.set(withSpring(to, CAMERA_SPRING));
        },
      }),
      [tx, ty, zoom, geo, size],
    );

    const clampPan = (v: number, extent: number) => {
      'worklet';
      const limit = extent * 0.5 * zoom.value;
      return Math.min(limit, Math.max(-limit, v));
    };

    /** Screen point → drawing coordinates: undo the camera, then the fit, then the top view's extra scale. */
    const toLocal = (x: number, y: number): [number, number] => {
      'worklet';
      const qx = (x - size.w / 2 - tx.value) / zoom.value + size.w / 2;
      const qy = (y - size.h / 2 - ty.value) / zoom.value + size.h / 2;
      const g = geoSV.value;
      const s = topScale();
      return [g.cx + ((qx - fit.ox) / fit.unit - g.cx) / s, g.cy + ((qy - fit.oy) / fit.unit - g.cy) / s];
    };

    /** Drawing coordinates → screen point (the way back from `toLocal`). */
    const toScreen = (lx: number, ly: number) => {
      'worklet';
      const g = geoSV.value;
      const s = topScale();
      const qx = fit.ox + fit.unit * (g.cx + (lx - g.cx) * s);
      const qy = fit.oy + fit.unit * (g.cy + (ly - g.cy) * s);
      return {
        x: (qx - size.w / 2) * zoom.value + size.w / 2 + tx.value,
        y: (qy - size.h / 2) * zoom.value + size.h / 2 + ty.value,
      };
    };

    const pan = usePanGesture({
      minDistance: 6,
      onBegin: () => {
        'worklet';
        startX.set(tx.value);
        startY.set(ty.value);
      },
      onUpdate: (e) => {
        'worklet';
        tx.set(clampPan(startX.value + e.translationX, size.w));
        ty.set(clampPan(startY.value + e.translationY, size.h));
      },
      onDeactivate: (e) => {
        'worklet';
        // A short glide in the flick direction, then settle.
        tx.set(withSpring(clampPan(tx.value + e.velocityX * 0.08, size.w), CAMERA_SPRING));
        ty.set(withSpring(clampPan(ty.value + e.velocityY * 0.08, size.h), CAMERA_SPRING));
      },
    });

    const pinch = usePinchGesture({
      onBegin: () => {
        'worklet';
        startZoom.set(zoom.value);
      },
      onUpdate: (e) => {
        'worklet';
        // Soft limits: you can push a little past min/max, it springs back on release.
        const raw = startZoom.value * e.scale;
        const lo = MIN_ZOOM * 0.85;
        const hi = geoSV.value.maxZoom * 1.15;
        zoom.set(Math.min(hi, Math.max(lo, raw)));
      },
      onDeactivate: () => {
        'worklet';
        zoom.set(withSpring(Math.min(geoSV.value.maxZoom, Math.max(MIN_ZOOM, zoom.value)), CAMERA_SPRING));
      },
    });

    /** The ghost of a building or prop, for the finger to tap or hold (a path's is only its lots). */
    const ghostBody = useMemo((): GhostBody | null => {
      if (!placing || isPathId(placing.itemId)) return null;
      const { x, y } = placing.at;
      const { pieces, height } = getItemArt(placing.itemId);
      return {
        x,
        y,
        cells: cellsOf(placing.itemId).flat(),
        boxes: pieces.map(({ rect: [dx, dy, w, d] }) => ({
          x0: (x + dx) * TILE,
          y0: (y + dy) * TILE,
          x1: (x + dx + w) * TILE,
          y1: (y + dy + d) * TILE,
          height,
        })),
      };
    }, [placing]);

    const active = useSharedValue(0);
    const from = useSharedValue(-1);
    const to = useSharedValue(-1);
    const artX = useSharedValue(0);
    const artY = useSharedValue(0);
    const lotX = useSharedValue(0);
    const lotY = useSharedValue(0);
    const fitsThere = useSharedValue(true);
    const carryLift = useSharedValue(0);
    const carry = useMemo(
      (): Carry => ({ active, from, to, x: artX, y: artY, lotX, lotY, fits: fitsThere, lift: carryLift }),
      [active, from, to, artX, artY, lotX, lotY, fitsThere, carryLift],
    );
    const ghostKey = ghostBody ? lotKey(ghostBody.x, ghostBody.y) : -1;
    useEffect(() => {
      // React has caught up with the drop: from here on it says where the ghost is.
      if (ghostKey >= 0 && ghostKey === to.get()) from.set(ghostKey);
    }, [ghostKey, from, to]);
    /** Where the finger went down, in the drawing. */
    const holdX = useSharedValue(0);
    const holdY = useSharedValue(0);
    /** The hold ring: how full, how visible, and where (the finger, in the map view). */
    const ring = useSharedValue(0);
    const ringShown = useSharedValue(0);
    const ringX = useSharedValue(0);
    const ringY = useSharedValue(0);
    /** When the finger went down on the ghost, 0 for anywhere else. */
    const ghostDownAt = useSharedValue(0);

    const onGhost = (lx: number, ly: number): boolean => {
      'worklet';
      return ghostBody !== null && hitsGhost(geoSV.value, ghostBody, lx, ly, top.value > 0.5);
    };

    // Hold the ghost until the ring is full, then drag it to another lot. Moving before that
    // lets the camera pan win; a second finger ends it, for the pinch.
    const hold = usePanGesture({
      enabled: ghostBody !== null,
      maxPointers: 1,
      activateAfterLongPress: HOLD_MS,
      onBegin: (e) => {
        'worklet';
        if (!onGhost(...toLocal(e.x, e.y))) return;
        ringX.set(e.x);
        ringY.set(e.y);
        ringShown.set(1);
        ring.set(0);
        // Under reduced motion too: it says how long to hold.
        ring.set(
          withDelay(
            RING_DELAY_MS,
            withTiming(1, {
              duration: HOLD_MS - RING_DELAY_MS,
              easing: Easing.linear,
              reduceMotion: ReduceMotion.Never,
            }),
            ReduceMotion.Never,
          ),
        );
      },
      onActivate: (e) => {
        'worklet';
        const [lx, ly] = toLocal(e.x, e.y);
        if (!ghostBody || !onGhost(lx, ly)) {
          // A long press anywhere else: behave like a normal camera drag.
          startX.set(tx.value - e.translationX);
          startY.set(ty.value - e.translationY);
          return;
        }
        holdX.set(lx);
        holdY.set(ly);
        artX.set(ghostBody.x);
        artY.set(ghostBody.y);
        lotX.set(ghostBody.x);
        lotY.set(ghostBody.y);
        fitsThere.set(landing(ghostBody.cells, ghostBody.x, ghostBody.y, geoSV.value.bounds, owner.value) === 'free');
        from.set(ghostKey);
        to.set(ghostKey);
        active.set(1);
        carryLift.set(withSpring(1, SPRING.settle));
        ring.set(1);
        ringShown.set(withTiming(0, { duration: 220 }));
        scheduleOnRN(haptic.light);
      },
      onUpdate: (e) => {
        'worklet';
        if (!ghostBody || active.value === 0) {
          tx.set(clampPan(startX.value + e.translationX, size.w));
          ty.set(clampPan(startY.value + e.translationY, size.h));
          return;
        }
        // The anchor moves over the ground as far as the finger does, wherever it holds the ghost.
        const [lx, ly] = toLocal(e.x, e.y);
        const dx = lx - holdX.value;
        const dy = ly - holdY.value;
        const [X, Y] = top.value > 0.5 ? [dx / K, dy / K] : isoToPlan(dx, dy);
        artX.set(ghostBody.x + X / TILE);
        artY.set(ghostBody.y + Y / TILE);
        const ax = Math.round(ghostBody.x + X / TILE);
        const ay = Math.round(ghostBody.y + Y / TILE);
        if (ax === lotX.value && ay === lotY.value) return;
        lotX.set(ax);
        lotY.set(ay);
        fitsThere.set(landing(ghostBody.cells, ax, ay, geoSV.value.bounds, owner.value) === 'free');
        scheduleOnRN(haptic.tick);
      },
      onDeactivate: (e) => {
        'worklet';
        if (!ghostBody || active.value === 0) return;
        const b = geoSV.value.bounds;
        const [ax, ay] = [lotX.value, lotY.value];
        const stays = !e.canceled && ax >= b.x && ay >= b.y && ax < b.x + b.w && ay < b.y + b.h;
        const [x, y] = stays ? [ax, ay] : [ghostBody.x, ghostBody.y];
        to.set(lotKey(x, y));
        artX.set(withSpring(x, SPRING.settle));
        artY.set(withSpring(y, SPRING.settle));
        carryLift.set(withSpring(0, SPRING.settle));
        active.set(0);
        scheduleOnRN(endCarry, x, y, stays);
      },
      onFinalize: () => {
        'worklet';
        // Let go (or moved) too early: the ring drains away.
        if (ring.value < 1) ring.set(withTiming(0, { duration: 120 }));
        if (active.value === 0) return;
        // The ghost went away while it was held: forget where the finger had it.
        active.set(0);
        from.set(-1);
        to.set(-1);
        carryLift.set(0);
      },
    });

    function endCarry(x: number, y: number, stays: boolean) {
      if (!stays) haptic.warning();
      else if (lotKey(x, y) !== ghostKey) onPlaceCarry?.({ x, y });
    }

    const tap = useTapGesture({
      maxDistance: 10,
      onBegin: (e) => {
        'worklet';
        ghostDownAt.set(onGhost(...toLocal(e.x, e.y)) ? Date.now() : 0);
      },
      onActivate: (e) => {
        'worklet';
        // The ring was showing: a hold let go early, which must not build.
        if (isHold(ghostDownAt.value)) return;
        const [lx, ly] = toLocal(e.x, e.y);
        scheduleOnRN(resolveTap, lx, ly, top.value > 0.5, e.x, e.y);
      },
    });

    // Top view only: hold still on an object to pick it up, then drag. Moving
    // before the hold lets the camera pan win instead (competing gestures). Off while a
    // building's ghost is up, which has its own, longer hold.
    const drag = usePanGesture({
      enabled: view === 'top' && ghostBody === null,
      activateAfterLongPress: 280,
      onActivate: (e) => {
        'worklet';
        const [lx, ly] = toLocal(e.x, e.y);
        const lot = topLot(geoSV.value, lx, ly);
        const anchor = lot >= 0 ? (owner.value[lot] ?? -1) : -1;
        if (anchor >= 0) {
          dragFrom.set(anchor);
          grabX.set(keyX(lot) - keyX(anchor));
          grabY.set(keyY(lot) - keyY(anchor));
          hoverX.set(keyX(anchor));
          hoverY.set(keyY(anchor));
          hoverState.set(1);
          dragX.set(lx);
          dragY.set(ly);
          lift.set(withSpring(1, SPRING.settle));
          scheduleOnRN(beginDrag, anchor);
        } else {
          // Long press on bare lawn: behave like a normal camera drag.
          dragFrom.set(-1);
          startX.set(tx.value - e.translationX);
          startY.set(ty.value - e.translationY);
        }
      },
      onUpdate: (e) => {
        'worklet';
        if (dragFrom.value < 0) {
          tx.set(clampPan(startX.value + e.translationX, size.w));
          ty.set(clampPan(startY.value + e.translationY, size.h));
          return;
        }
        const [lx, ly] = toLocal(e.x, e.y);
        dragX.set(lx);
        dragY.set(ly);
        const lot = topLot(geoSV.value, lx, ly);
        if (lot < 0) {
          if (hoverState.value !== 0) scheduleOnRN(haptic.tick);
          hoverState.set(0);
          return;
        }
        // The held lot follows the finger; the anchor keeps its offset from it.
        const ax = keyX(lot) - grabX.value;
        const ay = keyY(lot) - grabY.value;
        if (ax !== hoverX.value || ay !== hoverY.value || hoverState.value === 0) {
          hoverX.set(ax);
          hoverY.set(ay);
          hoverState.set(judge(ax, ay));
          scheduleOnRN(haptic.tick);
        }
      },
      onDeactivate: (e) => {
        'worklet';
        if (dragFrom.value < 0) return;
        const from = dragFrom.value;
        const ok = !e.canceled && (hoverState.value === 1 || hoverState.value === 2);
        const to = ok ? lotKey(hoverX.value, hoverY.value) : -1;
        dragFrom.set(-1);
        lift.set(withSpring(0, SPRING.settle));
        scheduleOnRN(endDrag, from, to);
      },
    });

    const gesture = useCompetingGestures(hold, drag, tap, useSimultaneousGestures(pan, pinch));

    function beginDrag(lot: number) {
      const item = placed.find((p) => lotKey(p.x, p.y) === lot);
      if (!item) return;
      haptic.medium();
      setDragItem(item.itemId);
    }

    function endDrag(from: number, to: number) {
      setDragItem(null);
      if (to < 0) {
        haptic.warning();
        return;
      }
      if (to === from) return;
      onMove(keyX(from), keyY(from), keyX(to), keyY(to));
    }

    // Buildings are tall, so a tap on a roof should hit that building rather
    // than the ground tile behind it. Check buildings front-to-back first.
    function resolveTap(lx: number, ly: number, topView: boolean, sx: number, sy: number) {
      const at = { x: sx, y: sy };
      // The ghost is drawn over everything, so it's hit first.
      if (ghostBody && hitsGhost(geo, ghostBody, lx, ly, topView)) {
        onTileTap({ x: ghostBody.x, y: ghostBody.y }, at);
        return;
      }
      if (topView) {
        const lot = topLot(geo, lx, ly);
        onTileTap(lot < 0 ? null : { x: keyX(lot), y: keyY(lot) }, at);
        return;
      }
      // The ground point under the tap.
      const [X, Y] = isoToPlan(lx, ly);
      if (strips.length > 0) {
        const gx = Math.floor(X / TILE);
        const gy = Math.floor(Y / TILE);
        onGhostTap?.(strips.find((g) => inBounds(g.rect, gx, gy))?.side ?? null);
        return;
      }
      // Front to back over every piece: is the tap inside its box (footprint × art height)?
      for (let i = objects.length - 1; i >= 0; i--) {
        const p = objects[i];
        if (isPathId(p.itemId)) continue;
        const [dx, dy, w, d] = p.rect;
        const x0 = (p.x + dx) * TILE;
        const y0 = (p.y + dy) * TILE;
        if (hitsBox(X, Y, { x0, y0, x1: x0 + w * TILE, y1: y0 + d * TILE, height: getItemArt(p.itemId).height })) {
          onTileTap({ x: p.x, y: p.y }, at);
          return;
        }
      }
      const gx = Math.floor(X / TILE);
      const gy = Math.floor(Y / TILE);
      onTileTap(inBounds(bounds, gx, gy) ? { x: gx, y: gy } : null, at);
    }

    // Back-to-front, with each path tile shaped by its walkable neighbours.
    // Paths are flat, so they ride the ground morph; everything else fades to tokens.
    const { paths, objects } = useMemo(() => {
      const city = { city: placed };
      const sorted = [...placed].sort((p, q) => p.x + p.y - (q.x + q.y) || p.x - q.x);
      return {
        paths: sorted
          .flatMap((p) =>
            isPathId(p.itemId) ? [{ ...p, shapes: getPathShapes(p.itemId, pathMask(city, p.x, p.y)) }] : [],
          ),
        // Big and L-shaped objects break the x + y order: sort their pieces.
        objects: (() => {
          const pieces = placed
            .filter((p) => !isPathId(p.itemId))
            .flatMap((p) => getItemArt(p.itemId).pieces.map((pc, i) => ({ ...p, piece: i, rect: pc.rect, shapes: pc.shapes })));
          const order = depthOrder(
            pieces.map((p) => ({ x: p.x + p.rect[0], y: p.y + p.rect[1], w: p.rect[2], d: p.rect[3] })),
          );
          return order.map((i) => pieces[i]);
        })(),
      };
    }, [placed]);
    // The selection covers every lot of the object anchored there (or just the lot).
    const selCells = useMemo((): Cell[] => {
      if (!selected) return [];
      const at = placed.find((p) => p.x === selected.x && p.y === selected.y);
      return (at ? cellsOf(at.itemId) : [[0, 0] as Cell]).map(([dx, dy]) => [selected.x + dx, selected.y + dy] as Cell);
    }, [selected, placed]);
    const selPath = selCells.length > 0 ? selCells.map(([x, y]) => diamond(x, y)).join('') : null;
    const selOutline = selCells.length > 0 ? outline(selCells) : null;

    /** A path line's lots, in two colours (a building's ghost is a `GhostBlock`). */
    const placingPaths = useMemo(() => {
      if (!placing || !isPathId(placing.itemId)) return [];
      const group = (lots: PlaceGhost['build'], color: string) => {
        const cells = lots.map(({ x, y }) => [x, y] as Cell);
        return { color, fill: cells.map(([x, y]) => diamond(x, y)).join(''), edge: outline(cells) };
      };
      return [group(placing.build, colors.primary.DEFAULT), group(placing.missing, colors.danger.DEFAULT)].filter(
        (g) => g.fill !== '',
      );
    }, [placing]);

    /** A path ghost's tiles, joined to each other and to the paths around them. */
    const placingTiles = useMemo(() => {
      if (!placing || !isPathId(placing.itemId)) return null;
      const { itemId, build } = placing;
      if (!isPathId(itemId)) return null;
      const city = { city: [...placed, ...build.map(({ x, y }) => ({ itemId, x, y }))] };
      return [...build]
        .sort((p, q) => p.x + p.y - (q.x + q.y) || p.x - q.x)
        .map(({ x, y }) => ({ x, y, shapes: getPathShapes(itemId, pathMask(city, x, y)) }));
    }, [placing, placed]);

    // The middle of the ghost's top and bottom edges in the drawing, in either view: its
    // buttons go there. A path line runs diagonally in the 3D view, so there its farthest
    // and nearest lots stand in for it.
    const ghostEdges = useMemo(() => {
      if (!placing) return null;
      const lots = [...placing.build, ...placing.missing];
      if (lots.length === 0) return null;
      const box = union(lots.map(({ x, y }) => ({ x, y, w: 1, h: 1 })));
      const path = isPathId(placing.itemId);
      const back = lots.reduce((a, b) => (b.x + b.y < a.x + a.y ? b : a));
      const front = lots.reduce((a, b) => (b.x + b.y > a.x + a.y ? b : a));
      const [midX] = project((box.x + box.w / 2) * TILE, (box.y + box.h / 2) * TILE, 0);
      const [backX, backY] = project(back.x * TILE, back.y * TILE, 0);
      const [frontX, frontY] = project((front.x + 1) * TILE, (front.y + 1) * TILE, 0);
      const [, originY] = project(box.x * TILE, box.y * TILE, 0);
      const [, cornerY] = project((box.x + box.w) * TILE, (box.y + box.h) * TILE, 0);
      const [topX, topY] = toTop(geo, (box.x + box.w / 2) * TILE, box.y * TILE);
      const [, topEnd] = toTop(geo, 0, (box.y + box.h) * TILE);
      return {
        iso: path
          ? { above: { x: backX, y: backY }, below: { x: frontX, y: frontY } }
          : { above: { x: midX, y: originY + itemMapArt(placing.itemId).top }, below: { x: midX, y: cornerY } },
        // A token's art stands above it (`TokenFace`).
        top: { above: { x: topX, y: topY - (path ? 0 : 0.3 * box.h * TILE * K) }, below: { x: topX, y: topEnd } },
      };
    }, [placing, geo]);
    /** Where the ghost's buttons are in the map view. */
    const placeSpot = useDerivedValue(() => {
      if (!ghostEdges) return { x: 0, y: 0 };
      const edges = top.value > 0.5 ? ghostEdges.top : ghostEdges.iso;
      return buttonSpot(toScreen(edges.above.x, edges.above.y), toScreen(edges.below.x, edges.below.y), PLACE_BUTTONS, {
        left: CONTROLS.left,
        top: CONTROLS.top,
        right: size.w - CONTROLS.right,
        bottom: size.h - coverBottom - 8,
      });
    });

    /** Out of the way while the ghost is carried, back once React knows its new lot. */
    const buttonsShown = useDerivedValue<number>(() => withTiming(carried(carry, ghostKey) ? 0 : 1, { duration: 120 }));
    const ringTransform = useDerivedValue(() => [
      { translateX: ringX.value },
      { translateY: ringY.value },
      // Full: a small swell as it fades.
      { scale: 1 + 0.15 * (1 - ringShown.value) },
    ]);
    const ringOpacity = useDerivedValue(() => Math.min(1, ring.value * 8) * ringShown.value);

    // The lifted object follows the finger; the lot under it is outlined
    // green (free), blue (swap) or red (off the lawn).
    const liftTransform = useDerivedValue(() => [
      { translateX: dragX.value },
      // Held a little above the finger, so the outlined target lots stay visible.
      { translateY: dragY.value - 0.6 * TOKEN * lift.value },
      { scale: 1 + 0.18 * lift.value },
      // The held lot sits under the finger, wherever it is in the footprint.
      { translateX: -(grabX.value + 0.5) * TILE * K },
      { translateY: -(grabY.value + 0.5) * TILE * K },
    ]);
    const hoverTransform = useDerivedValue(() => {
      const [cx, cy] = toTop(geoSV.value, hoverX.value * TILE, hoverY.value * TILE);
      return [{ translateX: cx }, { translateY: cy }];
    });
    const hoverColor = useDerivedValue(() =>
      hoverState.value === 2 ? colors.sky.DEFAULT : hoverState.value === 1 ? colors.primary.DEFAULT : colors.danger.DEFAULT,
    );
    const hoverOpacity = useDerivedValue(() => (hoverState.value === 0 ? 0 : 1));
    // One square outline per target lot of the dragged object.
    const hoverCells = useMemo(() => {
      if (!dragItem) return null;
      const L = TILE * K;
      const path = Skia.PathBuilder.Make();
      for (const [dx, dy] of cellsOf(dragItem)) path.addRRect(rrect(rect(dx * L + 0.15, dy * L + 0.15, L - 0.3, L - 0.3), 1.1, 1.1));
      return path.detach();
    }, [dragItem]);
    const tokens = useMemo(() => objects.filter((p) => p.piece === 0), [objects]);

    return (
      <View className="flex-1">
        <GestureDetector gesture={gesture}>
          <View
            testID="city-map"
            className="flex-1"
            onLayout={(e: LayoutChangeEvent) =>
              setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })
            }
          >
            {size.w > 0 && (
              <Canvas style={{ width: size.w, height: size.h }}>
                <Group transform={camera}>
                  <Group transform={fitAnim ? fitMoving : fitStatic}>
                    <Group transform={fitTop}>
                      <Group opacity={isoLayer}>
                        {forest.floor.map((f) => (
                          <Path key={f.color} path={f.path} color={f.color} />
                        ))}
                        <Path path={forest.clearing} color={CLEARING} />
                        <Atlas image={forest.sheet} sprites={forest.sprites} transforms={forest.transforms} />
                      </Group>
                      <Group transform={groundMorph}>
                        {growthLayers?.behind &&
                          growthLayers.rows.map((r) => (
                            <RisingRow key={r.index} ground={r.ground} index={r.index} onDone={r.index === growthLayers.last ? endGrowth : undefined} />
                          ))}
                        <Path path={(growthLayers?.old ?? ground).a} color={GRASS_A} />
                        <Path path={(growthLayers?.old ?? ground).b} color={GRASS_B} />
                        {growthLayers &&
                          !growthLayers.behind &&
                          growthLayers.rows.map((r) => (
                            <RisingRow key={r.index} ground={r.ground} index={r.index} onDone={r.index === growthLayers.last ? endGrowth : undefined} />
                          ))}
                        {ghostPaths.map((g) => {
                          const on = g.side === picked;
                          return (
                            <Group key={g.side}>
                              <Path path={g.fill} color={on ? colors.primary.DEFAULT : colors.mint.deep} opacity={on ? ghostPulse : 0.6} />
                              <Path path={g.edge} style="stroke" strokeWidth={on ? 0.45 : 0.3} strokeJoin="round" color={on ? colors.primary.dark : colors.primary.DEFAULT}>
                                {!on && <DashPathEffect intervals={[1.2, 0.9]} />}
                              </Path>
                            </Group>
                          );
                        })}
                        {paths.map((p) => (
                          <Building key={`${p.x}-${p.y}-${p.itemId}`} shapes={p.shapes} x={p.x} y={p.y} rect={UNIT_RECT} dragFrom={dragFrom} />
                        ))}
                        {selPath && selOutline && (
                          <>
                            <Path path={selPath} color="#FFFFFF" opacity={pulse} />
                            <Path path={selOutline} style="stroke" strokeWidth={0.35} strokeCap="round" color="#FF8A3C" />
                          </>
                        )}
                      </Group>

                      <Group opacity={isoLayer}>
                        {objects.map((p) => (
                          <Building
                            key={`${p.x}-${p.y}-${p.itemId}-${p.piece}`}
                            shapes={p.shapes}
                            x={p.x}
                            y={p.y}
                            rect={p.rect}
                            dragFrom={dragFrom}
                          />
                        ))}
                      </Group>

                      <Group opacity={tokenLayer}>
                        {tokens.map((p) => (
                          <Token key={`t${p.x}-${p.y}-${p.itemId}`} itemId={p.itemId} x={p.x} y={p.y} geo={geo} dragFrom={dragFrom} />
                        ))}
                      </Group>

                      {/* Above the buildings, so one in front (or the neighbour it hits) can't hide it. */}
                      {placingPaths.length > 0 && (
                        <Group transform={groundMorph}>
                          {placingPaths.map((g) => (
                            <Path key={g.color} path={g.fill} color={g.color} opacity={pulse} />
                          ))}
                          {placingTiles && (
                            <Group layer={SEE_THROUGH}>
                              {placingTiles.map((t) => (
                                <Group key={`${t.x}-${t.y}`} transform={lotOffset(t.x, t.y)}>
                                  {t.shapes.map((s, i) => (
                                    <Path key={i} path={s.d} color={s.color} />
                                  ))}
                                </Group>
                              ))}
                            </Group>
                          )}
                          {placingPaths.map((g) => (
                            <Group key={g.color}>
                              {/* The white edge keeps the green readable on grass. */}
                              <Path path={g.edge} style="stroke" strokeWidth={1} strokeCap="round" color="#FFFFFF" />
                              <Path path={g.edge} style="stroke" strokeWidth={0.45} strokeCap="round" color={g.color} />
                            </Group>
                          ))}
                        </Group>
                      )}

                      {placing && ghostBody && (
                        <>
                          <Group transform={groundMorph}>
                            <GhostBlock
                              itemId={placing.itemId}
                              x={ghostBody.x}
                              y={ghostBody.y}
                              fits={placing.missing.length === 0}
                              pulse={pulse}
                              carry={carry}
                            />
                          </Group>
                          <Preview
                            key={placing.itemId}
                            itemId={placing.itemId}
                            x={ghostBody.x}
                            y={ghostBody.y}
                            geo={geo}
                            isoLayer={isoLayer}
                            tokenLayer={tokenLayer}
                            carry={carry}
                          />
                        </>
                      )}

                      {dragItem && (
                        <>
                          {hoverCells && (
                            <Group transform={hoverTransform} opacity={hoverOpacity}>
                              <Path path={hoverCells} style="stroke" strokeWidth={0.45} color={hoverColor} />
                            </Group>
                          )}
                          <Group transform={liftTransform}>
                            <TokenFace itemId={dragItem} />
                          </Group>
                        </>
                      )}
                    </Group>
                  </Group>
                </Group>
                {/* On the screen, not the map: the same size at any zoom, around the finger. */}
                {ghostBody && (
                  <Group transform={ringTransform} opacity={ringOpacity}>
                    <Path path={RING} style="stroke" strokeWidth={9} color={colors.card} />
                    <Path path={RING} style="stroke" strokeWidth={5} color={colors.primary.soft} />
                    <Path path={RING} style="stroke" strokeWidth={5} strokeCap="round" color={colors.primary.DEFAULT} start={0} end={ring} />
                  </Group>
                )}
              </Canvas>
            )}
          </View>
        </GestureDetector>
        {/* Outside the detector: a press on a button must not tap the map as well. */}
        {placing && ghostEdges && size.w > 0 && onPlaceRemove && onPlaceConfirm && (
          <PlaceButtons
            spot={placeSpot}
            visible={buttonsShown}
            canBuild={placing.build.length > 0}
            confirmLabel={placing.confirmLabel}
            onRemove={onPlaceRemove}
            onConfirm={onPlaceConfirm}
          />
        )}
      </View>
    );
  }),
);
