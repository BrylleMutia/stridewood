import { ALL_ITEMS } from '../data/items';
import type { ItemId } from '../data/sets/types';
import { boundsOf, initialData, START_BOUNDS, type CitySide, type GameData, type Placed } from '../state/gameLogic';
import { hintText, IDLE, next, shown, START, toastText, type BuildEvent, type BuildState, type Mode, type Todo } from './buildMode';

const AT = { x: 100, y: 200 };
const lot = (x: number, y: number) => ({ x, y });
const at = (itemId: ItemId, x: number, y: number): Placed => ({ itemId, x, y });
const tap = (x: number, y: number): BuildEvent => ({ type: 'tap', lot: lot(x, y), at: AT });
const OFF_LAWN: BuildEvent = { type: 'tap', lot: null, at: AT };

const picked = (itemId: ItemId, start?: [number, number], end?: [number, number]): Mode => ({
  kind: 'picked',
  itemId,
  ...(start && { at: lot(...start) }),
  ...(end && { end: lot(...end) }),
});
const selected = (x: number, y: number, itemId: ItemId = 'bakery'): Mode => ({ kind: 'selected', itemId, x, y });
const moving = (x: number, y: number, itemId: ItemId = 'bakery'): Mode => ({ kind: 'moving', itemId, x, y });
const marking = (x: number, y: number, end?: [number, number], itemId: ItemId = 'cobblestone-street'): Mode => ({
  kind: 'marking',
  itemId,
  x,
  y,
  ...(end && { end: lot(...end) }),
});
const expanding = (side: CitySide | null = null, lawn = START_BOUNDS): Mode => ({ kind: 'expanding', side, lawn });
const iso = (mode: Mode): BuildState => ({ mode, view: 'iso' });
const top = (mode: Mode): BuildState => ({ mode, view: 'top' });

/** A town with these copies owned (tiles for a path) and these objects standing. */
const town = (cards: Partial<Record<ItemId, number>>, city: Placed[] = []): GameData => ({
  ...initialData(),
  collection: Object.fromEntries(Object.entries(cards).map(([id, count]) => [id, { count, foil: 0 }])),
  city,
});

/** What there is to do, in order, one short line each. */
const inWords = (t: Todo): string => {
  const list = (lots: { x: number; y: number }[]) => lots.map(({ x, y }) => `${x},${y}`).join(' ');
  switch (t.do) {
    case 'place':
      return `place ${t.itemId} ${list(t.lots)}`;
    case 'welcome':
      return `welcome ${t.homes.join(' ')}`;
    case 'move':
      return `move ${list([t.from])} to ${list([t.to])}`;
    case 'putAway':
      return `put away ${list(t.lots)}`;
    case 'vibrate':
      return `vibrate ${t.kind}`;
    case 'playTiles':
      return `play ${t.count} tiles`;
    case 'say':
      return `say ${hintText(t.hint)}`;
    case 'toast':
      return `toast ${Object.values(toastText(t.toast)).filter(Boolean).join(' | ')}`;
    case 'zoomToBuild':
      return `zoom to ${list([t.at])}`;
    default:
      return t.do;
  }
};
const expectState = (state: BuildState, s: GameData, event: BuildEvent, after: BuildState, ...todo: string[]) => {
  const before = JSON.stringify(s);
  const decision = next(state, s, event);
  expect({ state: decision.state, todo: decision.todo.map(inWords) }).toEqual({ state: after, todo });
  // It only decides.
  expect(JSON.stringify(s)).toBe(before);
};
/** For everything that leaves the view alone. */
const expectNext = (mode: Mode, s: GameData, event: BuildEvent, after: Mode, ...todo: string[]) => {
  expectState(iso(mode), s, event, iso(after), ...todo);
  expectState(top(mode), s, event, top(after), ...todo);
};

const FITS = 'say Tap again to build, or hold to move';
const NO_FIT = 'say Doesn’t fit here. Tap another lot';
const NO_ROOM = 'toast Doesn’t fit here | Bakery needs 2×1 of free lawn from that lot.';
const NO_PATH = 'Add a path next to it and beavers move in';
const STREET = 'cobblestone-street';

describe('with nothing picked', () => {
  const s = town({ bakery: 1 }, [at('bakery', 2, 3)]);

  it('a tap on any lot of a building selects all of it', () => {
    expectNext(IDLE, s, tap(3, 3), selected(2, 3), 'vibrate tick');
  });

  it('a tap on an empty lot does nothing', () => expectNext(IDLE, s, tap(8, 8), IDLE));
});

