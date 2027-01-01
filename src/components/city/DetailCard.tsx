import React from 'react';
import { View } from 'react-native';

import { isFoilReward, itemColor } from '../../data/items';
import { RARITY_LABEL } from '../../data/rarity';
import type { ItemDef } from '../../data/sets/types';
import { cardShadow, colors } from '../../theme/tokens';
import { ItemPicture } from '../items/ItemPicture';
import { AppText } from '../ui/AppText';
import { Feather } from '../ui/icons';
import { Card } from '../ui/kit';
import { Tap } from '../ui/Tap';

const ART = 68;
/** Extra touch area around the buttons: at least 44 dp in all, and still clear of each other. */
const SLOP = 4;
/**
 * A real edge instead of `hitSlop`: the map's gestures ignore that and take the tap as well. They
 * only stop at a view with a background, which an invisible border counts as and a transparent
 * `backgroundColor` doesn't. The margin takes the room back, so nothing moves.
 */
const REACH = { borderColor: 'transparent', borderWidth: SLOP, margin: -SLOP } as const;
/** Only above and below: the actions stand side by side. */
const REACH_Y = { ...REACH, borderLeftWidth: 0, borderRightWidth: 0, marginHorizontal: 0 } as const;

/** The map's round buttons, plus a gap. */
export const CONTROLS_WIDTH = 52;

/** Between the count and actions, and the card. */
const GAP = 7;
/**
 * How far the card's frame reaches into the row above it, and out to its left. Android reads views
 * from top to bottom, so the row would come before the name; of two that overlap, it reads the one
 * further left first.
 */
const READ_FIRST = 1;

export interface CardAction {
  icon: React.ComponentProps<typeof Feather>['name'];
  label: string;
  onPress: () => void;
  testID: string;
}

/**
 * The picked item, over the bottom of the city map: a Shop-style card whose picture side has the
 * item's colour (`itemColor`), and above it how many are left and what can be done with it.
 */
export function DetailCard({
  item,
  left,
  onPutDown,
  actions,
  clearOfControls,
}: {
  item: ItemDef;
  /** Copies (tiles for a path) still to place; none for an item that stands on the map. */
  left?: number;
  onPutDown: () => void;
  /** In rows (see `actionRows`). */
  actions: readonly (readonly CardAction[])[];
  /** On a short map: the count and actions move left of the map's round buttons, which they'd cover. */
  clearOfControls?: boolean;
}) {
  const kind = isFoilReward(item.id) ? 'foil set reward' : RARITY_LABEL[item.rarity].toLowerCase();
  return (
    // The map shows beside the count and the actions, and has to take the touches there.
    <View pointerEvents="box-none">
      {/* The white edges keep the mint count apart from the mint forest. */}
      <View
        // Not collapsed: when the row wraps, its first line alone would lie above the card's frame.
        collapsable={false}
        className="flex-row flex-wrap justify-end"
        style={{ gap: 8, marginRight: clearOfControls ? CONTROLS_WIDTH : 0 }}
        pointerEvents="box-none"
      >
        {left !== undefined && (
          <Tap
            onPress={onPutDown}
            haptics="tick"
            style={REACH}
            testID="city-left"
            accessibilityLabel={`${left}${item.kind === 'path' ? (left === 1 ? ' tile' : ' tiles') : ''} left to place`}
            className="items-center justify-center bg-mint rounded-tile border-2 border-card px-3.5"
            surfaceStyle={[cardShadow, { minHeight: 40 }]}
          >
            <AppText weight="heavy" className="text-sm" numberOfLines={1}>
              ×{left}
            </AppText>
          </Tap>
        )}
        {actions.length > 0 && (
          <View className="bg-accent-soft rounded-tile border-2 border-card px-1" style={[cardShadow, { gap: 2 * SLOP }]}>
            {actions.map((row) => (
              <View key={row[0].testID} className="flex-row">
                {row.map((a) => (
                  <Tap
                    key={a.testID}
                    onPress={a.onPress}
                    haptics="tick"
                    style={REACH_Y}
                    testID={a.testID}
                    className="flex-row items-center px-2.5"
                    surfaceStyle={{ minHeight: 36 }}
                  >
                    <Feather name={a.icon} size={14} color={colors.accent.dark} />
                    <AppText weight="strong" className="text-xs ml-1.5" numberOfLines={1}>
                      {a.label}
                    </AppText>
                  </Tap>
                ))}
              </View>
            ))}
          </View>
        )}
      </View>
      <View
        collapsable={false}
        style={{ marginTop: -READ_FIRST, paddingTop: READ_FIRST + GAP, marginLeft: -READ_FIRST, paddingLeft: READ_FIRST }}
        pointerEvents="box-none"
      >
        <Card className="flex-row">
          {/* The picture is clipped, not the card: clipping the card would cut off its shadow. */}
          <View
            className="rounded-l-card overflow-hidden items-center justify-center"
            // Not the `light` shade: a common's would almost vanish on the white card.
            style={{ width: 88, minHeight: 78, backgroundColor: itemColor(item.id).main + '66' }}
          >
            <ItemPicture id={item.id} width={ART} height={ART} />
          </View>
          {/* Only the colour shows the rarity, or that it's a foil reward, so the read-out says it. */}
          <View
            className="flex-1 justify-center pl-3 pr-4 py-2.5"
            accessible
            accessibilityLabel={`${item.name}, ${kind}. ${item.flavor}`}
          >
            <AppText weight="strong" className="text-base" numberOfLines={2}>
              {item.name}
            </AppText>
            <AppText tone="soft" className="text-xs mt-0.5" numberOfLines={2}>
              {item.flavor}
            </AppText>
          </View>
        </Card>
      </View>
    </View>
  );
}
