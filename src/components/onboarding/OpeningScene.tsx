import { Canvas, Circle, Group, Path, RoundedRect, Skia, usePathValue, type CanvasRef } from '@shopify/react-native-skia';
import React, { memo, useMemo, useRef, type RefObject } from 'react';
import { StyleSheet } from 'react-native';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';

import {
  GROUND,
  LAYERS,
  SCENE_W,
  arrive,
  birdAt,
  layerDrop,
  layerPath,
  layerSway,
  lightAt,
  makeLights,
} from '../../logic/openingScene';
import { colors } from '../../theme/tokens';
import { CanvasRecorded, useCanvasReady } from '../effects/useCanvasReady';

const LAYER_COLOR = [colors.pine.far, colors.pine.mid, colors.pine.near, colors.pine.front];
const BIRDS = [0, 1, 2];
const LIGHTS = 16;
const MOON_R = 52;
const HALO_R = 74;
const MOON_Y = 246;

/** The size of a scene unit in dp. Capped, so a tablet shows a wider forest, not giant trees. */
export const sceneScale = (width: number) => Math.min(width / SCENE_W, 2.4);

interface Props {
  width: number;
  height: number;
  /** Extra ground in dp, so the hint clears the navigation bar. */
  lift: number;
  /** Seconds since the scene started; 0 is the bare sky of the launch splash. */
  time: SharedValue<number>;
  /** Set to 1 once the canvas is on screen: start `time` then, or Android skips the beginning. */
  drawn: SharedValue<number>;
}

/** The forest of the first-open screen, on a see-through sky. Shapes and motion: logic/openingScene. */
export const OpeningScene = memo(function OpeningScene({ width, height, lift, time, drawn }: Props) {
  const canvas = useRef<CanvasRef>(null);
  const scale = sceneScale(width);
  const w = width / scale;
  const liftUnits = lift / scale;
  // The scene's ground sits on the bottom of the screen.
  const place = [{ translateY: height - lift - GROUND * scale }, { scale }];

  return (
    <Canvas ref={canvas} style={StyleSheet.absoluteFill} pointerEvents="none">
      <ReportDrawn canvas={canvas} drawn={drawn} />
      <Group transform={place}>
        <Moon x={w * 0.66} time={time} />
        <Birds w={w} time={time} />
        {LAYERS.map((_, i) => (
          <React.Fragment key={i}>
            <Trees layer={i} w={w} lift={liftUnits} time={time} />
            {i < LAYERS.length - 1 && <Mist layer={i} w={w} time={time} />}
          </React.Fragment>
        ))}
        <Lights w={w} time={time} />
      </Group>
    </Canvas>
  );
});

function ReportDrawn({ canvas, drawn }: { canvas: RefObject<CanvasRef | null>; drawn: SharedValue<number> }) {
  const recorded = useCanvasReady(canvas, drawn);
  return <CanvasRecorded recorded={recorded} />;
}

interface PartProps {
  /** Width of the screen in scene units. */
  w: number;
  time: SharedValue<number>;
}

function Moon({ x, time }: { x: number; time: SharedValue<number> }) {
  const rise = useDerivedValue(() => arrive(time.value, 0.3, 1.4));
  const y = useDerivedValue(() => MOON_Y + 54 * (1 - rise.value));
  const halo = useDerivedValue(() => HALO_R + 3 * Math.sin(time.value * 0.8));
  return (
    <Group opacity={rise}>
      <Circle cx={x} cy={y} r={halo} color={colors.card} opacity={0.28} />
      <Circle cx={x} cy={y} r={MOON_R} color={colors.card} opacity={0.6} />
    </Group>
  );
}

function Birds({ w, time }: PartProps) {
  const path = usePathValue((b) => {
    'worklet';
    for (const i of BIRDS) {
      const { x, y, wing } = birdAt(i, time.value, w);
      b.moveTo(x - 5, y - wing);
      b.quadTo(x - 2, y - 2, x, y);
      b.quadTo(x + 2, y - 2, x + 5, y - wing);
    }
  });
  const opacity = useDerivedValue(() => arrive(time.value, 0.6, 0.8));
  return (
    <Path
      path={path}
      style="stroke"
      strokeWidth={1.4}
      strokeCap="round"
      strokeJoin="round"
      color={colors.pine.near}
      opacity={opacity}
    />
  );
}

function Trees({ layer, w, lift, time }: PartProps & { layer: number; lift: number }) {
  const path = useMemo(() => Skia.Path.MakeFromSVGString(layerPath(layer, w)), [layer, w]);
  const { sway } = LAYERS[layer];
  const transform = useDerivedValue(() => [
    { translateX: layerSway(layer, sway, time.value) },
    { translateY: layerDrop(layer, time.value, lift) },
  ]);
  return path && <Path path={path} color={LAYER_COLOR[layer]} transform={transform} />;
}

/** Two soft bands lying in front of a layer, sliding past each other's ends. */
function Mist({ layer, w, time }: PartProps & { layer: number }) {
  const y = LAYERS[layer].y;
  const transform = useDerivedValue(() => [{ translateX: Math.sin(time.value * 0.22 + layer * 2) * 26 }]);
  const opacity = useDerivedValue(() => arrive(time.value, 1, 0.8) * 0.34);
  return (
    <Group transform={transform} opacity={opacity}>
      <RoundedRect x={-60} y={y + 2} width={w * 0.8} height={13} r={6.5} color={colors.canvas} />
      <RoundedRect x={w / 3} y={y + 12} width={w} height={11} r={5.5} color={colors.canvas} />
    </Group>
  );
}

function Lights({ w, time }: PartProps) {
  const lights = useMemo(() => makeLights(LIGHTS, w), [w]);
  const path = usePathValue((b) => {
    'worklet';
    for (const light of lights) {
      const { x, y, r } = lightAt(light, time.value);
      if (r > 0.05) b.addCircle(x, y, r);
    }
  });
  return <Path path={path} color={colors.butter.deep} />;
}
