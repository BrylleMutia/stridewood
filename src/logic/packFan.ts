import type { GoalEarnings } from '../state/gameLogic';

/** The fan of packs on the onboarding goal step: how many, and where each one sits. */

/** The highest goal (30,000 steps) earns this many of the cheapest pack a day. */
export const FAN_MAX = 10;

/** Pack centres sit on a circle this big (dp), pivoting far below like a hand of cards. */
const RADIUS = 140;
const MAX_STEP = (13 * Math.PI) / 180;
const MAX_SPREAD = (52 * Math.PI) / 180;

export interface FanSlot {
  /** Pack centre, from the centre of a lone pack (dp). */
  x: number;
  y: number;
  rotate: number;
}

/**
 * Where pack `index` sits in a fan of `count`. `count` can be fractional, so one
 * animated number carries the whole fan from one size to the next; an index past
 * the end keeps its place on the arc, which is where packs come from and go to.
 */
export function fanSlot(index: number, count: number): FanSlot {
  'worklet';
  const gaps = Math.max(0, count - 1);
  const step = gaps * MAX_STEP > MAX_SPREAD ? MAX_SPREAD / gaps : MAX_STEP;
  const rotate = (index - gaps / 2) * step;
  return { x: RADIUS * Math.sin(rotate), y: RADIUS * (1 - Math.cos(rotate)), rotate };
}

/** Packs to draw. Under one a day there is still one to look at, faded: not earned in a day. */
export function fanCount({ packs }: Pick<GoalEarnings, 'packs'>): { count: number; faded: boolean } {
  return { count: Math.min(FAN_MAX, Math.max(1, packs)), faded: packs < 1 };
}
