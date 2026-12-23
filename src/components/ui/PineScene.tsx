import {
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Path,
  Rect,
  RoundedRect,
  Skia,
  vec,
  type SkPath,
} from '@shopify/react-native-skia';
import React, { memo, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useDerivedValue, useSharedValue, type SharedValue } from 'react-native-reanimated';

import { LAYERS, layerPath } from '../../logic/openingScene';
import { colors } from '../../theme/tokens';

/** The opening scene's rows used here, back to front, in the pale shades scenery inside the app uses. */
const ROWS = [
  { layer: 1, color: colors.pine.far },
  { layer: 2, color: colors.pine.mid },
] as const;
/** The scene unit at the top edge: leaves sky for the moon above the treetops. */
const SKY_TOP = 192;
/** How far below its place each row starts when the forest rises: the front one comes from deeper. */
const DROP = [70, 110] as const;
/** Where the fade into the card starts, as a share of the scene's height. */
const FADE_FROM = 0.68;

/**
 * The rows of trees for a scene `width` dp wide. Call it outside the `Canvas`: a canvas draws
 * its children in a React root of its own, where an error never reaches an error boundary.
 */
export function pineRows(width: number): (SkPath | null)[] {
  return ROWS.map(({ layer }) => Skia.Path.MakeFromSVGString(layerPath(layer, width)));
}

interface BackdropProps {
  width: number;
  height: number;
  /** From `pineRows(width)`. */
  rows: (SkPath | null)[];
  /** Middle of the moon, in dp from the top; its radius. */
  moonY: number;
  moonR: number;
  /** Moves the rows down (dp). */
  dy?: number;
  /** 0..1: the rows rise into place. Left out, they simply stand there. */
  rise?: SharedValue<number>;
  /** The colour (`#RRGGBB`) the trees fade into, solid at the scene's bottom edge. */
  fadeTo?: string;
  /** Radius of a disc in front of the trees, so what sits on the moon has nothing behind it. */
  clearR?: number;
}

/** Skia elements: a pale moon behind two rows of pines, with a band of mist between them. Still, apart from `rise`. */
export const PineBackdrop = memo(function PineBackdrop({
  width,
  height,
  rows,
  moonY,
  moonR,
  dy = 0,
  rise,
  fadeTo,
  clearR,
}: BackdropProps) {
  const [back, front] = rows;
  const still = useSharedValue(1);
  const up = rise ?? still;
  const backUp = useDerivedValue(() => [{ translateY: (1 - up.value) * DROP[0] }]);
  const frontUp = useDerivedValue(() => [{ translateY: (1 - up.value) * DROP[1] }]);
  return (
    <>
      <Rect x={0} y={0} width={width} height={height} color={colors.mint.soft} />
      <Circle cx={width / 2} cy={moonY} r={moonR * 1.35} color={colors.card} opacity={0.5} />
      <Circle cx={width / 2} cy={moonY} r={moonR} color={colors.card} />
      <Group transform={[{ translateY: dy - SKY_TOP }]}>
        {back && <Path path={back} color={ROWS[0].color} transform={backUp} />}
        <RoundedRect x={width * 0.08} y={LAYERS[1].y - 2} width={width * 0.62} height={9} r={4.5} color={colors.canvas} opacity={0.45} />
        {front && <Path path={front} color={ROWS[1].color} transform={frontUp} />}
      </Group>
      {fadeTo && (
        <Rect x={0} y={height * FADE_FROM} width={width} height={height * (1 - FADE_FROM)}>
          <LinearGradient start={vec(0, height * FADE_FROM)} end={vec(0, height)} colors={[`${fadeTo}00`, fadeTo]} />
        </Rect>
      )}
      {clearR !== undefined && <Circle cx={width / 2} cy={moonY} r={clearR} color={colors.card} />}
    </>
  );
});

const MOON_Y = 52;
const MOON_R = 34;

/** A quiet forest for screens with nothing to show yet. `children` (an icon) sits on the moon. */
export function PineScene({ children, height = 156 }: { children?: React.ReactNode; height?: number }) {
  const [width, setWidth] = useState(0);
  return (
    <View
      className="self-stretch rounded-tile overflow-hidden bg-mint-soft"
      style={{ height }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {width > 0 && <Forest width={width} height={height} />}
      <View className="absolute left-0 right-0 items-center justify-center" style={{ top: MOON_Y - MOON_R, height: MOON_R * 2 }}>
        {children}
      </View>
    </View>
  );
}

function Forest({ width, height }: { width: number; height: number }) {
  const rows = useMemo(() => pineRows(width), [width]);
  return (
    <Canvas style={StyleSheet.absoluteFill}>
      <PineBackdrop width={width} height={height} rows={rows} moonY={MOON_Y} moonR={MOON_R} />
    </Canvas>
  );
}
