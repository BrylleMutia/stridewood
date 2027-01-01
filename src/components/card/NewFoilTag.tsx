import React, { memo } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { type SharedValue } from 'react-native-reanimated';

import { cardShadow, colors } from '../../theme/tokens';
import { AppText } from '../ui/AppText';
import { MaterialCommunityIcons } from '../ui/icons';
import { useFoilPop } from './useFoilPop';

/** The tag must fit a small phone's card; its label reads out the same. */
const MAX_SCALE = 1.2;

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
 * The same mark on a small card in the summary; `PackProgress` has the count there. Only its star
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
});
