import { getItemArt } from '../components/items/itemShapes';
import { sizeOf } from '../data/items';
import { activeCityOf, boundsOf, cityDisplayName, streak, type Bounds, type GameData, type Placed } from '../state/gameLogic';
import { COS30, TILE } from './cityGeometry';

/**
 * The picture a player shares from the streak card: what it says and where the town
 * goes in it. Pure; `components/share/drawDay.ts` draws it.
 */

/** Pixels of the picture. A 4:5 portrait is the tallest most feeds show in full. */
export const PICTURE = { width: 1080, height: 1350 } as const;

/** Everything the picture shows. */
export interface Day {
  town: string;
  steps: number;
  /** Days in a row that reached the goal, today included. */
  streak: number;
  placed: readonly Placed[];
  bounds: Bounds;
}

type DayState = Parameters<typeof streak>[0] & Pick<GameData, 'cities' | 'activeCityId' | 'displayName' | 'city'>;

/** Today, from the store's state: the city the player has open, and the streak now. */
export function dayOf(s: DayState): Day {
  const [y, m, d] = s.dateKey.split('-').map(Number);
  return {
    town: cityDisplayName(s.cities, activeCityOf(s), s.displayName),
    steps: s.stepsToday,
    streak: streak(s, new Date(y, m - 1, d)),
    placed: s.city,
    bounds: boundsOf(s),
  };
}

const n = (v: number) => Math.round(v).toLocaleString('en-US');

/** The texts that depend on the day. A streak of one day is no streak yet. */
export const dayTexts = (day: Pick<Day, 'steps' | 'streak'>) => ({
  steps: n(day.steps),
  streak: day.streak > 1 ? `${n(day.streak)}-day streak` : null,
});

/** The font size at which a text `width` wide at `size` fits into `room`, never below `min`. */
export const fitSize = (size: number, width: number, room: number, min = 0) =>
  width <= room ? size : Math.max(min, (size * room) / width);

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Where the town goes: under the chips, above the footer. */
export const TOWN_AREA: Box = { left: 42, top: 500, right: 1038, bottom: 1170 };
/** A few buildings are drawn this large at most, or the lots around them would look like a wall of green. */
const MAX_SCALE = 15.2;
/** Lawn kept in view around the built part, in the drawing's units. */
const PAD = { x: 8, y: 5 };

/** A drawing point p lands at (x + scale · p.x, y + scale · p.y) in the picture. */
export interface Frame {
  scale: number;
  x: number;
  y: number;
}

/** The part of the drawing a rectangle of lots takes up, with `height` above the ground. */
const boxOf = (x: number, y: number, w: number, d: number, height = 0): Box => ({
  left: (x - y - d) * TILE * COS30,
  right: (x + w - y) * TILE * COS30,
  top: ((x + y) * TILE) / 2 - height,
  bottom: ((x + w + y + d) * TILE) / 2,
});

const union = (boxes: readonly Box[]): Box => ({
  left: Math.min(...boxes.map((b) => b.left)),
  top: Math.min(...boxes.map((b) => b.top)),
  right: Math.max(...boxes.map((b) => b.right)),
  bottom: Math.max(...boxes.map((b) => b.bottom)),
});

/** Centres `view` units of the drawing on `at`, without leaving from..to while there is enough of it. */
function centre(at: number, view: number, from: number, to: number): number {
  if (view >= to - from) return (from + to) / 2;
  return Math.min(to - view / 2, Math.max(from + view / 2, at));
}

/**
 * The whole lawn when the town is spread over it; else zoomed in on the built part, so a
 * first few buildings aren't lost on an empty lawn.
 */
export function frameTown({ placed, bounds }: Pick<Day, 'placed' | 'bounds'>): Frame {
  const objects = placed.map((p) => boxOf(p.x, p.y, ...sizeOf(p.itemId), getItemArt(p.itemId).height));
  const lawn = union([boxOf(bounds.x, bounds.y, bounds.w, bounds.h), ...objects]);
  const areaW = TOWN_AREA.right - TOWN_AREA.left;
  const areaH = TOWN_AREA.bottom - TOWN_AREA.top;
  const fit = (b: Box, padX = 0, padY = 0) =>
    Math.min(areaW / (b.right - b.left + 2 * padX), areaH / (b.bottom - b.top + 2 * padY));
  const built = objects.length > 0 ? union(objects) : lawn;
  const whole = fit(lawn);
  const scale = objects.length > 0 ? Math.max(whole, Math.min(MAX_SCALE, fit(built, PAD.x, PAD.y))) : whole;
  const cx = centre((built.left + built.right) / 2, areaW / scale, lawn.left, lawn.right);
  const cy = centre((built.top + built.bottom) / 2, areaH / scale, lawn.top, lawn.bottom);
  return {
    scale,
    x: (TOWN_AREA.left + TOWN_AREA.right) / 2 - cx * scale,
    y: (TOWN_AREA.top + TOWN_AREA.bottom) / 2 - cy * scale,
  };
}