describe('a picked building', () => {
  const s = town({ bakery: 1, 'lamp-post': 1 }, [at('lamp-post', 6, 6)]);

  it('gets a ghost on the first tap, with the camera', () => {
    expectNext(picked('bakery'), s, tap(2, 3), picked('bakery', [2, 3]), 'zoom to 100,200', 'vibrate tick', FITS);
  });

  it('moves its ghost on a tap elsewhere, without the camera', () => {
    expectNext(picked('bakery', [2, 3]), s, tap(8, 8), picked('bakery', [8, 8]), 'vibrate tick', FITS);
    expectNext(picked('bakery', [2, 3]), s, tap(5, 6), picked('bakery', [5, 6]), 'vibrate warning', NO_FIT);
  });

  it('drops with its ghost anywhere, and is still a ghost', () => {
    const drop = (x: number, y: number): BuildEvent => ({ type: 'drop', lot: lot(x, y) });
    expectNext(picked('bakery', [2, 3]), s, drop(8, 8), picked('bakery', [8, 8]), 'vibrate tick', FITS);
    expectNext(picked('bakery', [2, 3]), s, drop(6, 6), picked('bakery', [6, 6]), 'vibrate warning', NO_FIT);
  });

  it.each([
    ['a second tap', tap(2, 3)],
    ['✓', { type: 'confirm' }],
  ] as const)('is built by %s, and put down after its last copy', (_, event) => {
    const caused = ['place bakery 2,3', 'endFirstHint', 'vibrate medium', 'playBuild', `toast Bakery built | ${NO_PATH}`];
    expectNext(picked('bakery', [2, 3]), s, event, IDLE, ...caused);
    expectNext(picked('bakery', [2, 3]), town({ bakery: 2 }), event, picked('bakery'), ...caused);
  });

  it('names the city it was built in, for Undo', () => {
    const { todo } = next(iso(picked('bakery', [2, 3])), { ...s, activeCityId: 'two' }, { type: 'confirm' });
    const built = { cityId: 'two', itemId: 'bakery', lots: [lot(2, 3)] };
    expect(todo.at(-1)).toEqual({ do: 'toast', toast: { about: 'built', built, short: 0, movedIn: 0, needsPath: true } });
  });

  it('says why it can’t be built, before it selects what stands there', () => {
    expectNext(picked('bakery', [6, 6]), s, tap(6, 6), picked('bakery', [6, 6]), 'vibrate warning', NO_ROOM);
    expectNext(picked('bakery', [15, 3]), s, { type: 'confirm' }, picked('bakery', [15, 3]), 'vibrate warning', NO_ROOM);
  });

  it('only vibrates when its last copy is gone', () => {
    expectNext(picked('bakery', [2, 3]), town({}), tap(2, 3), picked('bakery', [2, 3]), 'vibrate warning');
  });

  it('gives way to an object that is tapped', () => {
    expectNext(picked('bakery'), s, tap(6, 6), selected(6, 6, 'lamp-post'), 'vibrate tick');
    expectNext(picked('bakery', [2, 3]), s, tap(6, 6), selected(6, 6, 'lamp-post'), 'vibrate tick');
  });
});

describe('a picked path', () => {
  const s = town({ [STREET]: 4, 'lamp-post': 1 }, [at('lamp-post', 3, 1)]);
  const started = 'say Tap again for one tile, or tap where the path ends';

  it('starts a line, without the camera', () => {
    expectNext(picked(STREET), s, tap(1, 1), picked(STREET, [1, 1]), 'vibrate tick', started);
  });

  it('starts on no object: that is selected', () => {
    expectNext(picked(STREET), s, tap(3, 1), selected(3, 1, 'lamp-post'), 'vibrate tick');
    expectNext(picked(STREET, [1, 5], [4, 5]), s, tap(3, 1), selected(3, 1, 'lamp-post'), 'vibrate tick');
  });

  it('may end on an object', () => {
    expectNext(picked(STREET, [1, 1]), s, tap(3, 1), picked(STREET, [1, 1], [3, 1]), 'vibrate tick', 'say Tap the path to build 2 tiles');
  });

  it.each([
    ['a second tap on its start', tap(1, 1)],
    ['✓', { type: 'confirm' }],
  ] as const)('builds one tile on %s, without a toast', (_, event) => {
    expectNext(picked(STREET, [1, 1]), s, event, picked(STREET), `place ${STREET} 1,1`, 'endFirstHint', 'play 1 tiles', 'vibrate light');
  });

  it.each([
    ['a tap on the line, on its object too', tap(3, 1)],
    ['✓', { type: 'confirm' }],
  ] as const)('builds the free lots of its line on %s', (_, event) => {
    expectNext(
      picked(STREET, [1, 1], [4, 1]),
      s,
      event,
      picked(STREET),
      `place ${STREET} 1,1 2,1 4,1`,
      'endFirstHint',
      'play 3 tiles',
      'vibrate medium',
      'toast 3 Cobblestone Street tiles built',
    );
  });

  it('starts over beside a finished line', () => {
    expectNext(picked(STREET, [1, 1], [4, 1]), s, tap(8, 8), picked(STREET, [8, 8]), 'vibrate tick', started);
  });

  it('counts the lots left empty, and is put down after its last tile', () => {
    const line = picked(STREET, [1, 5], [4, 5]);
    const after = (tiles: number) => next(iso(line), town({ [STREET]: tiles }), { type: 'confirm' });
    expect(after(2).state.mode).toEqual(IDLE);
    expect(inWords(after(2).todo.at(-1)!)).toBe('toast 2 Cobblestone Street tiles built | Out of tiles: 2 lots left empty');
    expect(inWords(after(3).todo.at(-1)!)).toBe('toast 3 Cobblestone Street tiles built | Out of tiles: 1 lot left empty');
    expect(inWords(after(1).todo.at(-1)!)).toBe('toast Cobblestone Street built | Out of tiles: 3 lots left empty');
  });

  it('only vibrates when no lot of the line can be built', () => {
    const full = town({ [STREET]: 2, 'lamp-post': 2 }, [at('lamp-post', 1, 1), at('lamp-post', 2, 1)]);
    const line = picked(STREET, [1, 1], [2, 1]);
    expectNext(picked(STREET, [1, 1]), full, tap(2, 1), line, 'vibrate warning', 'say Every lot on this line is taken. Tap another lot');
    expectNext(line, full, tap(2, 1), line, 'vibrate warning');
  });
});

