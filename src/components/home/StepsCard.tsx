import React from 'react';
import { View, useWindowDimensions } from 'react-native';

import { colors } from '../../theme/tokens';
import { AnimatedCounter } from '../ui/AnimatedCounter';
import { AppText } from '../ui/AppText';
import { Card, formatNumber } from '../ui/kit';
import { ProgressRing } from '../ui/ProgressRing';
import { GoalRingCenter } from './GoalRingCenter';

/** Screen width, per unit of font scale, below which ring, steps and "to goal" don't fit side by side. */
const MIN_WIDTH_FOR_THREE = 325;
const RING_COLORS = [colors.primary.dark, colors.primary.light] as const;

interface Props {
  steps: number;
  goal: number;
  /** Where the card sits (it floats over Home's artwork). */
  className?: string;
}

/** Today's steps on Home: the goal ring, the count, and what's left (or the extra once the goal is passed). */
export function StepsCard({ steps, goal, className = '' }: Props) {
  const { width, fontScale } = useWindowDimensions();
  const threeColumns = width / fontScale >= MIN_WIDTH_FOR_THREE;
  const pct = goal > 0 ? steps / goal : 0;
  const done = steps >= goal;
  const extra = steps - goal;
  const rest = extra > 0 ? 'past goal' : done ? 'goal' : 'to goal';
  const restValue = extra === 0 ? goal : Math.abs(extra);
  const spoken = extra > 0 ? `goal reached, ${formatNumber(extra)} past it` : done ? 'goal reached' : `${formatNumber(-extra)} to your goal`;

  return (
    <Card
      accessible
      accessibilityLabel={`${formatNumber(steps)} steps today, ${spoken}`}
      className={`rounded-tile flex-row items-center px-4 py-[11px] ${className}`}
    >
      <ProgressRing size={68} stroke={9} progress={pct} track={colors.primary.soft} laps={RING_COLORS}>
        <GoalRingCenter pct={pct} done={done} />
      </ProgressRing>
      <View className="flex-1 items-center">
        <AnimatedCounter value={steps} size={26} accessible={false} testID="steps-today" />
        <AppText tone="soft" className="text-xs text-center">
          {threeColumns ? 'steps today' : done && extra === 0 ? 'goal reached' : `${formatNumber(restValue)} ${rest}`}
        </AppText>
      </View>
      {threeColumns && (
        <View className="items-center" style={{ minWidth: 68 }}>
          <AnimatedCounter value={restValue} prefix={extra > 0 ? '+' : undefined} size={20} tone="soft" accessible={false} />
          <AppText tone="soft" className="text-xs">
            {rest}
          </AppText>
        </View>
      )}
    </Card>
  );
}
