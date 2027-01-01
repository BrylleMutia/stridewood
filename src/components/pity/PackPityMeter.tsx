import React, { memo, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { RARITY_COLOR } from '../../data/rarity';
import { haptic } from '../../lib/haptics';
import { sound } from '../../lib/sound';
import { pityA11yLabel, summaryEpicPip, summaryPity, type PackPity } from '../../logic/pity';
import { REDUCE_MOTION } from '../../theme/motion';
import { AppText } from '../ui/AppText';
import { MaterialCommunityIcons } from '../ui/icons';
import { DRAIN_END, PityMeter } from './PityMeter';

/** Gap between two pips filling (each one springs in over `SPRING.settle`). */
const PIP_MS = 160;
/** The gold sweep's trip across the meter. */
const SWEEP_MS = 650;
/** The line fades in, then is left alone long enough to read before `onDone`. */
const LINE_MS = 220;
const READ_MS = 600;
const BAND_W = 34;
const BAND_ROOM = 6;
const GOLD = RARITY_COLOR.legendary;

export interface PackPityMeterProps {
  pity: PackPity;
  /** When to start, from the moment this isn't null: the deal and what stands above the meter go first. */
  delayMs: number | null;
  /** The meter's story is told: nothing else in the summary moves after it. Keep it stable. */
  onDone?: () => void;
  testID?: string;
}

/**
 * The pack summary's Legendary meter (#123). It starts at the count before this pack and
 * steps up one pip at a time, each with a haptic tick and a soft tick sound. A Legendary in
 * the pack lights its own pip, then a gold band sweeps across and the meter drains to 0.
 * A line says what happened. Under reduced motion the meter and its line show their end
 * state at once; the ticks still play.
 */
export const PackPityMeter = memo(function PackPityMeter({ pity, delayMs, onDone, testID }: PackPityMeterProps) {
  const story = useMemo(() => summaryPity(pity), [pity]);
  const [shown, setShown] = useState(REDUCE_MOTION ? story.end : pity.before.sinceLegendary);
  const drain = useSharedValue(0);
  const line = useSharedValue(REDUCE_MOTION ? 1 : 0);
  const [w, setW] = useState(0);

  useEffect(() => {
    if (delayMs === null) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
    story.steps.forEach((n, i) => {
      at(delayMs + i * PIP_MS, () => {
        if (!REDUCE_MOTION) setShown(n);
        haptic.tick();
        sound.pityTick();
      });
    });
    // The last pip's spring has mostly landed before the meter moves on.
    const stepped = delayMs + Math.max(0, story.steps.length - 1) * PIP_MS + (story.steps.length ? 320 : 0);
    const told = stepped + (story.drains && !REDUCE_MOTION ? SWEEP_MS : 0);
    if (story.drains) {
      at(stepped, () => {
        haptic.medium();
        if (REDUCE_MOTION) return;
        drain.set(withTiming(DRAIN_END, { duration: SWEEP_MS, easing: Easing.inOut(Easing.quad) }));
      });
      at(told, () => {
        if (!REDUCE_MOTION) setShown(0);
        line.set(withTiming(1, { duration: LINE_MS }));
      });
    } else {
      at(told, () => line.set(withTiming(1, { duration: LINE_MS })));
    }
    if (onDone) at(told + LINE_MS + READ_MS, onDone);
    return () => timers.forEach(clearTimeout);
  }, [story, delayMs, onDone, drain, line]);

  const meterPity = useMemo(() => ({ sinceLegendary: shown, sinceEpic: pity.after.sinceEpic }), [shown, pity]);
  const bandStyle = useAnimatedStyle(() => {
    const d = drain.value;
    return {
      opacity: d > 0 && d < DRAIN_END ? 1 : 0,
      transform: [{ translateX: -BAND_W + (d / DRAIN_END) * (w + BAND_W) }, { skewX: '-20deg' }],
    };
  });
  const lineStyle = useAnimatedStyle(() => ({ opacity: line.value }));

  return (
    <View
      className="self-stretch items-center"
      style={{ gap: 8 }}
      accessible
      accessibilityLabel={`${story.line}. ${pityA11yLabel(pity.after)}`}
      testID={testID}
    >
      {/* Cuts the gold band off just outside the pips. */}
      <View className="self-stretch overflow-hidden" style={{ margin: -BAND_ROOM, padding: BAND_ROOM }}>
        <View onLayout={(e) => setW(e.nativeEvent.layout.width)}>
          <PityMeter pity={meterPity} compact animateFill drain={drain} epicAt={summaryEpicPip(pity, story, shown)} />
          <Animated.View
            pointerEvents="none"
            className="absolute rounded-full"
            style={[{ top: -4, bottom: -4, left: 0, width: BAND_W, backgroundColor: GOLD.main + 'B3' }, bandStyle]}
          />
        </View>
      </View>
      {/* The line keeps its space from the start, so nothing below moves when it fades in. */}
      <Animated.View className="flex-row items-center" style={[{ gap: 4 }, lineStyle]}>
        {story.tone !== 'soft' && (
          <MaterialCommunityIcons
            name="star-four-points"
            size={story.tone === 'legendary' ? 14 : 12}
            color={story.tone === 'legendary' ? GOLD.dark : RARITY_COLOR.epic.dark}
          />
        )}
        <AppText
          weight={story.tone === 'legendary' ? 'heavy' : 'semi'}
          tone={story.tone === 'legendary' ? 'ink' : 'soft'}
          className={`text-center shrink ${story.tone === 'legendary' ? 'text-sm' : 'text-xs'}`}
        >
          {story.line}
        </AppText>
      </Animated.View>
    </View>
  );
});