describe('a selected building', () => {
  const s = town({ bakery: 1, 'lamp-post': 1 }, [at('bakery', 2, 3), at('lamp-post', 6, 6)]);

  it('gives way to the next one tapped, or to an empty lot', () => {
    expectNext(selected(2, 3), s, tap(6, 6), selected(6, 6, 'lamp-post'), 'vibrate tick');
    expectNext(selected(2, 3), s, tap(8, 8), IDLE);
  });

  it('is put away', () => {
    expectNext(selected(2, 3), s, { type: 'putAway' }, IDLE, 'put away 2,3', 'vibrate light', 'closeUndo');
    expectNext(selected(9, 9), s, { type: 'putAway' }, IDLE);
  });

  it('starts moving', () => expectNext(selected(2, 3), s, { type: 'move' }, moving(2, 3)));
});

describe('moving a building', () => {
  const s = town({ bakery: 1, bookshop: 1, 'lamp-post': 1 }, [at('bakery', 2, 3), at('bookshop', 9, 9), at('lamp-post', 6, 6)]);

  it('puts it on the lot tapped, its own old lots too, and keeps it selected', () => {
    expectNext(moving(2, 3), s, tap(3, 3), selected(3, 3), 'move 2,3 to 3,3', 'vibrate medium', 'closeUndo');
  });

  it('swaps it with one of the same size', () => {
    expectNext(moving(2, 3), s, tap(9, 9), selected(9, 9), 'move 2,3 to 9,9', 'vibrate medium', 'closeUndo');
  });

  it('says why it doesn’t fit, and goes on', () => {
    expectNext(moving(2, 3), s, tap(6, 6), moving(2, 3), 'vibrate warning', NO_ROOM);
    // A single lot is just taken.
    expectNext(moving(6, 6, 'lamp-post'), s, tap(2, 3), moving(6, 6, 'lamp-post'), 'vibrate warning', 'toast Doesn’t fit here | That lot is taken.');
  });

  it('stops on its own lot or Cancel move', () => {
    expectNext(moving(2, 3), s, tap(2, 3), selected(2, 3));
    expectNext(moving(2, 3), s, { type: 'cancelMove' }, selected(2, 3));
  });

});

