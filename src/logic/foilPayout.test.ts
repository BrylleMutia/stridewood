import { FOIL_WOOD, RARITY_ORDER } from '../data/rarity';
import {
  FLIGHT_MS,
  PAYOUT_FX,
  flightPoint,
  landedBy,
  payoutPlan,
} from './foilPayout';
import { hiddenFoilWood } from './foilReveal';

// The app's tsconfig has no Node types (it's React Native code), so type the
// little of `fs` this test needs here. Jest runs it in Node from the project root.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('fs') as {
  readFileSync(path: string): { readUInt32LE(at: number): number; readInt16LE(at: number): number };
};

const plans = RARITY_ORDER.map((r) => ({ r, wood: FOIL_WOOD[r], plan: payoutPlan(r, FOIL_WOOD[r]) }));

describe('payoutPlan', () => {
  it('pays exactly the server’s amount, a little with every log', () => {
    for (const { wood, plan } of plans) {
      expect(plan.paid.at(-1)).toBe(wood);
      plan.paid.forEach((p, i) => expect(p).toBeGreaterThan(plan.paid[i - 1] ?? 0));
    }
  });

  it('keeps the total for amounts that don’t divide evenly', () => {
    for (const wood of [1, 2, 7, 13, 251]) {
      const { paid, logs } = payoutPlan('legendary', wood);
      expect(paid.at(-1)).toBe(wood);
      expect(logs).toBe(Math.min(wood, PAYOUT_FX.legendary.logs));
      expect(paid.every((p, i) => p > (paid[i - 1] ?? 0))).toBe(true);
    }
  });

  it('has nothing to play for no Wood', () => {
    expect(payoutPlan('rare', 0)).toMatchObject({ logs: 0, landAt: [], paid: [] });
  });

  it('lands the first log after its flight and the last on time, speeding up', () => {
    for (const { r, plan } of plans) {
      expect(plan.landAt).toHaveLength(PAYOUT_FX[r].logs);
      expect(plan.landAt[0]).toBe(FLIGHT_MS);
      expect(plan.landAt.at(-1)).toBe(PAYOUT_FX[r].lengthMs);
      const gaps = plan.landAt.slice(1).map((t, i) => t - plan.landAt[i]);
      // Closer than ~50 ms and the ticks blur into a buzz.
      for (const g of gaps) expect(g).toBeGreaterThanOrEqual(50);
      expect(gaps.at(-1)).toBeLessThan(gaps[0]);
    }
  });

  it('gets bigger with the rarity', () => {
    for (let i = 1; i < plans.length; i++) {
      expect(plans[i].plan.logs).toBeGreaterThan(plans[i - 1].plan.logs);
      expect(plans[i].plan.lengthMs).toBeGreaterThan(plans[i - 1].plan.lengthMs);
    }
  });
});

describe('an interrupted payout', () => {
  // The header shows balance - hidden(cards before this one) + what has landed.
  const cards = [10, 0, 40, 250].map((foilWood) => ({ foilWood }));

  it('never runs past the final number, and snaps to it', () => {
    const balance = 1000;
    const { paid } = payoutPlan('rare', 40);
    const paying = balance - hiddenFoilWood(cards, null, 2);
    const final = balance - hiddenFoilWood(cards, null, 3);
    for (const p of paid) expect(paying + p).toBeLessThanOrEqual(final);
    expect(paying + (paid.at(-1) ?? 0)).toBe(final);
    expect(final).toBe(750);
  });
});

describe('landedBy', () => {
  it('counts the logs that are in', () => {
    const { landAt, logs } = payoutPlan('common', 10);
    expect(landedBy(landAt, 0)).toBe(0);
    expect(landedBy(landAt, landAt[0])).toBe(1);
    expect(landedBy(landAt, 10_000)).toBe(logs);
  });
});

describe('payout-<rarity>.wav', () => {
  // The ticks are baked in by make-chimes.py: this is what keeps them on the logs.
  const load = (rarity: string) => {
    const file = fs.readFileSync(`assets/sounds/payout-${rarity}.wav`);
    const rate = file.readUInt32LE(24);
    /** Loudest sample between two times, 0..1. */
    return (fromMs: number, toMs: number) => {
      let top = 0;
      for (let i = Math.round((fromMs * rate) / 1000); i < (toMs * rate) / 1000; i++) {
        top = Math.max(top, Math.abs(file.readInt16LE(44 + i * 2)) / 32767);
      }
      return top;
    };
  };

  it('ticks as each log lands', () => {
    for (const { r, plan } of plans) {
      const peak = load(r);
      expect(peak(0, FLIGHT_MS - 2)).toBe(0);
      for (const at of plan.landAt) {
        expect(peak(at - 1, at + 8)).toBeGreaterThan(0.12);
        expect(peak(at - 1, at + 8)).toBeGreaterThan(2 * peak(at - 10, at - 2));
      }
    }
  });
});

describe('flightPoint', () => {
  it('starts at the chip and ends in the pill', () => {
    const from = { x: 300, y: 200 };
    const to = { x: 320, y: 60 };
    for (let i = 0; i < 14; i++) {
      expect(flightPoint(i, 0, from, to)).toMatchObject(from);
      const end = flightPoint(i, 1, from, to);
      expect(end.x).toBeCloseTo(to.x);
      expect(end.y).toBeCloseTo(to.y);
    }
  });
});
