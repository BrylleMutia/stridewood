/**
 * What today's steps roughly come to, for Home's tiles. The phone only counts
 * steps, so these are averages, never measurements: every value carries its
 * "≈" and is read out as "About …" (#154).
 */

/** A 76 cm stride. */
const KM_PER_STEP = 0.000762;
const KCAL_PER_STEP = 0.04;
const STEPS_PER_ACTIVE_MIN = 100;

export interface Estimate {
  prefix: '≈';
  value: string;
  unit: string;
  label: string;
  /** The whole tile for a screen reader: "About 4.8 kilometers, estimated distance". */
  spoken: string;
}

const whole = (n: number) => Math.round(n).toLocaleString('en-US');

function estimate(value: string, unit: string, unitName: string, label: string, spokenLabel: string): Estimate {
  const name = value === '1' ? unitName : `${unitName}s`;
  return { prefix: '≈', value, unit, label, spoken: `About ${value} ${name}, estimated ${spokenLabel}` };
}

export function walkEstimates(steps: number): Record<'distance' | 'energy' | 'active', Estimate> {
  return {
    distance: estimate((steps * KM_PER_STEP).toFixed(1), 'km', 'kilometer', 'Distance', 'distance'),
    energy: estimate(whole(steps * KCAL_PER_STEP), 'kcal', 'kilocalorie', 'Energy', 'energy'),
    active: estimate(whole(steps / STEPS_PER_ACTIVE_MIN), 'min', 'minute', 'Active', 'active time'),
  };
}
