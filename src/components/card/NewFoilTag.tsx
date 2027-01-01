import React, { memo } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { cardShadow, colors } from '../../theme/tokens';
import { AppText } from '../ui/AppText';
import { Feather, MaterialCommunityIcons } from '../ui/icons';
import { useFoilPop } from './useFoilPop';

/** The tag must fit a small phone's card; its label reads out the same. */
const MAX_SCALE = 1.2;
const BAR_W = 46;
/** The bar fills once the tag can be seen, and is done before the Wood flies (`PAYOUT_DELAY_MS`). */
const FILL_DELAY_MS = 140;
const FILL_MS = 280;

interface Props {
  /** Different foils of the set, with this card. */
  count: number;
  total: number;
  /** This card's place in the pack. */
  index: number;
  /** Index of the last card whose foil beat landed. */
  foilBeat: SharedValue<number>;
  /** 0 until the summary deals the cards in: there `NewFoilChip` takes over. */
  summary: SharedValue<number>;
}

/**
 * On the bottom edge of a foil the player still missed: "New foil", the set's foil count
 * going up by one, and the gift all of them win. Part of the card's own view, like
 * `FoilWoodChip` in the corner above. The building isn't named: it's a mystery until it's won.
 */
export const NewFoilTag = memo(function NewFoilTag({ count, total, index, foilBeat, summary }: Props) {
  const style = useFoilPop(index, foilBeat, summary);
  const shown = useSharedValue(count - 1);
  useAnimatedReaction(
    () => foilBeat.value === index,
    (landed, before) => {
      if (!landed || before) return;
      shown.set(withDelay(FILL_DELAY_MS, withTiming(count, { duration: FILL_MS, easing: Easing.out(Easing.cubic) })));
    },
  );
  const fill = useAnimatedStyle(() => ({ width: (BAR_W * shown.value) / total }));
  return (
    <Animated.View style={[styles.edge, style]} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <View style={[styles.tag, styles.big, cardShadow]} testID="new-foil-tag">
        <NewFoilLabel className="text-sm" icon={13} />
        <View style={styles.track}>
          <Animated.View style={[styles.fill, fill]} />
        </View>
        <AppText weight="heavy" className="text-sm" numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE}>
          {count}/{total}
        </AppText>
        <Feather name="gift" size={14} color={colors.ink.DEFAULT} />
      </View>
    </Animated.View>
  );
});

/** The chip's words at font scale 1, and its star, gap, padding and border. */
const CHIP_TEXT = 52;
const CHIP_FIXED = 32;

/**
 * The same mark on a small card in the summary; the set's line there has the count. Only its
 * star on a card (`cardW` wide) too narrow for the words, as on a short phone with large text.
 */
export function NewFoilChip({ cardW, testID }: { cardW: number; testID?: string }) {
  const { fontScale } = useWindowDimensions();
  const fits = CHIP_TEXT * Math.min(fontScale, MAX_SCALE) + CHIP_FIXED <= cardW;
  return (
    <View style={[styles.tag, styles.small]} testID={testID}>
      {fits ? (
        <NewFoilLabel className="text-xs" icon={11} />
      ) : (
        <MaterialCommunityIcons name="star-four-points" size={13} color={colors.ink.DEFAULT} />
      )}
    </View>
  );
}

function NewFoilLabel({ className, icon }: { className: string; icon: number }) {
  return (
    <>
      <MaterialCommunityIcons name="star-four-points" size={icon} color={colors.ink.DEFAULT} />
      <AppText weight="heavy" className={className} numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE}>
        New foil
      </AppText>
    </>
  );
}

const styles = StyleSheet.create({
  // Wider than the card, so the tag may reach past it; half of it hangs below the edge.
  edge: { position: 'absolute', left: -20, right: -20, bottom: -16, alignItems: 'center' },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.sky.DEFAULT,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: colors.card,
  },
  big: { paddingHorizontal: 11, paddingVertical: 4, gap: 6 },
  small: { paddingHorizontal: 7, paddingVertical: 2, gap: 3 },
  track: { width: BAR_W, height: 6, borderRadius: 3, backgroundColor: colors.sky.dark, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: colors.card },
});
