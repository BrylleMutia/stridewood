import { ringLap } from './ringLap';

describe('ringLap', () => {
  it('fills the first lap without turning the gradient or casting a shadow', () => {
    expect(ringLap(0)).toEqual({ fill: 0, head: 0, turn: 0, shadow: 0 });
    expect(ringLap(0.5)).toEqual({ fill: 0.5, head: 180, turn: 0, shadow: 0 });
  });

  it('has no jump at the goal', () => {
    const before = ringLap(0.9999);
    const after = ringLap(1.0001);
    expect(after.fill).toBeCloseTo(before.fill, 3);
    expect(after.head - before.head).toBeLessThan(0.1);
    expect(after.turn).toBeLessThan(0.1);
    expect(before.shadow).toBeCloseTo(1, 2);
    expect(after.shadow).toBe(1);
  });

  it('runs a second lap over a full ring', () => {
    const lap = ringLap(1.25);
    expect(lap.fill).toBe(1);
    expect(lap.head).toBeCloseTo(450);
    expect(lap.turn).toBeCloseTo(90);
  });

  it('stays in range for odd values', () => {
    expect(ringLap(-1)).toEqual(ringLap(0));
    expect(ringLap(7)).toEqual(ringLap(2));
  });
});