describe('putting away a line of tiles', () => {
  const SIDEWALK = 'brick-sidewalk';
  const PLANKS = 'boardwalk-planks';
  // Row 1 holds tiles of three types, a lamp post on 3, a bakery on 5 and 6, and nothing on 7.
  const row = [at(STREET, 1, 1), at(SIDEWALK, 2, 1), at('lamp-post', 3, 1), at(PLANKS, 4, 1), at('bakery', 5, 1), at(STREET, 8, 1)];
  const cards = { [STREET]: 4, [SIDEWALK]: 1, [PLANKS]: 1, 'lamp-post': 1, bakery: 1 };
  const s: GameData = { ...town(cards, [...row, at(STREET, 1, 4)]), activeCityId: 'one' };
  const putAway: BuildEvent = { type: 'putAway' };
  const say = (n: number) => `say Tap the line to put away ${n === 1 ? '1 tile' : `${n} tiles`}`;

  it('starts on a path tile only', () => {
    expectNext(selected(1, 1, STREET), s, { type: 'markLine' }, marking(1, 1), 'say Tap where the line ends');
    expectNext(selected(3, 1, 'lamp-post'), s, { type: 'markLine' }, selected(3, 1, 'lamp-post'));
    expectNext(selected(5, 1), s, { type: 'markLine' }, selected(5, 1));
  });

  it('marks the tiles up to the next lot tapped, and moves that end', () => {
    expectNext(marking(1, 1), s, tap(4, 1), marking(1, 1, [4, 1]), 'vibrate tick', say(3));
    expectNext(marking(1, 1, [4, 1]), s, tap(8, 1), marking(1, 1, [8, 1]), 'vibrate tick', say(4));
    expectNext(marking(1, 1, [4, 1]), s, tap(1, 4), marking(1, 1, [1, 4]), 'vibrate tick', say(2));
    expectNext(marking(1, 1), s, tap(1, 2), marking(1, 1, [1, 2]), 'vibrate tick', say(1));
  });

  it('may end on a building, and doesn’t select it', () => {
    expectNext(marking(1, 1), s, tap(5, 1), marking(1, 1, [5, 1]), 'vibrate tick', say(3));
  });

  it('follows the longer side of a diagonal', () => {
    expectNext(marking(1, 1), s, tap(4, 3), marking(1, 1, [4, 3]), 'vibrate tick', say(3));
    expect(shown(iso(marking(1, 1, [4, 3])), s).marked).toEqual([lot(1, 1), lot(2, 1), lot(4, 1)]);
  });

  it.each([
    ['its button', putAway],
    ['a tap on one of its tiles', tap(2, 1)],
    ['a tap on a building on it', tap(5, 1)],
    ['a tap on an empty lot on it', tap(7, 1)],
  ])('happens on %s, and leaves the rest standing', (_, event) => {
    expectNext(marking(1, 1, [8, 1]), s, event, IDLE, 'put away 1,1 2,1 4,1 8,1', 'vibrate medium', 'toast 4 tiles put away');
  });

  it('takes what stands there now', () => {
    const fewer = { ...s, city: s.city.filter((p) => p.x !== 2) };
    expect(shown(iso(marking(1, 1, [4, 1])), fewer).marked).toEqual([lot(1, 1), lot(4, 1)]);
    expectNext(marking(1, 1, [4, 1]), fewer, putAway, IDLE, 'put away 1,1 4,1', 'vibrate medium', 'toast 2 tiles put away');
    expectNext(marking(1, 1, [1, 2]), s, putAway, IDLE, 'put away 1,1', 'vibrate medium', 'toast 1 tile put away');
  });

  it('goes back to the tile on a tap on its start, or Cancel', () => {
    for (const mode of [marking(1, 1), marking(1, 1, [4, 1])]) {
      expectNext(mode, s, tap(1, 1), selected(1, 1, STREET));
      expectNext(mode, s, { type: 'cancelLine' }, selected(1, 1, STREET));
    }
  });

  it('ends with the tile it started on', () => {
    const gone = { ...s, city: s.city.slice(1) };
    for (const now of [gone, { ...gone, city: [...gone.city, at(SIDEWALK, 1, 1)] }]) {
      expectNext(marking(1, 1, [4, 1]), now, { type: 'townChanged' }, IDLE);
      expectNext(marking(1, 1, [4, 1]), now, putAway, IDLE);
      expect(shown(iso(marking(1, 1, [4, 1])), now)).toEqual(shown(START, now));
    }
  });

  it('ends when its start is dragged or swapped away, and not for anything else', () => {
    const drag = (from: [number, number], to: [number, number]): BuildEvent => ({ type: 'drag', from: lot(...from), to: lot(...to) });
    const moved = ['vibrate medium', 'closeUndo'];
    expectNext(marking(1, 1, [4, 1]), s, drag([1, 1], [9, 9]), selected(9, 9, STREET), 'move 1,1 to 9,9', ...moved);
    expectNext(marking(1, 1, [4, 1]), s, drag([3, 1], [1, 1]), selected(3, 1, STREET), 'move 3,1 to 1,1', ...moved);
    expectNext(marking(1, 1, [4, 1]), s, drag([3, 1], [9, 9]), marking(1, 1, [4, 1]), 'move 3,1 to 9,9', ...moved);
  });

  describe('and Undo', () => {
    const taken = { cityId: 'one', tiles: [at(STREET, 1, 1), at(SIDEWALK, 2, 1), at(PLANKS, 4, 1), at(STREET, 8, 1)] };
    const putBack: BuildEvent = { type: 'putBack', taken };
    const rest = { ...s, city: s.city.filter((p) => p.y !== 1 || p.itemId === 'lamp-post' || p.itemId === 'bakery') };

    it('gets every tile with its type', () => {
      const { todo } = next(iso(marking(1, 1, [8, 1])), s, putAway);
      expect(todo.at(-1)).toEqual({ do: 'toast', toast: { about: 'putAway', taken } });
    });

    it('puts each back with its type, and leaves the mode alone', () => {
      const todo = [`place ${STREET} 1,1 8,1`, `place ${SIDEWALK} 2,1`, `place ${PLANKS} 4,1`, 'vibrate light'];
      for (const mode of [IDLE, picked(STREET, [9, 9]), selected(5, 1), marking(1, 4)]) expectNext(mode, rest, putBack, mode, ...todo);
    });

    it('skips lots taken since, and tiles without a free copy', () => {
      const changed = { ...rest, city: [...rest.city, at('park-bench', 1, 1)], placedElsewhere: { [SIDEWALK]: 1 } };
      expectNext(IDLE, changed, putBack, IDLE, `place ${STREET} 8,1`, `place ${PLANKS} 4,1`, 'vibrate light');
      expectNext(IDLE, s, putBack, IDLE);
    });

    it('does nothing in another city', () => expectNext(IDLE, { ...rest, activeCityId: 'two' }, putBack, IDLE));
  });
});

