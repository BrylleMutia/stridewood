import { Feather } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeOut, LayoutAnimationConfig, useReducedMotion } from 'react-native-reanimated';

import { fadeIn, popIn } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { AppText } from '../ui/AppText';

interface Props {
  /** Today's steps / goal; can pass 1 (shown up to 999%). */
  pct: number;
  /** Today's steps reached the goal. */
  done: boolean;
}

const PCT_OUT = FadeOut.duration(140);

/**
 * What sits inside Home's steps ring: the percentage until the goal is reached,
 * then a check. A done ring should look done, not read "112%". `StepsCard`
 * says both in its own label, so nothing here is a screen-reader stop.
 */
export function GoalRingCenter({ pct, done }: Props) {
  const reduceMotion = useReducedMotion();

  return (
    // Skips the entrance/exit only while this first mounts: opening Home
    // already past the goal shows the check at rest, while crossing the goal
    // with Home open still plays the swap.
    <LayoutAnimationConfig skipEntering skipExiting>
      {done ? (
        <Animated.View
          key="done"
          entering={reduceMotion ? fadeIn() : popIn()}
          style={StyleSheet.absoluteFill}
          className="items-center justify-center"
        >
          <View testID="steps-ring-done">
            <Feather name="check" size={26} color={colors.primary.dark} />
          </View>
        </Animated.View>
      ) : (
        <Animated.View
          key="pct"
          exiting={PCT_OUT}
          style={StyleSheet.absoluteFill}
          className="items-center justify-center"
        >
          {/* Capped: the ring can't grow, and the card's label says the same. */}
          <AppText weight="heavy" className="text-sm" maxFontSizeMultiplier={1.1} testID="steps-ring-pct">
            {Math.min(999, Math.round(pct * 100))}%
          </AppText>
        </Animated.View>
      )}
    </LayoutAnimationConfig>
  );
}
