import { Canvas, Group, Path } from '@shopify/react-native-skia';
import React, { memo, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Easing, useDerivedValue, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

import { GROVE_H, GROVE_MIN_W, groveGround, placeGrove, type PlacedTree } from '../../logic/stepsGrove';
import { REDUCE_MOTION } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { shade } from '../items/iso';

/** Back to front. `waiting` is solid, so a front tree still hides the one behind it. */
const ROWS = [
  { row: 'back', waiting: colors.primary.soft, grown: colors.pine.mid },
  { row: 'front', waiting: colors.mint.DEFAULT, grown: colors.pine.near },
] as const;
const TREE_MS = 420;
/** A long walk synced at once still fills the grove in about a second. */
const MAX_MS = 1100;

/**
 * The pines on Home's steps card: all of them always stand there, pale, and the
 * first `grown` are green. Takes the room its row has left, up to the card's
 * edge, and stays empty when that is too little.
 */
export const StepsGrove = memo(function StepsGrove({ grown, className = '' }: { grown: number; className?: string }) {
  const [width, setWidth] = useState(0);
  return (
    <View
      className={`rounded-r-tile overflow-hidden ${className}`}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {width >= GROVE_MIN_W && <Grove width={width} grown={grown} />}
    </View>
  );
});

function Grove({ width, grown }: { width: number; grown: number }) {
  const trees = useMemo(() => placeGrove(width), [width]);
  const ground = useMemo(() => groveGround(width), [width]);

  // Counts trees, so the ones earned together turn green one after another.
  const count = useSharedValue(grown);
  useEffect(() => {
    const ms = Math.min(MAX_MS, Math.abs(grown - count.get()) * TREE_MS);
    count.set(REDUCE_MOTION ? grown : withTiming(grown, { duration: ms, easing: Easing.linear }));
  }, [grown, count]);

  return (
    <Canvas style={styles.canvas}>
      <Path path={ground} color={colors.mint.soft} />
      {ROWS.map(({ row, waiting, grown: green }) => (
        <Group key={row}>
          <Path path={trees.filter((t) => t.row === row).map((t) => t.path).join('')} color={waiting} />
          {trees.map((t, i) => t.row === row && <GrownTree key={i} tree={t} index={i} count={count} color={green} />)}
        </Group>
      ))}
    </Canvas>
  );
}

/** One green tree, over its pale self: it fades in while growing the last tenth from its foot. */
function GrownTree({
  tree,
  index,
  count,
  color,
}: {
  tree: PlacedTree;
  index: number;
  count: SharedValue<number>;
  color: string;
}) {
  const opacity = useDerivedValue(() => Math.min(1, Math.max(0, count.value - index)));
  const transform = useDerivedValue(() => [{ scale: 0.9 + 0.1 * opacity.value }]);
  return (
    <Group origin={{ x: tree.x, y: tree.y }} transform={transform} opacity={opacity}>
      <Path path={tree.path} color={color} />
      <Path path={tree.shade} color={shade(color, -0.08)} />
    </Group>
  );
}

const styles = StyleSheet.create({
  canvas: { position: 'absolute', left: 0, right: 0, bottom: 0, height: GROVE_H },
});
