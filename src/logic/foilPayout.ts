import type { Rarity } from '../data/rarity';
import { hash01 } from './revealFx';

/**
 * How a foil's Wood pays out into the header's pill, like a slot machine win:
 * logs fly from the card's "+20" chip and each landing adds its share. Pure
 * numbers only; `PackWood` plays them.
 */

interface PayoutFx {
  logs: number;
  /** From the first log leaving to the last one landing. */
  lengthMs: number;
  /** How long the pill stays enlarged after the last log. */
  holdMs: number;
  /** Chips burst out of the pill at the end. */
  burst: boolean;
}

/**
 * A small foil is a quick win, a legendary one a jackpot. About one pack in four has two
 * foils: keep the small ones short. The logs, lengths, `FLIGHT_MS` and `SPEED_UP` are also
 * baked into payout-<rarity>.wav: change them in scripts/audio/make-chimes.py too.
 */
export const PAYOUT_FX: Record<Rarity, PayoutFx> = {
  common: { logs: 3, lengthMs: 500, holdMs: 250, burst: false },
  uncommon: { logs: 4, lengthMs: 600, holdMs: 250, burst: false },
  rare: { logs: 6, lengthMs: 800, holdMs: 400, burst: false },
  epic: { logs: 9, lengthMs: 1200, holdMs: 700, burst: false },
  legendary: { logs: 14, lengthMs: 1800, holdMs: 1000, burst: true },
};

/** ms between the foil's beat and its payout: the chip has popped (SPRING.pop) and can be read first. */
export const PAYOUT_DELAY_MS = 450;
/** One log's flight, so the first lands this long after the payout starts. */
export const FLIGHT_MS = 320;
/** The first gap between two landings is this many times the last: the ticks speed up. */
const SPEED_UP = 2.2;

export interface PayoutPlan extends PayoutFx {
  /** When each log lands, ms from the payout's start. */
  landAt: number[];
  /** Wood paid once log i has landed; the last is exactly the server's amount. */
  paid: number[];
}

/** The payout for a foil that paid `wood`. Never more logs than Wood, so each one adds something. */
export function payoutPlan(rarity: Rarity, wood: number): PayoutPlan {
  const fx = PAYOUT_FX[rarity];
  const logs = Math.min(fx.logs, Math.max(0, Math.floor(wood)));
  const gaps = Array.from({ length: Math.max(0, logs - 1) }, (_, i) =>
    logs > 2 ? SPEED_UP + ((1 - SPEED_UP) * i) / (logs - 2) : 1,
  );
  const unit = (fx.lengthMs - FLIGHT_MS) / (gaps.reduce((a, b) => a + b, 0) || 1);
  const landAt: number[] = [];
  let at = FLIGHT_MS;
  for (let i = 0; i < logs; i++) {
    landAt.push(Math.round(at));
    at += (gaps[i] ?? 0) * unit;
  }
  const paid = landAt.map((_, i) => (i === logs - 1 ? wood : Math.floor((wood * (i + 1)) / logs)));
  return { ...fx, logs, landAt, paid };
}

/** How many logs have landed `ms` into the payout. */
export function landedBy(landAt: readonly number[], ms: number): number {
  'worklet';
  let n = 0;
  while (n < landAt.length && landAt[n] <= ms) n++;
  return n;
}

export interface Point {
  x: number;
  y: number;
}

/**
 * Log `i` at `t` (0..1) of its flight: a curve that swings out to the left of
 * the straight line, each log a little differently, and speeds up into the pill.
 */
export function flightPoint(i: number, t: number, from: Point, to: Point): Point & { angle: number } {
  'worklet';
  const p = t * t * (1.6 - 0.6 * t);
  const cx = (from.x + to.x) / 2 - 40 - hash01(i, 3) * 80;
  const cy = (from.y + to.y) / 2 + (hash01(i, 5) - 0.5) * 60;
  const q = 1 - p;
  return {
    x: q * q * from.x + 2 * q * p * cx + p * p * to.x,
    y: q * q * from.y + 2 * q * p * cy + p * p * to.y,
    angle: hash01(i, 7) * Math.PI + (hash01(i, 9) - 0.5) * 7 * t,
  };
}
