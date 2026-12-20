import { getItem } from '../data/items';
import type { ItemId } from '../data/sets/types';
import { activeCityOf, tileAt, type GameData } from '../state/gameLogic';

/**
 * Building from the inventory: the first tap on a lot shows the item's
 * footprint there, a second tap on the same lot builds it.
 */

export interface Lot {
  x: number;
  y: number;
}

/**
 * What a tap on `lot` does with `itemId` picked while `shown` is its ghost.
 * Paths build at once: a street is many tiles in a row, and a second tap for
 * each would double the work.
 */
export function placeTap(itemId: ItemId, shown: Lot | null, lot: Lot): 'show' | 'build' {
  if (getItem(itemId)?.kind === 'path') return 'build';
  return shown && shown.x === lot.x && shown.y === lot.y ? 'build' : 'show';
}

export interface Built extends Lot {
  cityId: string | null;
  itemId: ItemId;
}

/** Whether Undo still means this building: same city on screen, same item on that lot. */
export function canUndoBuild(s: Pick<GameData, 'city' | 'cities' | 'activeCityId'>, built: Built): boolean {
  return activeCityOf(s) === built.cityId && tileAt(s, built.x, built.y)?.itemId === built.itemId;
}

/**
 * The camera pan (one axis) that keeps the content under `at` still while the
 * zoom goes from `from` to `to`. The camera scales around the view's middle
 * (`extent / 2`), then pans. Pan and zoom must run the same spring: the point
 * then stays put during the move too, not only at its end.
 */
export function panToKeep(at: number, extent: number, pan: number, from: number, to: number): number {
  const fromMiddle = at - extent / 2;
  return fromMiddle - (to / from) * (fromMiddle - pan);
}
