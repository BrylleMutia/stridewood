import type { ItemId } from '../data/sets/types';
import { initialData, moveItem, type Placed } from '../state/gameLogic';
import { keyX, keyY, lotKey } from './cityGeometry';
import { dragOpacity, dragShift, dropOn, hasLanded, type TopDrag } from './topDrag';

const at = (itemId: ItemId, x: number, y: number): Placed => ({ itemId, x, y });
const lot = (p: { x: number; y: number }) => lotKey(p.x, p.y);
const itemsOf = (placed: Placed[]) => Object.fromEntries(placed.map((p) => [lot(p), p.itemId]));

const BAKERY = at('bakery', 3, 3);
const SHOP = at('bookshop', 9, 6);
const TOWN = [BAKERY, SHOP, at('bakery', 12, 1), at('flower-kiosk', 8, 3)];

const hold = (p: Placed): TopDrag => ({ item: p.itemId, from: lot(p), to: -1, other: null });
const drop = (p: Placed, x: number, y: number) => dropOn(hold(p), lotKey(x, y), itemsOf(TOWN));

/** The town after the drop, by the game's own rule. */
const moved = (p: Placed, x: number, y: number) => moveItem({ ...initialData(), city: TOWN }, p.x, p.y, x, y)!.city;

/** What a drawing of `placed` shows at full strength, with the dropped object that lies over it. */
function seen(placed: Placed[], drag: TopDrag | null, over: Placed[] = []): string[] {
  const shown = placed
    .filter((p) => dragOpacity(drag, lot(p), p.itemId) === 1)
    .map((p) => {
      const [dx, dy] = dragShift(drag, lot(p), p.itemId);
      return at(p.itemId, p.x + dx, p.y + dy);
    });
  return [...shown, ...over].map((p) => `${p.itemId} ${p.x},${p.y}`).sort();
}
const landed = (drag: TopDrag) => at(drag.item, keyX(drag.to), keyY(drag.to));

describe('an object dragged in the top view', () => {
  it('leaves a pale mark in its place, and only there', () => {
    const drag = hold(BAKERY);
    expect(TOWN.map((p) => dragOpacity(drag, lot(p), p.itemId))).toEqual([0.3, 1, 1, 1]);
    expect(TOWN.map((p) => dragShift(drag, lot(p), p.itemId))).toEqual(TOWN.map(() => [0, 0]));
  });

  it.each([
    ['free lots', 5, 1],
    ['lots it partly stands on', 4, 3],
    ['an object of the same size', SHOP.x, SHOP.y],
  ])('dropped on %s, looks the same before and after the new drawing', (_, x, y) => {
    const drag = drop(BAKERY, x, y)!;
    const after = seen(moved(BAKERY, x, y), null);
    expect(seen(TOWN, drag, [landed(drag)])).toEqual(after);
    // Cleared a little after the new drawing: nothing in there may be pale, gone or moved.
    expect(seen(moved(BAKERY, x, y), drag)).toEqual(after);
  });

  it('works on lots bought in the north and west', () => {
    const drag = dropOn(hold(BAKERY), lotKey(-4, -2), { [lotKey(-4, -2)]: 'bookshop' })!;
    expect(dragShift(drag, lotKey(-4, -2), 'bookshop')).toEqual([7, 5]);
  });

  it('is back at once when the drop changes nothing', () => {
    // No room, off the lawn or cancelled.
    expect(dropOn(hold(BAKERY), -1, itemsOf(TOWN))).toBeNull();
    expect(drop(BAKERY, BAKERY.x, BAKERY.y)).toBeNull();
    // Swaps with another bakery.
    expect(drop(BAKERY, 12, 1)).toBeNull();
    expect(seen(TOWN, null)).toEqual(seen(moved(BAKERY, 12, 1), null));
  });

  it('springs up when it is new, unless it was seen landing there', () => {
    const drag = drop(BAKERY, SHOP.x, SHOP.y)!;
    expect(moved(BAKERY, SHOP.x, SHOP.y).filter((p) => hasLanded(drag, lot(p), p.itemId))).toEqual([
      at('bakery', SHOP.x, SHOP.y),
      at('bookshop', BAKERY.x, BAKERY.y),
    ]);
    expect(hasLanded(null, lot(BAKERY), 'bakery')).toBe(false);
    expect(hasLanded(hold(BAKERY), lot(BAKERY), 'bakery')).toBe(false);
  });
});