describe('when the selected or moving building is gone', () => {
  const gone = town({ bakery: 1, bookshop: 1 }, [at('bookshop', 9, 9)]);
  const replaced = town({ bakery: 1, bookshop: 1 }, [at('bookshop', 2, 3)]);

  it.each([
    ['the selection', selected(2, 3)],
    ['Move', moving(2, 3)],
  ])('%s ends, and the next tap works as usual', (_, mode) => {
    for (const s of [gone, replaced]) {
      expectNext(mode, s, { type: 'townChanged' }, IDLE);
      expect(shown(iso(mode), s)).toEqual(shown(START, s));
      expectNext(mode, s, tap(5, 5), IDLE);
    }
    expectNext(mode, gone, tap(9, 9), selected(9, 9, 'bookshop'), 'vibrate tick');
  });

  it('nothing else ends when the town changes', () => {
    const still = town({ bakery: 2 }, [at('bakery', 2, 3)]);
    for (const mode of [selected(2, 3), moving(2, 3), expanding('east')]) expectNext(mode, still, { type: 'townChanged' }, mode);
    for (const mode of [picked('bakery'), picked('bakery', [2, 3])]) expectNext(mode, gone, { type: 'townChanged' }, mode);
  });
});

describe('dragging in the top view', () => {
  const s = town({ bakery: 1, bookshop: 1, 'lamp-post': 1 }, [at('bakery', 2, 3), at('bookshop', 9, 9), at('lamp-post', 6, 6)]);
  const drag = (from: [number, number], to: [number, number]): BuildEvent => ({ type: 'drag', from: lot(...from), to: lot(...to) });

  it.each([
    ['keeps the dragged building selected', selected(2, 3), selected(4, 4)],
    ['leaves another selection alone', selected(6, 6, 'lamp-post'), selected(6, 6, 'lamp-post')],
    ['leaves nothing selected', IDLE, IDLE],
    ['leaves a picked card alone', picked(STREET, [1, 1]), picked(STREET, [1, 1])],
    ['ends Move, like a tap', moving(2, 3), selected(4, 4)],
    ['leaves another Move alone', moving(6, 6, 'lamp-post'), moving(6, 6, 'lamp-post')],
  ])('%s', (_, mode, after) => {
    expectNext(mode, s, drag([2, 3], [4, 4]), after, 'move 2,3 to 4,4', 'vibrate medium', 'closeUndo');
  });

  it('says why a drop doesn’t fit, and changes nothing', () => {
    expectNext(selected(2, 3), s, drag([2, 3], [6, 6]), selected(2, 3), 'vibrate warning', NO_ROOM);
    expectNext(IDLE, s, drag([12, 12], [6, 6]), IDLE, 'vibrate warning');
  });

  it.each([
    ['the selection', selected(9, 9, 'bookshop'), selected(2, 3, 'bookshop')],
    ['Move', moving(9, 9, 'bookshop'), moving(2, 3, 'bookshop')],
  ])('%s goes along with a building that is swapped away', (_, mode, after) => {
    expectNext(mode, s, drag([2, 3], [9, 9]), after, 'move 2,3 to 9,9', 'vibrate medium', 'closeUndo');
  });
});

describe('beavers moving in', () => {
  const cards = { bakery: 2, 'flower-kiosk': 1, 'lamp-post': 1, [STREET]: 9 };
  const byStreet = town(cards, [at(STREET, 2, 4)]);
  const confirm: BuildEvent = { type: 'confirm' };
  const toasts = (mode: Mode, s: GameData) =>
    next(iso(mode), s, confirm).todo.filter((t) => t.do === 'toast' || t.do === 'welcome').map(inWords);

  it('is announced to the map before the building is placed', () => {
    expect(next(iso(picked('bakery', [2, 3])), byStreet, confirm).todo.slice(0, 2).map(inWords)).toEqual(['welcome bakery:2,3', 'place bakery 2,3']);
  });

  it('is said in the toast, for one and for more', () => {
    expect(toasts(picked('bakery', [2, 3]), byStreet)).toEqual(['welcome bakery:2,3', 'toast Bakery built | 2 beavers moved in']);
    expect(toasts(picked('flower-kiosk', [2, 3]), byStreet)).toEqual(['welcome flower-kiosk:2,3', 'toast Flower Kiosk built | 1 beaver moved in']);
  });

  it('needs a path, except for props, where nobody lives', () => {
    expect(toasts(picked('bakery', [8, 8]), byStreet)).toEqual([`toast Bakery built | ${NO_PATH}`]);
    expect(toasts(picked('lamp-post', [2, 3]), byStreet)).toEqual(['toast Lamp Post built']);
    expect(toasts(picked('lamp-post', [8, 8]), byStreet)).toEqual(['toast Lamp Post built']);
  });

  it('comes with a path too, even with a single tile', () => {
    const s = town(cards, [at('bakery', 2, 3), at('flower-kiosk', 5, 3)]);
    expect(toasts(picked(STREET, [2, 4], [6, 4]), s)).toEqual([
      'welcome bakery:2,3 flower-kiosk:5,3',
      'toast 5 Cobblestone Street tiles built | 3 beavers moved in',
    ]);
    expect(toasts(picked(STREET, [5, 4]), s)).toEqual(['welcome flower-kiosk:5,3', 'toast Cobblestone Street built | 1 beaver moved in']);
    expect(toasts(picked(STREET, [2, 4], [6, 4]), { ...s, collection: { [STREET]: { count: 2, foil: 0 } } })).toEqual([
      'welcome bakery:2,3',
      'toast 2 Cobblestone Street tiles built | 2 beavers moved in. Out of tiles: 3 lots left empty',
    ]);
  });

  it('comes with a move to a path, without a toast', () => {
    const s = town(cards, [at('bakery', 8, 8), at(STREET, 2, 4)]);
    const drag: BuildEvent = { type: 'drag', from: lot(8, 8), to: lot(2, 3) };
    expectNext(IDLE, s, drag, IDLE, 'welcome bakery:2,3', 'move 8,8 to 2,3', 'vibrate medium', 'closeUndo');
    // It had its beavers already.
    const home = town(cards, [at('bakery', 1, 3), at(STREET, 2, 4)]);
    expectNext(IDLE, home, { ...drag, from: lot(1, 3) }, IDLE, 'move 1,3 to 2,3', 'vibrate medium', 'closeUndo');
  });
});

