import { Feather } from '@expo/vector-icons';
import React from 'react';
import { View, useWindowDimensions } from 'react-native';

import { treesGrown } from '../../logic/stepsGrove';
import { colors } from '../../theme/tokens';
import { AnimatedCounter } from '../ui/AnimatedCounter';
import { AppText } from '../ui/AppText';
import { Card, formatNumber } from '../ui/kit';
import { useFitsBeside } from '../ui/useFitsBeside';
import { GoalRing } from './GoalRing';
import { GoalRingCenter } from './GoalRingCenter';
import { StepsGrove } from './StepsGrove';

interface Props {
  steps: number;
  goal: number;
  /** Where the card sits (it floats over Home's artwork). */
  className?: string;
}

/** Room for "12,000 steps" and "+2,000 past goal", so the grove beside it keeps its width as the numbers change. */
const TEXT_W = 136;

/** Puts "steps" on the number's baseline. Not scaled: Android enlarges big text less than small text, so the gap stays the same. */
const BASELINE = 5;

/** Today's steps on Home: the goal ring, the count, what's left (or the extra past the goal), and a grove that grows with them. */
export function StepsCard({ steps, goal, className = '' }: Props) {
  const { fontScale } = useWindowDimensions();
  const groveBeside = useFitsBeside();
  const pct = goal > 0 ? steps / goal : 0;
  const done = steps >= goal;
  const extra = steps - goal;
  const spoken = extra > 0 ? `goal reached, ${formatNumber(extra)} past it` : done ? 'goal reached' : `${formatNumber(-extra)} to your goal`;

  return (
    <Card
      accessible
      accessibilityLabel={`${formatNumber(steps)} steps today, ${spoken}`}
      className={`rounded-tile flex-row items-center pl-4 py-[11px] ${className}`}
    >
      <GoalRing size={68} stroke={9} progress={pct}>
        <GoalRingCenter pct={pct} done={done} />
      </GoalRing>
      <View
        className={`ml-3.5 items-start ${groveBeside ? '' : 'flex-1'}`}
        style={groveBeside && { minWidth: TEXT_W * fontScale }}
      >
        <View className="flex-row items-end">
          <AnimatedCounter value={steps} size={26} accessible={false} testID="steps-today" />
          <AppText weight="semi" tone="soft" className="text-xs ml-1" style={{ marginBottom: BASELINE }}>
            steps
          </AppText>
        </View>
        <View className="flex-row items-center bg-primary-soft rounded-full pl-2 pr-2.5 py-1 mt-0.5">
          <Feather name="flag" size={12} color={colors.primary.dark} />
          {/* Faded so the count above leads; still about 5.5:1 on the tint. */}
          <View className="flex-row items-center ml-1.5 opacity-75">
            {extra !== 0 && (
              <AnimatedCounter
                value={Math.abs(extra)}
                prefix={extra > 0 ? '+' : undefined}
                size={12}
                weight="strong"
                accessible={false}
              />
            )}
            {/* Not the counter's suffix: its tight line cuts the tail off a "g" at large font sizes. */}
            <AppText weight="strong" className={`text-xs ${extra === 0 ? '' : 'ml-1'}`} numberOfLines={1}>
              {extra > 0 ? 'past goal' : extra < 0 ? 'to goal' : 'Goal reached'}
            </AppText>
          </View>
        </View>
      </View>
      {groveBeside && <StepsGrove grown={treesGrown(steps, goal)} className="flex-1 self-stretch -my-[11px] ml-2" />}
    </Card>
  );
}
