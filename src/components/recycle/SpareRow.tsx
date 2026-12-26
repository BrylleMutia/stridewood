import { Canvas } from '@shopify/react-native-skia';
import React, { memo, type Ref } from 'react';
import { View, type ViewInstance } from 'react-native';

import { RARITY_COLOR, RECYCLE_WOOD } from '../../data/rarity';
import type { ItemId } from '../../data/sets/types';
import { spareA11yLabel, spareText, type SpareRow as Row } from '../../logic/recycle';
import { ItemArt } from '../items/ItemArt';
import { AppText } from '../ui/AppText';
import { STEP_SLOP, StepButton } from '../ui/StepButton';
import { Tap } from '../ui/Tap';

const ART = 56;
const ALL_SLOP = 8;

/** One item with spare cards: what it pays, and how many to recycle. */
export const SpareRow = memo(function SpareRow({
  row,
  picked,
  highlighted,
  onStep,
  onAll,
  ref,
}: {
  row: Row;
  picked: number;
  /** The item the City sent the player here for. */
  highlighted: boolean;
  onStep: (id: ItemId, spare: number, by: 1 | -1) => void;
  onAll: (id: ItemId, spare: number) => void;
  ref?: Ref<ViewInstance>;
}) {
  const { item, spare } = row;
  const all = picked === spare;
  return (
    <View
      ref={ref}
      collapsable={false}
      className={`flex-row rounded-tile px-2 py-3 ${highlighted ? 'bg-mint-soft' : ''}`}
      style={{ gap: 12 }}
    >
      <View
        className="rounded-chip overflow-hidden"
        style={{ width: ART, height: ART, backgroundColor: RARITY_COLOR[item.rarity].light + '88' }}
      >
        <Canvas style={{ width: ART, height: ART }}>
          <ItemArt id={item.id} x={3} y={3} width={ART - 6} height={ART - 6} />
        </Canvas>
      </View>
      <View className="flex-1">
        <View accessible accessibilityLabel={spareA11yLabel(row)} testID={`recycle-row-${item.id}`}>
          <View className="flex-row items-center">
            <View className="w-2.5 h-2.5 rounded-full mr-2" style={{ backgroundColor: RARITY_COLOR[item.rarity].dark }} />
            <AppText weight="strong" className="text-sm flex-1">
              {item.name}
            </AppText>
          </View>
          <AppText tone="soft" className="text-xs mt-0.5">
            {spareText(row)}
          </AppText>
          <AppText weight="semi" tone="soft" className="text-xs">
            {RECYCLE_WOOD[item.rarity]} Wood each
          </AppText>
        </View>
        {/* Wraps: with large text "All" goes under the stepper. The gap keeps their touch
            areas apart: an overlap would go to "All", which is drawn last. */}
        <View
          className="flex-row flex-wrap items-center justify-between mt-1 -ml-1.5"
          style={{ gap: ALL_SLOP + STEP_SLOP }}
        >
          <View className="flex-row items-center">
            <StepButton
              icon="minus"
              disabled={picked === 0}
              onPress={() => onStep(item.id, spare, -1)}
              label={`One ${item.name} less, ${picked} of ${spare} picked`}
              testID={`recycle-minus-${item.id}`}
            />
            {/* Not a stop of its own: both buttons say the count. The margin keeps it out of
                their touch areas: it's drawn after −, so it would take the taps there (#307). */}
            <AppText
              weight="heavy"
              tone={picked > 0 ? 'primary' : 'soft'}
              className="text-base text-center"
              style={{ minWidth: 26, marginHorizontal: STEP_SLOP }}
              importantForAccessibility="no"
              testID={`recycle-count-${item.id}`}
            >
              {picked}
            </AppText>
            <StepButton
              icon="plus"
              disabled={all}
              onPress={() => onStep(item.id, spare, 1)}
              label={`One ${item.name} more, ${picked} of ${spare} picked`}
              testID={`recycle-plus-${item.id}`}
            />
          </View>
          <Tap
            onPress={() => onAll(item.id, spare)}
            disabled={all}
            haptics="tick"
            hitSlop={ALL_SLOP}
            accessibilityLabel={`Pick every spare ${item.name}`}
            testID={`recycle-all-${item.id}`}
            className={`rounded-chip px-3.5 py-2 ${all ? 'bg-line' : 'bg-primary-soft'}`}
          >
            <AppText weight="strong" tone={all ? 'soft' : 'primary'} className="text-xs">
              All
            </AppText>
          </Tap>
        </View>
      </View>
    </View>
  );
});