describe('Undo', () => {
  const built = { cityId: 'one', itemId: STREET, lots: [lot(1, 1), lot(2, 1)] } as const;
  const undo: BuildEvent = { type: 'undo', built: { ...built, lots: [...built.lots] } };
  const s = { ...town({ [STREET]: 2, 'lamp-post': 1 }, [at(STREET, 1, 1), at(STREET, 2, 1), at('lamp-post', 6, 6)]), activeCityId: 'one' };

  it.each([
    ['nothing', IDLE],
    ['a ghost', picked(STREET, [8, 8])],
    ['another selection', selected(6, 6, 'lamp-post')],
    ['another Move', moving(6, 6, 'lamp-post')],
  ])('takes back what was built and leaves %s alone', (_, mode) => {
    expectNext(mode, s, undo, mode, 'put away 1,1 2,1', 'vibrate light');
  });

  it.each([
    ['the selection', selected(2, 1, STREET)],
    ['Move', moving(2, 1, STREET)],
  ])('ends %s when it takes back that very one', (_, mode) => {
    expectNext(mode, s, undo, IDLE, 'put away 1,1 2,1', 'vibrate light');
  });

  it('takes back what still stands there, in that city only', () => {
    expectNext(IDLE, { ...s, city: [at(STREET, 2, 1)] }, undo, IDLE, 'put away 2,1', 'vibrate light');
    expectNext(IDLE, { ...s, city: [] }, undo, IDLE);
    expectNext(IDLE, { ...s, activeCityId: 'two' }, undo, IDLE);
  });
});

describe('what happens in every mode', () => {
  const s = town({ bakery: 2, bookshop: 1, [STREET]: 4 }, [at('bakery', 2, 3), at(STREET, 1, 9)]);
  const modes: [string, Mode, Mode][] = [
    // Without its ghost.
    ['nothing', IDLE, IDLE],
    ['a card', picked('bakery'), picked('bakery')],
    ['a ghost', picked('bakery', [6, 6]), picked('bakery')],
    ['a path line', picked(STREET, [1, 1], [4, 1]), picked(STREET)],
    ['a selection', selected(2, 3), selected(2, 3)],
    ['Move', moving(2, 3), moving(2, 3)],
    ['a marked line', marking(1, 9, [4, 9]), selected(1, 9, STREET)],
  ];

  it.each(modes)('%s', (_, mode, bare) => {
    expectNext(mode, s, { type: 'removeGhost' }, mode.kind === 'picked' ? bare : mode);
    expectNext(mode, s, { type: 'leave' }, bare);
    expectNext(mode, s, { type: 'return' }, mode);
    expectNext(mode, s, { type: 'putDown' }, IDLE);
    expectNext(mode, s, OFF_LAWN, IDLE);
    expectNext(mode, s, { type: 'city' }, IDLE, 'closeUndo');
    expectNext(mode, s, { type: 'card', itemId: 'bookshop' }, picked('bookshop'));
    expectNext(mode, s, { type: 'arrive', itemId: 'bookshop' }, picked('bookshop'));
    expectNext(mode, s, { type: 'arrive', itemId: 'fountain-plaza' }, mode);
  });

  it.each(modes)('%s ignores the buttons it doesn’t show', (_, mode) => {
    const ignored: BuildEvent['type'][] = [];
    if (mode.kind !== 'picked') ignored.push('drop');
    if (mode.kind !== 'picked' || !mode.at) ignored.push('confirm');
    if (mode.kind !== 'selected') ignored.push('move', 'markLine');
    if (mode.kind !== 'selected' && mode.kind !== 'marking') ignored.push('putAway');
    if (mode.kind !== 'moving') ignored.push('cancelMove');
    if (mode.kind !== 'marking') ignored.push('cancelLine');
    for (const type of ignored) expectNext(mode, s, { type, lot: lot(8, 8) } as BuildEvent, mode);
  });

  it('a line without an end can’t be put away', () => expectNext(marking(1, 9), s, { type: 'putAway' }, marking(1, 9)));

  it('a second tap on a card puts it down, with its ghost', () => {
    expectNext(picked('bakery'), s, { type: 'card', itemId: 'bakery' }, IDLE);
    expectNext(picked('bakery', [6, 6]), s, { type: 'card', itemId: 'bakery' }, IDLE);
  });

  it('returning puts down a card without free copies', () => {
    expectNext(picked('bakery'), town({ bakery: 1 }, [at('bakery', 2, 3)]), { type: 'return' }, IDLE);
  });
});

