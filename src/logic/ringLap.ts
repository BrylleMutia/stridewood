// A progress ring that keeps going past 100%: the second lap runs over the first.

export interface RingLap {
  /** Share of the ring that is drawn (0..1). */
  fill: number;
  /** Where the leading end stands, in degrees clockwise from 12 o'clock. */
  head: number;
  /** How far the gradient has turned with the leading end, in degrees: 0 until the ring is full. */
  turn: number;
  /** Strength (0..1) of the shadow the leading end casts on the ring's start: only when it's about to pass over it. */
  shadow: number;
}

/** `progress` 1 = one lap. Stops after the second lap, where a third would look the same. */
export function ringLap(progress: number): RingLap {
  'worklet';
  const p = Math.min(2, Math.max(0, progress));
  return {
    fill: Math.min(1, p),
    head: p * 360,
    turn: Math.max(0, p - 1) * 360,
    shadow: Math.min(1, Math.max(0, (p - 0.93) / 0.07)),
  };
}
