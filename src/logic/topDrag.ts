import type { ItemId } from '../data/sets/types';
import { keyX, keyY } from './cityGeometry';

/**
 * An object held and dragged in the City's top view, for the UI thread. After the drop it shows
 * the result until the drawing with the moved object is there, which can take most of a second in
 * a big town. Lots are `lotKey`s.
 *
 * It names an item on a lot, never only the lot: the new drawing has other objects on both lots,
 * so nothing in there matches, and it does no harm that this is cleared a little later.
 */
export interface TopDrag {
  item: ItemId;
  from: number;
  /** Where it was dropped, -1 while the finger holds it. */
  to: number;
  /** The object it swaps places with. */
  other: ItemId | null;
}

/** A drop on lot `to` (-1: it doesn't count). Null when the drawing is right as it is. `items`: what is anchored on each lot. */
export function dropOn(drag: TopDrag, to: number, items: Readonly<Record<number, ItemId>>): TopDrag | null {
  'worklet';
  const other = items[to] ?? null;
  // Two of the same item that swap look like before.
  if (to < 0 || to === drag.from || other === drag.item) return null;
  return { ...drag, to, other };
}

/** How visible the object on this lot is: a pale mark while it's dragged, gone from there once it's dropped. */
export function dragOpacity(drag: TopDrag | null, lot: number, item: ItemId): number {
  'worklet';
  if (drag === null || drag.from !== lot || drag.item !== item) return 1;
  return drag.to < 0 ? 0.3 : 0;
}

/** How many lots the object on this lot is moved: the one that swaps goes to the other's old place. */
export function dragShift(drag: TopDrag | null, lot: number, item: ItemId): [dx: number, dy: number] {
  'worklet';
  if (drag === null || drag.to !== lot || drag.other !== item) return [0, 0];
  return [keyX(drag.from) - keyX(lot), keyY(drag.from) - keyY(lot)];
}

/** Did this object, new in the drawing, just get to this lot by the drop? It was seen landing there, so it doesn't spring up. */
export function hasLanded(drag: TopDrag | null, lot: number, item: ItemId): boolean {
  if (drag === null || drag.to < 0) return false;
  return (lot === drag.to && item === drag.item) || (lot === drag.from && item === drag.other);
}
