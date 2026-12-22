import { Feather } from '@expo/vector-icons';
import React, { useMemo } from 'react';
import { View, useWindowDimensions } from 'react-native';

import { RARITY_COLOR, RARITY_LABEL, type Rarity } from '../../data/rarity';
import { pullBars } from '../../logic/stats';
import { colors } from '../../theme/tokens';
import { AppText } from '../ui/AppText';
import { Card, formatNumber } from '../ui/kit';
import { useFitsBeside } from '../ui/useFitsBeside';

/** Columns beside the bar at the normal font size: they fit "Uncommon" and a four-digit count. */
const NAME_WIDTH = 76;
const COUNT_WIDTH = 44;

/**
 * Every card ever pulled, one bar per rarity in its own colour (stats page,
 * All time, #64). Bars are scaled to the most-pulled rarity, so the rare ones
 * stay readable next to a pile of commons; a pulled rarity always shows a sliver.
 * With no room beside the names, each bar goes under its name and count.
 */
export function PullsByRarity({ pulls, foils }: { pulls: Record<Rarity, number>; foils: number }) {
  const { bars, total } = useMemo(() => pullBars(pulls), [pulls]);
  const { fontScale } = useWindowDimensions();
  const beside = useFitsBeside();
  const scale = Math.max(1, fontScale);
  return (
    <Card className="px-5 py-4" testID="stats-pulls">
      <View
        className="flex-row items-center justify-between mb-1"
        accessible
        accessibilityLabel={`Cards pulled, ${formatNumber(total)} in all`}
      >
        <AppText weight="strong" className="text-sm">
          Cards pulled
        </AppText>
        <AppText tone="soft" className="text-xs" testID="stats-pulls-total">
          {formatNumber(total)} in all
        </AppText>
      </View>
      {bars.map((b) => {
        const c = RARITY_COLOR[b.rarity];
        // A sliver for any pull at all; an empty track for none.
        const width = b.count > 0 ? (`${Math.max(4, b.share * 100)}%` as const) : 0;
        const name = (
          <AppText weight="semi" tone="soft" className="text-xs" style={beside && { width: NAME_WIDTH * scale }}>
            {RARITY_LABEL[b.rarity]}
          </AppText>
        );
        const count = (
          <AppText weight="strong" className="text-xs text-right" style={beside && { width: COUNT_WIDTH * scale }}>
            {formatNumber(b.count)}
          </AppText>
        );
        const bar = (
          <View className={`h-2.5 rounded-full bg-line overflow-hidden ${beside ? 'flex-1' : 'mt-1'}`}>
            <View className="h-2.5 rounded-full" style={{ width, backgroundColor: c.main }} />
          </View>
        );
        return (
          <View
            key={b.rarity}
            className={beside ? 'flex-row items-center mt-2.5' : 'mt-2.5'}
            accessible
            accessibilityLabel={`${RARITY_LABEL[b.rarity]}: ${formatNumber(b.count)}`}
            testID={`stats-pulls-${b.rarity}`}
          >
            {beside ? (
              <>
                {name}
                {bar}
                {count}
              </>
            ) : (
              <>
                <View className="flex-row justify-between">
                  {name}
                  {count}
                </View>
                {bar}
              </>
            )}
          </View>
        );
      })}
      <View
        className="flex-row items-center mt-3.5 pt-3 border-t border-line"
        accessible
        accessibilityLabel={`Foils pulled: ${formatNumber(foils)}`}
        testID="stats-pulls-foils"
      >
        <Feather name="star" size={14} color={colors.sky.dark} />
        <AppText tone="soft" className="text-xs flex-1 ml-2">
          Foils pulled
        </AppText>
        <AppText weight="strong" className="text-xs">
          {formatNumber(foils)}
        </AppText>
      </View>
    </Card>
  );
}
