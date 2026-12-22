import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { Canvas } from '@shopify/react-native-skia';
import React from 'react';
import { View } from 'react-native';

import { FOIL_SET_WOOD, RARITY_COLOR } from '../../data/rarity';
import type { CardSet } from '../../data/sets/types';
import { foilCount, foilSetA11yLabel, isFoilComplete, type GameData } from '../../state/gameLogic';
import { colors } from '../../theme/tokens';
import { ItemArt } from '../items/ItemArt';
import { AppText } from '../ui/AppText';
import { Card, formatNumber } from '../ui/kit';
import { ProgressBar } from '../ui/ProgressBar';

const ART_BOX = 104;
const ART_PAD = 8;

interface Props {
  set: CardSet;
  collection: GameData['collection'];
  testID?: string;
}

/**
 * The set page's foil collection: how many of the set's foils the player has, and the building
 * they win with all of them. Until it's theirs the building is a mystery, so its name isn't
 * rendered at all: hidden text would still reach screen readers.
 */
export function FoilSetCard({ set, collection, testID = 'foil-set' }: Props) {
  const total = set.items.length;
  const found = foilCount({ collection }, set);
  const unlocked = isFoilComplete({ collection }, set);
  return (
    <Card
      className="px-4 pt-3 pb-4 rounded-tile"
      accessible
      accessibilityLabel={foilSetA11yLabel({ collection }, set)}
      testID={testID}
    >
      <View className="flex-row items-center">
        <MaterialCommunityIcons name="star-four-points" size={14} color={colors.sky.dark} />
        <AppText weight="strong" className="text-sm ml-1.5 flex-1" testID={`${testID}-count`}>
          Foils {found} of {total}
        </AppText>
      </View>
      <ProgressBar pct={found / total} className="mt-2" />
      <View className="flex-row items-center mt-3" style={{ gap: 14 }}>
        <View
          className="rounded-chip overflow-hidden"
          style={{
            width: ART_BOX,
            height: ART_BOX,
            backgroundColor: unlocked ? RARITY_COLOR.legendary.light : colors.sky.soft,
          }}
        >
          <Canvas style={{ width: ART_BOX, height: ART_BOX }}>
            <ItemArt
              id={set.reward.id}
              x={ART_PAD}
              y={ART_PAD}
              width={ART_BOX - ART_PAD * 2}
              height={ART_BOX - ART_PAD * 2}
              silhouette={unlocked ? undefined : colors.ink.DEFAULT}
            />
          </Canvas>
          {!unlocked && (
            <View className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-card items-center justify-center">
              <Feather name="lock" size={12} color={colors.ink.DEFAULT} />
            </View>
          )}
        </View>
        <View className="flex-1">
          <AppText weight="heavy" className="text-base">
            {unlocked ? set.reward.name : '???'}
          </AppText>
          <AppText tone="soft" className="text-sm mt-1">
            {unlocked
              ? set.reward.flavor
              : `Collect all ${total} foils to unlock · +${formatNumber(FOIL_SET_WOOD)}\u00A0Wood`}
          </AppText>
        </View>
      </View>
    </Card>
  );
}
