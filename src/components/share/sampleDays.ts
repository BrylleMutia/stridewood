import type { ItemId } from '../../data/sets/types';
import type { Day } from '../../logic/dayPicture';
import { START_BOUNDS, type Placed } from '../../state/gameLogic';

/** Days for the UI components page and the tests: the picture at its fullest, emptiest and widest. */

const row = (itemId: ItemId, from: number, to: number, at: (i: number) => [x: number, y: number]): Placed[] =>
  Array.from({ length: to - from + 1 }, (_, i) => {
    const [x, y] = at(from + i);
    return { itemId, x, y };
  });

const FULL_TOWN: Placed[] = [
  { itemId: 'ferris-wheel', x: 1, y: 1 },
  { itemId: 'harbor-lighthouse', x: 4, y: 1 },
  { itemId: 'cargo-crane', x: 5, y: 3 },
  { itemId: 'boathouse', x: 4, y: 4 },
  { itemId: 'noodle-stand', x: 1, y: 5 },
  { itemId: 'neon-lamp', x: 3, y: 5 },
  { itemId: 'grand-theater', x: 9, y: 1 },
  { itemId: 'clock-tower', x: 13, y: 2 },
  { itemId: 'bookshop', x: 9, y: 4 },
  { itemId: 'bakery', x: 12, y: 5 },
  { itemId: 'brick-townhouse', x: 14, y: 4 },
  { itemId: 'lamp-post', x: 11, y: 5 },
  { itemId: 'great-cherry-tree', x: 1, y: 9 },
  { itemId: 'garden-pagoda', x: 5, y: 9 },
  { itemId: 'koi-pond', x: 1, y: 13 },
  { itemId: 'tea-hut', x: 4, y: 11 },
  { itemId: 'stone-lantern', x: 5, y: 12 },
  { itemId: 'bamboo-grove', x: 4, y: 14 },
  { itemId: 'fountain-plaza', x: 9, y: 9 },
  // The kiosk stands in the café's notch: they only overlap correctly when drawn piece by piece.
  { itemId: 'corner-cafe', x: 12, y: 9 },
  { itemId: 'flower-kiosk', x: 13, y: 10 },
  { itemId: 'park-bench', x: 11, y: 12 },
  { itemId: 'lamp-post', x: 12, y: 12 },
  { itemId: 'brick-townhouse', x: 14, y: 12 },
  ...row('cobblestone-street', 0, 15, (i) => [i, 7]),
  ...row('cobblestone-street', 0, 6, (i) => [7, i]),
  ...row('cobblestone-street', 8, 15, (i) => [7, i]),
  ...row('stepping-stones', 1, 3, (i) => [i, 12]),
  ...row('boardwalk-planks', 1, 3, (i) => [i, 6]),
  ...row('brick-sidewalk', 8, 13, (i) => [i, 11]),
  ...row('brick-sidewalk', 8, 13, (i) => [i, 6]),
];

const FIRST_TOWN: Placed[] = [
  { itemId: 'bakery', x: 7, y: 6 },
  { itemId: 'lamp-post', x: 9, y: 8 },
  { itemId: 'pocket-lawn', x: 6, y: 8 },
  ...row('cobblestone-street', 4, 11, (i) => [i, 7]),
];

export const SAMPLE_DAYS: Record<'full' | 'first' | 'empty' | 'wide', Day> = {
  full: { town: 'Maya’s Town', steps: 10_432, streak: 5, placed: FULL_TOWN, bounds: START_BOUNDS },
  first: { town: 'Maya’s Town', steps: 6018, streak: 1, placed: FIRST_TOWN, bounds: START_BOUNDS },
  empty: { town: '森の町 🌲', steps: 1000, streak: 2, placed: [], bounds: START_BOUNDS },
  // Land bought on every side, buildings in its far corners, and the longest texts.
  wide: {
    town: 'WWWWWWWWWWWWWWWWWWWWWWWW',
    steps: 100_000,
    streak: 1234,
    placed: [
      ...FULL_TOWN,
      { itemId: 'grand-theater', x: -5, y: -5 },
      { itemId: 'harbor-lighthouse', x: 20, y: -5 },
      { itemId: 'great-cherry-tree', x: -5, y: 18 },
      { itemId: 'garden-pagoda', x: 20, y: 20 },
    ],
    bounds: { x: -5, y: -5, w: 26, h: 26 },
  },
};
