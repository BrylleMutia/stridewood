import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedRef, useSharedValue } from 'react-native-reanimated';

import { rewardUp } from '../../logic/streakRewards';
import { weekSummary, type DayStat } from '../../state/gameLogic';
import { useGameStore } from '../../state/useGameStore';
import { REDUCE_MOTION } from '../../theme/motion';
import { cardShadow, colors } from '../../theme/tokens';
import { AnimatedCounter } from '../ui/AnimatedCounter';
import { AppText } from '../ui/AppText';
import { Feather } from '../ui/icons';
import { formatNumber } from '../ui/kit';
import { ProgressRing } from '../ui/ProgressRing';
import { WhenSeen } from '../ui/WhenSeen';
import { dayLetter } from './weekChart';

interface Props {
  /** Oldest first, today last (`recentDays`); each day carries the goal it's judged against. */
  week: DayStat[];
  testID?: string;
}

const RING_GAP = 6;
/** The first fill runs along the week: each ring starts this long after the one before it. */
const STAGGER_MS = 40;
const FILL_MS = 900;

/**
 * The week at a glance: total, goals reached, and one ring per day filling toward that day's goal.
 * The rings stay empty until they can be watched, then fill one after another, once per app start.
 */
export function WeekRings({ week, testID }: Props) {
  const sum = weekSummary(week);
  // Rings share the card's full width, so their size comes from the measured row.
  const [w, setW] = useState(0);
  const size = w ? Math.floor((w - RING_GAP * (week.length - 1)) / week.length) : 0;

  const [phase, setPhase] = useState<'waiting' | 'filling' | 'filled'>(REDUCE_MOTION ? 'filled' : 'waiting');
  const row = useAnimatedRef<Animated.View>();
  const drawn = useSharedValue(0);
  const moved = useSharedValue(0);
  const fill = useCallback(() => setPhase('filling'), []);
  const last = week.length - 1;
  useEffect(() => {
    if (phase !== 'filling') return;
    // From then on a ring's delay is 0, so new steps show right away.
    const done = setTimeout(() => setPhase('filled'), last * STAGGER_MS + FILL_MS);
    return () => clearTimeout(done);
  }, [phase, last]);

  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={`This week: ${formatNumber(sum.total)} steps, ${sum.goalsHit} of ${week.length} goals reached`}
      className="bg-card rounded-card p-4"
      style={cardShadow}
      onLayout={() => moved.set(moved.get() + 1)}
    >
      {phase === 'waiting' && <WhenUncovered target={row} ready={drawn} moved={moved} onSeen={fill} />}
      <View className="flex-row flex-wrap items-end justify-between" style={{ columnGap: 12, rowGap: 4 }}>
        <View>
          <AppText tone="soft" className="text-xs">
            Steps this week
          </AppText>
          <AnimatedCounter value={sum.total} size={24} />
        </View>
        <View className="items-end ml-auto">
          <AppText weight="strong" className="text-xs">
            {sum.goalsHit} of {week.length} goals
          </AppText>
          <AppText tone="soft" className="text-xs">
            avg {formatNumber(sum.average)}/day
          </AppText>
        </View>
      </View>
      <Animated.View
        ref={row}
        collapsable={false}
        className="flex-row mt-4"
        style={{ gap: RING_GAP }}
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
      >
        {size > 0 &&
          week.map((d, i) => {
            const today = i === last;
            const met = d.steps >= d.goal;
            return (
              <View key={d.key} className="items-center" style={{ width: size }}>
                <ProgressRing
                  size={size}
                  stroke={Math.max(3, Math.round(size * 0.09))}
                  progress={phase === 'waiting' ? 0 : d.steps / d.goal}
                  delay={phase === 'filling' ? i * STAGGER_MS : 0}
                  duration={FILL_MS}
                  drawn={today ? drawn : undefined}
                  color={met ? colors.primary.dark : colors.primary.DEFAULT}
                  track={colors.primary.soft}
                >
                  {met ? (
                    <Feather name="check" size={Math.round(size * 0.38)} color={colors.primary.dark} />
                  ) : today ? (
                    // The ring's size is fixed by the row and just holds "99%": no larger text, and no "100%" before the goal.
                    <AppText weight="heavy" className="text-xs" maxFontSizeMultiplier={1}>
                      {Math.min(99, Math.round((d.steps / d.goal) * 100))}%
                    </AppText>
                  ) : null}
                </ProgressRing>
                <AppText weight={today ? 'heavy' : 'semi'} tone={today ? 'ink' : 'soft'} className="text-xs mt-1.5">
                  {dayLetter(d.key)}
                </AppText>
              </View>
            );
          })}
      </Animated.View>
    </View>
  );
}

/** Its own component, so the popups are only followed until the rings have filled. */
function WhenUncovered(props: React.ComponentProps<typeof WhenSeen>) {
  const popup = useGameStore(rewardUp);
  return popup ? null : <WhenSeen {...props} />;
}
