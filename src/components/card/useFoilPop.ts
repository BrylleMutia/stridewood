import { useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';

import { SPRING } from '../../theme/motion';

/**
 * The entrance of what a foil card shows on its beat (`FoilWoodChip`, `NewFoilTag`), gone
 * again in the summary.
 *
 * The view is mounted with the card, unseen, and pops on the UI thread: mounting it on
 * the beat (`popIn()`) trailed the rainbow band by up to a second, because the JS thread
 * is busy right then with the sound and the header's rolling digits.
 */
export function useFoilPop(index: number, foilBeat: SharedValue<number>, summary: SharedValue<number>) {
  const pop = useSharedValue(0);
  useAnimatedReaction(
    () => foilBeat.value === index,
    (landed, before) => {
      if (landed && !before) pop.set(withSpring(1, SPRING.pop));
    },
  );
  // Like `popIn()`: fades in from 90% size, never from nothing.
  return useAnimatedStyle(() => ({
    opacity: summary.value > 0 ? 0 : Math.min(1, pop.value * 1.6),
    transform: [{ scale: 0.9 + pop.value * 0.1 }],
  }));
}
