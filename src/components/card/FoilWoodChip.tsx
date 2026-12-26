import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';

import { SPRING } from '../../theme/motion';
import { cardShadow } from '../../theme/tokens';
import { AppText } from '../ui/AppText';
import { WoodChip } from '../ui/WoodIcon';

interface Props {
  wood: number;
  /** This card's place in the pack. */
  index: number;
  /** Index of the last card whose foil beat landed. */
  foilBeat: SharedValue<number>;
  /** 0 until the summary deals the cards in: the chip belongs to the reveal only. */
  summary: SharedValue<number>;
}

/**
 * "+20" with the Wood icon, popping off a foil card's corner on its beat. It
 * lives inside the card's own view, so it tilts, leans and flies off with it,
 * and a fast flick can't leave one behind.
 *
 * It's mounted with the card, unseen, and pops on the UI thread: mounting it on
 * the beat (`popIn()`) trailed the rainbow band by up to a second, because the
 * JS thread is busy right then with the sound and the header's rolling digits.
 */
export const FoilWoodChip = memo(function FoilWoodChip({ wood, index, foilBeat, summary }: Props) {
  const pop = useSharedValue(0);
  useAnimatedReaction(
    () => foilBeat.value === index,
    (landed, before) => {
      if (landed && !before) pop.set(withSpring(1, SPRING.pop));
    },
  );
  // Like `popIn()`: fades in from 90% size, never from nothing.
  const style = useAnimatedStyle(() => ({
    opacity: summary.value > 0 ? 0 : Math.min(1, pop.value * 1.6),
    transform: [{ scale: 0.9 + pop.value * 0.1 }],
  }));
  return (
    // The card's label already says "plus 20 Wood" (`CardLabel` in CardStack).
    <Animated.View style={[styles.corner, style]} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <View
        className="flex-row items-center bg-card rounded-full px-3.5 py-1.5"
        style={cardShadow}
        testID="foil-wood-chip"
      >
        <WoodChip className="mr-1.5" />
        <AppText weight="heavy" className="text-lg">
          +{wood}
        </AppText>
      </View>
    </Animated.View>
  );
});

/** The chip's middle, from the card's top-right corner: where its logs take off. */
export const CHIP_CENTRE = { dx: -24, dy: 0 };

const styles = StyleSheet.create({
  corner: { position: 'absolute', top: -20, right: -18 },
});