describe('buying land', () => {
  const s = town({ bakery: 2 }, [at('bakery', 2, 3)]);
  const modes: [string, Mode][] = [
    ['nothing', IDLE],
    ['a card', picked('bakery')],
    ['a ghost', picked('bakery', [6, 6])],
    ['a selection', selected(2, 3)],
    ['Move', moving(2, 3)],
    ['another side', expanding('north')],
  ];

  it.each(modes)('starts in the 3D view and drops %s', (_, mode) => {
    for (const state of [iso(mode), top(mode)]) expectState(state, s, { type: 'expand' }, iso(expanding()), 'recenter', 'prepareExpand');
  });

  it('takes the side tapped, and the next one', () => {
    expectNext(expanding(), s, { type: 'pickSide', side: 'east' }, expanding('east'), 'vibrate tick');
    expectNext(expanding('east'), s, { type: 'pickSide', side: 'north' }, expanding('north'), 'vibrate tick');
    expectNext(expanding('east'), s, { type: 'pickSide', side: null }, expanding('east'));
  });

  it.each<[string, BuildEvent, Mode, string[]]>([
    ['Cancel', { type: 'cancelExpand' }, IDLE, []],
    ['a card', { type: 'card', itemId: 'bakery' }, picked('bakery'), []],
    ['a pack’s building', { type: 'arrive', itemId: 'bakery' }, picked('bakery'), []],
    ['another city', { type: 'city' }, IDLE, ['closeUndo']],
    ['leaving the tab', { type: 'leave' }, IDLE, []],
    ['the land being bought', { type: 'bought' }, IDLE, ['vibrate success', 'playExpand', 'recenter']],
  ])('ends on %s', (_, event, after, todo) => expectNext(expanding('east'), s, event, after, ...todo));

  it.each<[string, BuildEvent]>([
    ['a tap on a building', tap(2, 3)],
    ['a tap off the lawn', OFF_LAWN],
    ['returning to the tab', { type: 'return' }],
    ['the ghost’s ✕', { type: 'removeGhost' }],
    ['a card without a free copy', { type: 'arrive', itemId: 'bookshop' }],
  ])('goes on after %s', (_, event) => expectNext(expanding('east'), s, event, expanding('east')));

  it('is over once the lawn has changed, whatever comes next', () => {
    const wider = { ...START_BOUNDS, w: START_BOUNDS.w + 5 };
    const grown = { ...s, activeCityId: 'one', cities: [{ id: 'one', name: null, position: 0, lots: 0, bounds: wider, expansions: 1 }] };
    expect(boundsOf(grown)).toBe(wider);
    expectNext(expanding('east'), grown, { type: 'pickSide', side: 'north' }, IDLE);
    expectNext(expanding('east'), grown, tap(2, 3), selected(2, 3), 'vibrate tick');
    expectNext(expanding('east', wider), grown, { type: 'pickSide', side: 'north' }, expanding('north', wider), 'vibrate tick');
    expect(shown(iso(expanding('east')), grown)).toEqual(shown(START, grown));
    expect(shown(iso(expanding('east', wider)), grown).expand).toEqual({ side: 'east' });
  });

  it.each(modes.slice(0, -1))('leaves %s alone when it isn’t open', (_, mode) => {
    expectNext(mode, s, { type: 'pickSide', side: 'east' }, mode);
    expectNext(mode, s, { type: 'cancelExpand' }, mode);
    // Cancelled while the server was selling it.
    expectNext(mode, s, { type: 'bought' }, mode, 'vibrate success', 'playExpand', 'recenter');
  });
});

describe('switching the view', () => {
  const s = town({ bakery: 2, [STREET]: 4 }, [at('bakery', 2, 3), at(STREET, 1, 9)]);

  it.each<[string, Mode, Mode]>([
    ['nothing', IDLE, IDLE],
    ['a card', picked('bakery'), picked('bakery')],
    ['a card without its ghost', picked('bakery', [6, 6]), picked('bakery')],
    ['a path without its line', picked(STREET, [1, 1], [4, 1]), picked(STREET)],
    ['a selection', selected(2, 3), selected(2, 3)],
    ['Move', moving(2, 3), moving(2, 3)],
    ['a tile without its line', marking(1, 9, [4, 9]), selected(1, 9, STREET)],
    ['nothing of buying land', expanding('east'), IDLE],
  ])('keeps %s', (_, mode, after) => {
    expectState(iso(mode), s, { type: 'switchView' }, top(after), 'vibrate medium');
    expectState(top(mode), s, { type: 'switchView' }, iso(after), 'vibrate medium');
  });
});

it('gives the same state back when nothing changed, so the screen isn’t drawn again', () => {
  const s = town({ bakery: 2 }, [at('bakery', 2, 3)]);
  for (const mode of [IDLE, picked('bakery'), selected(2, 3), moving(2, 3)]) {
    const state = iso(mode);
    for (const type of ['return', 'leave', 'cancelExpand'] as const) expect(next(state, s, { type }).state).toBe(state);
  }
});

