import React from 'react';
import { View } from 'react-native';

import { cellsOf, sizeOf } from '../../data/items';
import type { ItemId } from '../../data/sets/types';

const CELL = 5;
const GAP = 1;

/**
 * The lots an item covers, as a tiny plan seen from above: an L looks like an L. A shape
 * instead of "2×1" text, which at a readable size would cover the inventory tile's art.
 * Screen readers get the size from the tile's label.
 */
export function FootprintShape({ itemId }: { itemId: ItemId }) {
  const [w, d] = sizeOf(itemId);
  const span = (n: number) => n * (CELL + GAP) - GAP;
  return (
    <View className="bg-ink p-1" style={{ borderRadius: 5 }}>
      <View style={{ width: span(w), height: span(d) }}>
        {cellsOf(itemId).map(([dx, dy]) => (
          <View
            key={`${dx},${dy}`}
            className="absolute bg-card"
            style={{ left: dx * (CELL + GAP), top: dy * (CELL + GAP), width: CELL, height: CELL, borderRadius: 1 }}
          />
        ))}
      </View>
    </View>
  );
}
