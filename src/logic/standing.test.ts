import type { ItemId } from '../data/sets/types';
import type { Placed } from '../state/gameLogic';
import { objectKey, standingIn, type ShownTown } from './standing';

const at = (itemId: ItemId, x: number, y: number): Placed => ({ itemId, x, y });

const STREET = at('cobblestone-street', 0, 1);
const BAKERY = at('bakery', 0, 0);
const TOWER = at('clock-tower', 1, 2);
const KIOSK = at('flower-kiosk', 2, 2);
const TOWN = [STREET, BAKERY];

/** Shows these towns one after another, and says which objects of the last one spring up. */
function springUp(...towns: { placed: Placed[]; cityId?: string; coming?: boolean }[]): Placed[] {
  let last: ShownTown | null = null;
  for (const { placed, cityId = 'home', coming = false } of towns) {
    last = { cityId, coming, standing: standingIn(placed, cityId, last) };
  }
  return towns[towns.length - 1].placed.filter((p) => !last!.standing.has(objectKey(p)));
}

describe('what springs up on the map', () => {
  it('is nothing when a city opens', () => {
    expect(springUp({ placed: TOWN })).toEqual([]);
    expect(springUp({ placed: TOWN }, { placed: [BAKERY, TOWER], cityId: 'other' })).toEqual([]);
    // Built here before the switch, but there all along on the way back.
    expect(springUp({ placed: TOWN }, { placed: [...TOWN, TOWER] }, { placed: [KIOSK], cityId: 'other' }, { placed: [...TOWN, TOWER] })).toEqual([]);
  });

  it('is nothing when a town arrives after its lawn', () => {
    expect(springUp({ placed: [], coming: true }, { placed: TOWN })).toEqual([]);
    expect(springUp({ placed: [], coming: true }, { placed: TOWN }, { placed: [...TOWN, TOWER] })).toEqual([TOWER]);
  });

  it('is the first building of an empty town', () => {
    expect(springUp({ placed: [] }, { placed: [BAKERY] })).toEqual([BAKERY]);
  });

  it('is what was built since, also when the canvas never drew the town in between', () => {
    expect(springUp({ placed: TOWN }, { placed: [...TOWN, TOWER] }, { placed: [...TOWN, TOWER, KIOSK] })).toEqual([TOWER, KIOSK]);
  });

  it('is what was moved, or put away and built again', () => {
    const moved = at('bakery', 4, 4);
    expect(springUp({ placed: TOWN }, { placed: [STREET, moved] })).toEqual([moved]);
    expect(springUp({ placed: TOWN }, { placed: [STREET] }, { placed: TOWN })).toEqual([BAKERY]);
  });

  it('is not what only changes places in the list', () => {
    expect(springUp({ placed: TOWN }, { placed: [TOWER, ...TOWN].reverse() })).toEqual([TOWER]);
  });
});