describe('shown', () => {
  const NOTHING = { ghost: null, hint: null, lot: null, marked: null, card: null, expand: null, firstHint: false };
  const s = town({ bakery: 3, 'lamp-post': 1, [STREET]: 4 }, [at('bakery', 2, 3)]);
  const hintOf = (mode: Mode) => hintText(shown(iso(mode), s).hint!);

  it('nothing: room for the first-visit hint, or how to drag in the top view', () => {
    expect(shown(START, s)).toEqual({ ...NOTHING, firstHint: true });
    const { hint, ...rest } = shown(top(IDLE), s);
    expect(hintText(hint!)).toBe('Hold and drag to move · same-size buildings swap');
    expect({ ...rest, hint: null }).toEqual(NOTHING);
  });

  it('land for sale, and the side picked', () => {
    expect(shown(iso(expanding()), s)).toEqual({ ...NOTHING, expand: { side: null } });
    expect(shown(iso(expanding('east')), s)).toEqual({ ...NOTHING, expand: { side: 'east' } });
  });

  it('a card: its count, and Recycle with spares', () => {
    expect(shown(iso(picked('bakery')), s)).toEqual({
      ...NOTHING,
      hint: { about: 'card', itemId: 'bakery' },
      card: { itemId: 'bakery', left: 2, buttons: ['recycle'] },
    });
    expect(shown(iso(picked('lamp-post')), s).card).toEqual({ itemId: 'lamp-post', left: 1, buttons: [] });
  });

  it('a ghost, green or red as the town is now', () => {
    const mode = picked('bakery', [6, 6]);
    const ghost = { itemId: 'bakery', at: lot(6, 6), confirmLabel: 'Build Bakery here' };
    const lots = [lot(6, 6), lot(7, 6)];
    expect(shown(iso(mode), s).ghost).toEqual({ ...ghost, build: lots, missing: [] });
    expect(shown(iso(mode), { ...s, city: [at('lamp-post', 7, 6)] }).ghost).toEqual({ ...ghost, build: [], missing: lots });
  });

  it('a path’s line', () => {
    const { ghost, hint } = shown(iso(picked(STREET, [1, 1], [3, 1])), s);
    expect(ghost).toMatchObject({ at: lot(1, 1), build: [lot(1, 1), lot(2, 1), lot(3, 1)], confirmLabel: 'Build 3 Cobblestone Street tiles' });
    expect(hint).toMatchObject({ kind: 'path', line: true });
    expect(shown(iso(picked(STREET, [1, 1])), s).hint).toMatchObject({ kind: 'path', line: false });
  });

  it('a selection and Move, with their buttons', () => {
    const chosen = { ...NOTHING, lot: lot(2, 3) };
    expect(shown(iso(selected(2, 3)), s)).toEqual({ ...chosen, card: { itemId: 'bakery', buttons: ['move', 'putAway'] } });
    expect(shown(iso(moving(2, 3)), s)).toEqual({
      ...chosen,
      hint: { about: 'moving' },
      card: { itemId: 'bakery', buttons: ['cancelMove'] },
    });
  });

  it('a path tile and its line, with their buttons', () => {
    const paved = town({ [STREET]: 4 }, [at(STREET, 1, 1), at(STREET, 3, 1)]);
    const chosen = { ...NOTHING, lot: lot(1, 1) };
    const card = (...buttons: string[]) => ({ itemId: STREET, buttons });
    expect(shown(iso(selected(1, 1, STREET)), paved)).toEqual({ ...chosen, card: card('move', 'putAway', 'markLine') });
    expect(shown(iso(marking(1, 1)), paved)).toEqual({ ...chosen, hint: { about: 'line', tiles: null }, card: card('cancelLine') });
    expect(shown(iso(marking(1, 1, [3, 1])), paved)).toEqual({
      ...chosen,
      marked: [lot(1, 1), lot(3, 1)],
      hint: { about: 'line', tiles: 2 },
      card: card('putAwayLine', 'cancelLine'),
    });
  });

  it('says what to do', () => {
    expect(hintOf(picked('bakery'))).toBe('Tap the lawn to build · needs 2×1 free lots');
    expect(hintOf(picked('lamp-post'))).toBe('Tap an empty lot to build');
    expect(hintOf(picked(STREET))).toBe('Tap the lawn to build a path: its start, then its end');
    expect(hintOf(picked('bakery', [6, 6]))).toBe('Tap again to build, or hold to move');
    expect(hintOf(moving(2, 3))).toBe('Tap where it should go');
  });

  it.each(['corner-cafe', 'neon-diner', 'garden-shop'] as const)('counts the lots of an L shape: %s', (id) => {
    expect(hintOf(picked(id))).toBe('Tap the lawn to build · needs 3 free lots');
  });

  it('keeps an L shape’s size in the message when it doesn’t fit', () => {
    expect(toastText({ about: 'noRoom', itemId: 'corner-cafe' })).toEqual({
      title: 'Doesn’t fit here',
      description: 'Corner Café needs 3 lots of free lawn from that lot.',
    });
  });

  it('survives being compared as text, for every item', () => {
    for (const { id } of ALL_ITEMS) {
      const now = shown(iso(picked(id, [6, 6])), town({ [id]: 4 }));
      expect(JSON.parse(JSON.stringify(now))).toEqual(now);
    }
  });
});
