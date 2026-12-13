import { MaterialCommunityIcons } from '@expo/vector-icons';
import React, { memo, useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { RARITY_COLOR } from '../../data/rarity';
import { PITY, epicPip, nextPackGuarantee, pityA11yLabel, type Pity } from '../../logic/pity';
import { REDUCE_MOTION, SPRING, popIn } from '../../theme/motion';
import { colors } from '../../theme/tokens';

const GOLD = RARITY_COLOR.legendary;
const PURPLE = RARITY_COLOR.epic;
/** One breath of the warm glow, in and out, like `GlowTag`'s halo. */
const BREATH_MS = 1400;

const SIZES = {
  full: { h: 8, gap: 4, star: 18, ring: 1.5 },
  compact: { h: 5, gap: 2, star: 12, ring: 1 },
} as const;

export interface PityMeterProps {
  pity: Pity;
  /** The pack summary's slim version (#123). */
  compact?: boolean;
  /** A pip that becomes reached springs in (`SPRING.settle`) instead of switching. The pack summary (#123). */
  animateFill?: boolean;
  /**
   * A sweep crossing the meter, 0 → `DRAIN_END`, left to right: pips empty as it passes.
   * The pack summary's drain after a Legendary (#123).
   */
  drain?: SharedValue<number>;
  /** The pip marked for the Epic guarantee (null: none). Follows from `pity`; the pack summary places it itself. */
  epicAt?: number | null;
  testID?: string;
}

/** Where a drain sweep has passed every pip. */
export const DRAIN_END = 1.1;
/** How much of the meter one pip takes to empty as the sweep passes it. */
const DRAIN_EDGE = 0.08;

/**
 * The Legendary meter: one pip per pack since the set's last Legendary, on a `line` track.
 * Pips 1–7 fill `primary`; the soft zone (8–11) waits in pale gold and turns gold with a warm
 * glow once reached; pip 12 is a star that lights up when the next pack is sure to hold one.
 * The next pack's pip gets a ring. The pip by which an Epic is sure waits in pale purple, and
 * turns solid purple with its own glow once it's the next pack. Under reduced motion the glow
 * holds still.
 */
export const PityMeter = memo(function PityMeter({
  pity,
  compact = false,
  animateFill = false,
  drain,
  epicAt = epicPip(pity),
  testID,
}: PityMeterProps) {
  const size = SIZES[compact ? 'compact' : 'full'];
  const since = pity.sinceLegendary;
  const due = nextPackGuarantee(pity) === 'legendary';
  const glowing = due || epicAt === since + 1 || since >= PITY.softStart;
  const breath = useSharedValue(0.5);

  useEffect(() => {
    if (REDUCE_MOTION || !glowing) return;
    breath.set(0);
    breath.set(withRepeat(withTiming(1, { duration: BREATH_MS, easing: Easing.inOut(Easing.quad) }), -1, true));
    return () => cancelAnimation(breath);
  }, [glowing, breath]);

  return (
    <View
      className="flex-row items-center"
      style={{ gap: size.gap }}
      accessible
      accessibilityLabel={pityA11yLabel(pity)}
      testID={testID}
    >
      {Array.from({ length: PITY.hard - 1 }, (_, i) => (
        <Pip
          key={i}
          n={i + 1}
          since={since}
          epic={epicAt === i + 1}
          height={size.h}
          ring={size.ring}
          breath={breath}
          animate={animateFill}
          drain={drain}
        />
      ))}
      <Animated.View
        key={due ? 'due' : 'waiting'}
        entering={animateFill && due ? popIn() : undefined}
        className="items-center justify-center"
        style={{ width: size.star + 2, height: size.star + 2 }}
      >
        {due && <Glow breath={breath} radius={size.star} color={GOLD.main} />}
        <MaterialCommunityIcons name={due ? 'star' : 'star-outline'} size={size.star} color={due ? GOLD.main : GOLD.dark} />
      </Animated.View>
    </View>
  );
});

interface PipProps {
  n: number;
  since: number;
  /** An Epic or better is sure by this pack. */
  epic: boolean;
  height: number;
  ring: number;
  breath: SharedValue<number>;
  animate: boolean;
  drain?: SharedValue<number>;
}

/** One pack's pip: the empty track colour underneath, the reached colour on top. */
function Pip({ n, since, epic, height, ring, breath, animate, drain }: PipProps) {
  const soft = n >= PITY.softStart;
  const reached = n <= since;
  const next = n === since + 1;
  const fill = useSharedValue(reached ? 1 : 0);
  // Left edge of this pip on the meter, 0..1, for the drain sweep.
  const at = (n - 1) / (PITY.hard - 1);

  useEffect(() => {
    const to = reached ? 1 : 0;
    fill.set(animate && !REDUCE_MOTION ? withSpring(to, SPRING.settle) : to);
  }, [reached, animate, fill]);

  const drainStyle = useAnimatedStyle(() => {
    const d = drain ? drain.value : 0;
    return { opacity: Math.min(1, Math.max(0, (at + DRAIN_EDGE - d) / DRAIN_EDGE)) };
  });
  const fillStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, fill.value)),
    transform: [{ scaleY: 0.6 + 0.4 * fill.value }],
  }));

  const track = epic ? (next ? PURPLE.main : PURPLE.light) : soft ? GOLD.light : colors.line;
  const ringColor = epic ? PURPLE.dark : soft ? GOLD.dark : colors.primary.DEFAULT;

  return (
    <View className="flex-1" style={{ height }}>
      {epic && next && <Glow breath={breath} radius={height} color={PURPLE.main} />}
      <View
        className="flex-1 rounded-full"
        style={[{ backgroundColor: track }, next && { borderWidth: ring, borderColor: ringColor }]}
      />
      <Animated.View pointerEvents="none" className="absolute inset-0" style={drainStyle}>
        {reached && soft && <Glow breath={breath} radius={height} color={GOLD.main} />}
        <Animated.View
          className="flex-1 rounded-full"
          style={[{ backgroundColor: soft ? GOLD.main : colors.primary.DEFAULT }, fillStyle]}
        />
      </Animated.View>
    </View>
  );
}

/** A halo behind a reached soft-zone pip, the due star or a sure Epic, breathing with the meter's one clock. */
function Glow({ breath, radius, color }: { breath: SharedValue<number>; radius: number; color: string }) {
  const style = useAnimatedStyle(() => ({ opacity: 0.18 + breath.value * 0.3 }));
  return (
    <Animated.View
      pointerEvents="none"
      className="absolute"
      style={[{ top: -3, bottom: -3, left: -3, right: -3, borderRadius: radius, backgroundColor: color }, style]}
    />
  );
}
