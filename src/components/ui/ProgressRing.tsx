import {
  BlurMask,
  Canvas,
  Circle,
  Group,
  Path,
  Skia,
  SweepGradient,
  vec,
  type CanvasRef,
  type SkPath,
} from '@shopify/react-native-skia';
import React, { useEffect, useMemo, useRef, type RefObject } from 'react';
import { View } from 'react-native';
import {
  Easing,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withTiming,
  type EasingFunction,
  type SharedValue,
} from 'react-native-reanimated';

import { ringLap } from '../../logic/ringLap';
import { colors } from '../../theme/tokens';
import { CanvasRecorded, useCanvasReady } from '../effects/useCanvasReady';

const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n));
const EASE_OUT = Easing.out(Easing.cubic);

interface Props {
  size: number;
  stroke?: number;
  /** 0..1; values above 1 are shown as a full ring, or as a second lap with `laps`. */
  progress: number;
  /** Where the ring stands on mount (default 0, so it fills from empty). */
  from?: number;
  /** Wait before easing to `progress`, on mount and on every change (default 0). */
  delay?: number;
  /** How long the ring takes to ease to `progress` (default 900 ms). */
  duration?: number;
  easing?: EasingFunction;
  color?: string;
  track?: string;
  /**
   * [start, leading end] colours: a gradient ring whose second lap runs over the
   * first once `progress` passes 1. Replaces `color`.
   */
  laps?: readonly [string, string];
  /** Set to 1 once the ring is really on screen (see useCanvasReady), for a fill that must be seen from its start. */
  drawn?: SharedValue<number>;
  children?: React.ReactNode;
}

/** Circular progress that eases to its new value whenever `progress` changes. */
export function ProgressRing({
  size,
  stroke = 10,
  progress,
  from = 0,
  delay = 0,
  duration = 900,
  easing = EASE_OUT,
  color = colors.primary.DEFAULT,
  track = colors.line,
  laps,
  drawn,
  children,
}: Props) {
  const canvas = useRef<CanvasRef>(null);
  const path = useMemo(() => {
    const r = (size - stroke) / 2;
    const p = Skia.PathBuilder.Make();
    // Start at 12 o'clock and go clockwise.
    p.addArc({ x: stroke / 2, y: stroke / 2, width: r * 2, height: r * 2 }, -90, 359.999);
    return p.build();
  }, [size, stroke]);

  const max = laps ? 2 : 1;
  const end = useSharedValue(clamp(from, max));
  useEffect(() => {
    const ease = withTiming(clamp(progress, max), { duration, easing });
    end.set(delay > 0 ? withDelay(delay, ease) : ease);
  }, [progress, max, end, delay, duration, easing]);

  return (
    <View style={{ width: size, height: size }} className="items-center justify-center">
      <Canvas ref={canvas} style={{ position: 'absolute', width: size, height: size }}>
        <Path path={path} style="stroke" strokeWidth={stroke} color={track} />
        {laps ? (
          <Laps path={path} size={size} stroke={stroke} progress={end} colors={laps} />
        ) : (
          <Path path={path} style="stroke" strokeWidth={stroke} strokeCap="round" color={color} start={0} end={end} />
        )}
        {drawn && <ReportDrawn canvas={canvas} drawn={drawn} />}
      </Canvas>
      {children}
    </View>
  );
}

/** Draws nothing. Its own component, so rings nobody waits for don't run the per-frame check. */
function ReportDrawn({ canvas, drawn }: { canvas: RefObject<CanvasRef | null>; drawn: SharedValue<number> }) {
  const recorded = useCanvasReady(canvas, drawn);
  return <CanvasRecorded recorded={recorded} />;
}

/**
 * One gradient for both laps: it stretches with the leading end until the ring
 * is full, then turns with it, so nothing jumps at 100%.
 */
function Laps({
  path,
  size,
  stroke,
  progress,
  colors: [tail, lead],
}: {
  path: SkPath;
  size: number;
  stroke: number;
  progress: SharedValue<number>;
  colors: readonly [string, string];
}) {
  const mid = size / 2;
  const center = vec(mid, mid);
  const inner = useMemo(
    () => Skia.PathBuilder.Make().addCircle(mid, mid, mid - stroke).build(),
    [mid, stroke],
  );
  const outer = useMemo(() => Skia.PathBuilder.Make().addCircle(mid, mid, mid).build(), [mid]);

  const lap = useDerivedValue(() => ringLap(progress.value));
  const fill = useDerivedValue(() => lap.value.fill);
  const sweep = useDerivedValue(() => Math.max(1, lap.value.fill * 360));
  const turn = useDerivedValue(() => [{ rotate: ((lap.value.turn - 90) * Math.PI) / 180 }]);
  const head = useDerivedValue(() => [{ rotate: (lap.value.head * Math.PI) / 180 }]);
  const shadow = useDerivedValue(() => lap.value.shadow);
  const started = useDerivedValue(() => (progress.value > 0 ? 1 : 0));
  // The gradient ends at the leading end, so the start's round cap would take that end's colour.
  const startCap = useDerivedValue(() => (progress.value > 0 && progress.value < 1 ? 1 : 0));

  return (
    <>
      <Path path={path} style="stroke" strokeWidth={stroke} strokeCap="round" start={0} end={fill}>
        <SweepGradient c={center} colors={[tail, lead]} start={0} end={sweep} origin={center} transform={turn} />
      </Path>
      <Circle cx={mid} cy={stroke / 2} r={stroke / 2} color={tail} opacity={startCap} />
      {/* The shadow falls ahead of the leading end, on the ring only. */}
      <Group clip={outer}>
        <Group clip={inner} invertClip>
          <Group origin={center} transform={head} opacity={shadow}>
            <Circle cx={mid + stroke * 0.4} cy={stroke / 2} r={stroke / 2} color="rgba(11,70,50,0.45)">
              <BlurMask blur={stroke * 0.25} style="normal" />
            </Circle>
          </Group>
        </Group>
      </Group>
      <Group origin={center} transform={head} opacity={started}>
        <Circle cx={mid} cy={stroke / 2} r={stroke / 2} color={lead} />
      </Group>
    </>
  );
}
