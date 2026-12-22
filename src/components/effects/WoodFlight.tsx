import { Canvas, Path, usePathValue } from '@shopify/react-native-skia';
import React, { memo } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import { FLIGHT_MS, flightPoint, type Point } from '../../logic/foilPayout';
import { colors } from '../../theme/tokens';

export interface Flight {
  /** When each log lands, ms on the clock. */
  landAt: number[];
  from: Point;
  to: Point;
}

/** Half a log's length, without its round caps. */
const HALF = 5;
const THICK = 9;

/**
 * Small Wood logs arcing from a foil card's chip into the header's pill. A pure
 * function of the clock: all logs share one path per colour, and nothing is
 * drawn without a flight. Mount it before it's needed: a canvas made on the beat
 * draws late on this screen (AGENTS.md §8).
 */
export const WoodFlight = memo(function WoodFlight({
  flight,
  clock,
  style,
}: {
  flight: SharedValue<Flight | null>;
  /** ms since the payout started. */
  clock: SharedValue<number>;
  /** Position and size; `from` and `to` are in this box's coordinates. */
  style: StyleProp<ViewStyle>;
}) {
  const logs = usePathValue((b) => {
    'worklet';
    const f = flight.value;
    if (!f) return;
    for (let i = 0; i < f.landAt.length; i++) {
      const t = (clock.value - f.landAt[i]) / FLIGHT_MS + 1;
      if (t <= 0 || t >= 1) continue;
      const p = flightPoint(i, t, f.from, f.to);
      const dx = Math.cos(p.angle) * HALF;
      const dy = Math.sin(p.angle) * HALF;
      b.moveTo(p.x - dx, p.y - dy);
      b.lineTo(p.x + dx, p.y + dy);
    }
  });
  // The cut end, so it reads as a log rather than a pill.
  const ends = usePathValue((b) => {
    'worklet';
    const f = flight.value;
    if (!f) return;
    for (let i = 0; i < f.landAt.length; i++) {
      const t = (clock.value - f.landAt[i]) / FLIGHT_MS + 1;
      if (t <= 0 || t >= 1) continue;
      const p = flightPoint(i, t, f.from, f.to);
      b.addCircle(p.x + Math.cos(p.angle) * HALF, p.y + Math.sin(p.angle) * HALF, THICK / 2 - 1.5);
    }
  });
  return (
    <Canvas style={style} pointerEvents="none">
      <Path path={logs} style="stroke" strokeCap="round" strokeWidth={THICK + 2} color={colors.wood.dark} />
      <Path path={logs} style="stroke" strokeCap="round" strokeWidth={THICK} color={colors.wood.DEFAULT} />
      <Path path={ends} color={colors.wood.light} />
    </Canvas>
  );
});
