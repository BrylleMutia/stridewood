import React, { memo, useEffect, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

import { REDUCE_MOTION } from '../../theme/motion';
import { cardShadow, colors } from '../../theme/tokens';
import { AnimatedCounter } from '../ui/AnimatedCounter';
import { AppText } from '../ui/AppText';
import { Feather, MaterialCommunityIcons } from '../ui/icons';
import { useFoilPop } from './useFoilPop';

/** The tag must fit a small phone's card; its label reads out the same. */
const MAX_SCALE = 1.2;
const BAR_W = 84;
/** How long `FoilProgress` takes to fill; the Legendary meter waits for it. */
export const FOIL_FILL_MS = 600;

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
 * On the bottom edge of a foil the player still missed: "New foil" and the set's foil count
 * with this card. Part of the card's own view, like `FoilWoodChip` in the corner above.
 */
export const NewFoilTag = memo(function NewFoilTag({ count, total, index, foilBeat, summary }: Props) {
  const style = useFoilPop(index, foilBeat, summary);
  return (
    <Animated.View style={[styles.edge, style]} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <View style={[styles.tag, styles.big, cardShadow]} testID="new-foil-tag">
        <FoilLabel className="text-sm" icon={13}>
          New foil
        </FoilLabel>
        <AppText weight="heavy" className="text-sm" numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE}>
          {count}/{total}
        </AppText>
      </View>
    </Animated.View>
  );
});

/** The chip's words at font scale 1, and its star, gap, padding and border. */
const CHIP_TEXT = 52;
const CHIP_FIXED = 32;

/**
 * The same mark on a small card in the summary; `FoilProgress` has the count there. Only its star
 * where the words don't fit in `room`, as on a short phone: they'd lie over the next card.
 */
export function NewFoilChip({ room, testID }: { room: number; testID?: string }) {
  const { fontScale } = useWindowDimensions();
  const fits = CHIP_TEXT * Math.min(fontScale, MAX_SCALE) + CHIP_FIXED <= room;
  return (
    <View style={[styles.tag, styles.small]} testID={testID} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {fits ? (
        <FoilLabel className="text-xs" icon={11}>
          New foil
        </FoilLabel>
      ) : (
        <MaterialCommunityIcons name="star-four-points" size={13} color={colors.ink.DEFAULT} />
      )}
    </View>
  );
}

interface ProgressProps {
  /** "3 new foils", or "Foils" when the pack only had ones the player owned. */
  label: string;
  accessibilityLabel: string;
  /** Different foils of the set owned before and after the pack. */
  before: number;
  after: number;
  total: number;
  /** When the bar starts to fill, from mount. */
  delayMs: number;
}

/**
 * The summary's foil bar: the set's foil count goes up by what this pack found, toward the
 * gift all of them win. The building isn't named: it's a mystery until it's won.
 */
export const FoilProgress = memo(function FoilProgress({ label, accessibilityLabel, before, after, total, delayMs }: ProgressProps) {
  const [count, setCount] = useState(REDUCE_MOTION ? after : before);
  const fill = useSharedValue(count);
  useEffect(() => {
    if (REDUCE_MOTION || after === before) return;
    const timer = setTimeout(() => {
      setCount(after);
      fill.set(withTiming(after, { duration: FOIL_FILL_MS, easing: Easing.inOut(Easing.cubic) }));
    }, delayMs);
    return () => clearTimeout(timer);
  }, [after, before, delayMs, fill]);
  const fillStyle = useAnimatedStyle(() => ({ width: (BAR_W * fill.value) / total }));
  return (
    <View style={[styles.tag, styles.big]} accessible accessibilityLabel={accessibilityLabel} testID="pack-foil-progress">
      <FoilLabel className="text-sm" icon={13}>
        {label}
      </FoilLabel>
      <View style={styles.track}>
        <Animated.View style={[styles.fill, fillStyle]} />
      </View>
      <AnimatedCounter value={count} suffix={`/${total}`} size={14} weight="heavy" accessible={false} />
      <Feather name="gift" size={14} color={colors.ink.DEFAULT} />
    </View>
  );
});

function FoilLabel({ className, icon, children }: { className: string; icon: number; children: string }) {
  return (
    <>
      <MaterialCommunityIcons name="star-four-points" size={icon} color={colors.ink.DEFAULT} />
      <AppText weight="heavy" className={className} numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE}>
        {children}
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
