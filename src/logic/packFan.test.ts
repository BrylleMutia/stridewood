import { goalEarnings } from '../state/gameLogic';
import { FAN_MAX, fanCount, fanSlot } from './packFan';

const fan = (count: number) => Array.from({ length: count }, (_, i) => fanSlot(i, count));

describe('fanSlot', () => {
  it('stands a lone pack upright in the middle', () => {
    expect(fanSlot(0, 1).x).toBeCloseTo(0);
    expect(fanSlot(0, 1).y).toBeCloseTo(0);
    expect(fanSlot(0, 1).rotate).toBeCloseTo(0);
  });

  it('is symmetrical and runs left to right at every size', () => {
    for (let count = 2; count <= FAN_MAX; count++) {
      const slots = fan(count);
      slots.forEach((s, i) => {
        const mirror = slots[count - 1 - i];
        expect(s.x).toBeCloseTo(-mirror.x);
        expect(s.y).toBeCloseTo(mirror.y);
        if (i > 0) expect(s.x).toBeGreaterThan(slots[i - 1].x);
      });
    }
  });

  it('closes up instead of growing past its widest', () => {
    for (let count = 1; count <= FAN_MAX; count++) {
      const slots = fan(count);
      expect(slots[count - 1].x - slots[0].x).toBeLessThanOrEqual(124);
    }
  });

  it('glides between sizes without a jump', () => {
    for (let count = 1; count < FAN_MAX; count += 0.05) {
      expect(Math.abs(fanSlot(0, count + 0.05).x - fanSlot(0, count).x)).toBeLessThan(2);
    }
  });
});

describe('fanCount', () => {
  it('draws one pack per pack earned', () => {
    expect(fanCount({ packs: 1 })).toEqual({ count: 1, faded: false });
    expect(fanCount({ packs: 4 })).toEqual({ count: 4, faded: false });
  });

  it('fades a single pack when a day earns less than one', () => {
    expect(fanCount({ packs: 0 })).toEqual({ count: 1, faded: true });
  });

  it('has room for the highest goal at today’s prices', () => {
    expect(goalEarnings(30000).packs).toBe(FAN_MAX);
    expect(fanCount({ packs: FAN_MAX + 5 }).count).toBe(FAN_MAX);
  });
});
