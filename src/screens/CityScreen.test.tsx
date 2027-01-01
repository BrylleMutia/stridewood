import React, { act } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';

import CityScreen from '../app/(tabs)/city';
import type { CityMap } from '../components/city/CityMap';
import type { ToastOptions } from '../components/ui/toast';
import { getItem } from '../data/items';
import type { ItemId } from '../data/sets/types';
import * as api from '../state/backend';
import { boundsOf, initialData, START_BOUNDS, type CitySide, type Placed } from '../state/gameLogic';
import type { ServerState } from '../state/serverState';
import { useGameStore } from '../state/useGameStore';

// What every tap and button in the City does (#366): the real screen, cards and store, with
// stand-ins for the map, sound, haptics, toasts and screen reader messages. Each action returns
// what it caused, in order. Some of it is odd: it's recorded as it is, not as it should be.

type MapProps = React.ComponentProps<typeof CityMap>;

/** What the last action caused, oldest first. */
const mockLog: string[] = [];
/** The options of the last toast shown under each id, for its Undo. */
const mockToasts: Record<string, ToastOptions> = {};
/** The tab: on screen or not, and the item a pack sent along. */
const mockTab: { focused: boolean; focus?: string } = { focused: true };
let mockMap: MapProps;

// Nothing moves here, so every animation is left out.
jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual('react-native');
  const builder: object = new Proxy({}, { get: () => () => builder });
  return {
    __esModule: true,
    default: { View },
    Easing: { cubic: 0, quad: 0, out: () => 0, inOut: () => 0 },
    FadeIn: builder,
    FadeInDown: builder,
    FadeOutDown: builder,
    LinearTransition: builder,
    useAnimatedStyle: () => ({}),
    useReducedMotion: () => false,
    useSharedValue: () => ({ set: () => {} }),
    withSpring: () => 0,
  };
});
jest.mock('../components/items/ItemPicture', () => ({ ItemPicture: () => null }));
// The beaver's face in the header.
jest.mock('@shopify/react-native-skia', () => ({ Group: () => null, Path: () => null }));
jest.mock('../components/effects/StillCanvas', () => ({ StillCanvas: () => null }));
jest.mock('../components/ui/Popover', () => ({
  Popover: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? children : null),
}));
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    router: {
      push: (to: string) => mockLog.push(`open ${to}`),
      navigate: (to: string) => mockLog.push(`open ${to}`),
      setParams: (params: { focus?: string }) => Object.assign(mockTab, params),
    },
    useIsFocused: () => mockTab.focused,
    useLocalSearchParams: () => ({ focus: mockTab.focus }),
    useFocusEffect: (effect: () => () => void) => {
      const { focused } = mockTab;
      useEffect(() => (focused ? effect() : undefined), [focused, effect]);
    },
  };
});
jest.mock('../components/city/CityMap', () => ({
  CityMap: ({ ref, ...props }: MapProps & { ref: React.Ref<unknown> }) => {
    const { useImperativeHandle } = jest.requireActual('react');
    mockMap = props;
    useImperativeHandle(ref, () => ({
      zoomBy: (factor: number) => mockLog.push(factor > 1 ? 'camera in' : 'camera out'),
      recenter: () => mockLog.push('camera recenter'),
      zoomToBuild: (at: { x: number; y: number }) => mockLog.push(`camera to ${at.x},${at.y}`),
      welcome: (homes: string[]) => mockLog.push(`welcome ${homes.join(' ')}`),
    }));
    return null;
  },
}));
jest.mock('../components/ui/AnimatedCounter', () => ({ AnimatedCounter: () => null }));
jest.mock('../components/ui/WoodIcon', () => ({ WoodChip: () => null }));
jest.mock('../lib/haptics', () => ({
  haptic: new Proxy({}, { get: (_, kind) => () => mockLog.push(`vibrate ${String(kind)}`) }),
}));
jest.mock('../lib/sound', () => ({
  sound: new Proxy({}, { get: (_, name) => (n?: number) => mockLog.push(['sound', String(name), n].filter(Boolean).join(' ')) }),
}));
jest.mock('../components/ui/toast', () => {
  const show = (title: string, options: ToastOptions) => {
    mockToasts[options.id!] = options;
    mockLog.push(`toast ${options.id}: ${[title, options.description, options.action?.label].filter(Boolean).join(' | ')}`);
  };
  const dismiss = (id: string) => mockLog.push(`close ${id}`);
  return {
    toast: { success: show, warning: show, info: show, dismiss },
    dismissToast: dismiss,
    useToastStore: (select: (s: { toasts: [] }) => unknown) => select({ toasts: [] }),
  };
});
jest.mock('../lib/notify', () => ({}));
jest.mock('../state/backend', () => ({
  BackendError: class extends Error {
    reason: string;
    constructor(reason: string) {
      super(reason);
      this.reason = reason;
    }
  },
  placeItem: jest.fn(async () => {}),
  removeItem: jest.fn(async () => {}),
  moveItem: jest.fn(async () => {}),
  expandCity: jest.fn(),
  fetchState: jest.fn(),
}));

const mocked = api as jest.Mocked<typeof api>;
const refusal = (reason: string) => new (api.BackendError as unknown as new (reason: string) => Error)(reason);
const game = () => useGameStore.getState();

let root: Root;
let stopWatching: () => void;

/** The server's answer: what the phone has, with `lawn` for the first city. */
const serverState = (lawn = boundsOf(game()), expansions = 0): ServerState => ({
  profile: null,
  steps: {},
  inventory: game().collection as ServerState['inventory'],
  city: game().city.map(({ itemId, x, y }) => ({ item_id: itemId, x, y })),
  city_id: game().activeCityId,
  cities: game().cities.map((c, i) => {
    const { x, y, w, h } = i === 0 ? lawn : c.bounds;
    return { id: c.id, name: c.name, position: c.position, lots: c.lots, min_x: x, min_y: y, width: w, height: h, expansions };
  }),
});

const render = () => act(async () => root.render(<CityScreen />));

/** What the screen measures below its header: the map comes first. */
const measuredViews = () =>
  root.container.queryAll(
    (node) => node.props.onLayout && node.queryAll((child) => child.props.testID === 'city-residents').length === 0,
  );

/** Opens the City with these cards (tiles for a path) and this town. */
async function open(cards: Partial<Record<ItemId, number>>, city: Placed[] = [], more: Partial<ReturnType<typeof game>> = {}) {
  useGameStore.setState({
    ...initialData(),
    collection: Object.fromEntries(Object.entries(cards).map(([id, count]) => [id, { count, foil: 0 }])),
    city,
    cities: ['one', 'two'].map((id, position) => ({ id, name: null, position, lots: 0, bounds: START_BOUNDS, expansions: 0 })),
    activeCityId: 'one',
    cityTiles: {},
    pendingCity: [],
    balance: 5000,
    cloud: 'online',
    cityHintSeen: true,
    ...more,
  });
  stopWatching = useGameStore.subscribe((s, before) => {
    if (s.city !== before.city) mockLog.push('town changed');
    if (boundsOf(s) !== boundsOf(before) && s.activeCityId === before.activeCityId) mockLog.push('land changed');
  });
  root = createRoot();
  await render();
  // Tall enough for the Expand button to stay beside a card.
  await act(async () => measuredViews()[0].props.onLayout({ nativeEvent: { layout: { height: 900 } } }));
}

async function close() {
  await act(async () => root.unmount());
  stopWatching();
  // A refused purchase plans a refresh, which would land in the next test on a busy computer.
  game().pauseLive();
}

// The first render loads most of React Native: seconds on a busy machine, too long for a test's own limit.
beforeAll(async () => {
  await open({ bakery: 1 });
  await pick('bakery');
  await close();
}, 60_000);
beforeEach(() => {
  Object.assign(mockTab, { focused: true, focus: undefined });
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation((text) => void mockLog.push(`say ${text}`));
  mocked.fetchState.mockImplementation(async () => serverState());
});
afterEach(async () => {
  await close();
  jest.restoreAllMocks();
});

/** Runs an action and gives back what it caused, in order. */
async function effects(action: () => unknown): Promise<string[]> {
  mockLog.length = 0;
  await act(async () => void action());
  return [...mockLog];
}

const find = (testID: string) => root.container.queryAll((node) => node.props.testID === testID)[0];
const press = (testID: string) => effects(() => find(testID).props.onClick({ stopPropagation() {} }));
const pick = (id: ItemId) => press(`inventory-${id}`);
/** A tap on a lot, at screen point 100,200. */
const tap = (x: number, y: number) => effects(() => mockMap.onTileTap({ x, y }, { x: 100, y: 200 }));
const tapOffTheLawn = () => effects(() => mockMap.onTileTap(null, { x: 100, y: 200 }));
/** Hold and drag in the top view. */
const drag = (from: [number, number], to: [number, number]) => effects(() => mockMap.onMove(...from, ...to));
/** The ghost held, dragged and dropped on a lot. */
const drop = (x: number, y: number) => effects(() => mockMap.onPlaceCarry!({ x, y }));
const confirm = () => effects(() => mockMap.onPlaceConfirm!());
const remove = () => effects(() => mockMap.onPlaceRemove!());
const undo = () => effects(() => mockToasts['city-built'].action!.onPress());
const tapStrip = (side: CitySide | null) => effects(() => mockMap.onGhostTap!(side));
/** Something else changes the town: another phone, a refresh. */
const elsewhere = (change: () => unknown) => effects(change);

async function leaveTab() {
  mockTab.focused = false;
  await render();
}
async function returnToTab() {
  mockTab.focused = true;
  await render();
}

const textOf = (node: TestInstance | string): string => (typeof node === 'string' ? node : node.children.map(textOf).join(''));
const lots = (list: readonly { x: number; y: number }[]) => list.map(({ x, y }) => `${x},${y}`).join(' ');

const CARD_BUTTONS = ['city-left', 'city-recycle', 'move-building', 'remove-building', 'mark-line', 'remove-line', 'cancel-move', 'cancel-line'];
const NOTHING = {
  /** Item on the detail card. */
  card: null as string | null,
  /** Inventory cards marked as picked. */
  picked: [] as string[],
  /** The lot outlined on the map. */
  selected: null as string | null,
  /** The path tiles outlined to be put away. */
  marked: null as string | null,
  /** `at`, then the green and the red lots. */
  ghost: null as { at: string; green: string; red: string } | null,
  hint: null as string | null,
  buttons: [] as string[],
  view: 'iso',
  /** Expand mode: the side picked, or 'none'. */
  expand: null as string | null,
};

/** Everything the screen shows about building. */
function shown(): typeof NOTHING {
  const all = root.container.queryAll(() => true);
  const card = all.map((node) => /^(.+), (common|uncommon|rare|epic|legendary)\. /.exec(node.props.accessibilityLabel)?.[1]).find(Boolean);
  // The bubbles have no id of their own; only they are this wide.
  const hints = all.filter((node) => (StyleSheet.flatten(node.props.style) as { maxWidth?: unknown })?.maxWidth === '78%');
  const { selected, marked, placing, view, ghosts, picked } = mockMap;
  return {
    card: card ?? null,
    picked: all
      .filter((node) => node.props.testID?.startsWith('inventory-') && node.props.accessibilityState.selected)
      .map((node) => node.props.testID.replace('inventory-', '')),
    selected: selected && lots([selected]),
    marked: marked ? lots(marked) : null,
    ghost: !placing ? null : { at: lots([placing.at]), green: lots(placing.build), red: lots(placing.missing) },
    hint: hints.map(textOf).join(' + ') || null,
    buttons: CARD_BUTTONS.filter((id) => find(id)),
    view,
    expand: ghosts ? (picked ?? 'none') : null,
  };
}
/** Checks the whole screen: what isn't given must not be there. */
const expectShown = (expected: Partial<typeof NOTHING>) => expect(shown()).toEqual({ ...NOTHING, ...expected });
const expectTown = (...placed: string[]) => expect(game().city.map((p) => `${p.itemId} ${lots([p])}`)).toEqual(placed);

const at = (itemId: ItemId, x: number, y: number): Placed => ({ itemId, x, y });
const nameOf = (id: ItemId) => getItem(id)!.name;

const FITS = 'Tap again to build, or hold to move';
const NO_FIT = 'Doesn’t fit here. Tap another lot';
const DRAG_HINT = 'Hold and drag to move · same-size buildings swap';
const PATH_HINT = 'Tap the lawn to build a path: its start, then its end';
const PATH_STARTED = 'Tap again for one tile, or tap where the path ends';
const NO_PATH = 'Add a path next to it and beavers move in';
/** A toast with Undo, which screen readers hear too. */
const built = (title: string, ...more: string[]) => [
  `toast city-built: ${[title, ...more, 'Undo'].join(' | ')}`,
  `say ${[title, ...more].join('. ')}`,
];

/** A picked card without a ghost. */
const pickedCard = (id: ItemId, hint: string) => ({ card: nameOf(id), picked: [id], hint, buttons: ['city-left'] });
/** More copies than the one that's always kept. */
const WITH_SPARES = { buttons: ['city-left', 'city-recycle'] };
const BAKERY = pickedCard('bakery', 'Tap the lawn to build · needs 2×1 free lots');
const LAMP = pickedCard('lamp-post', 'Tap an empty lot to build');
const STREET = pickedCard('cobblestone-street', PATH_HINT);
/** An object selected on the map. */
const selectedAt = (id: ItemId, lot: string) => ({ card: nameOf(id), selected: lot, buttons: ['move-building', 'remove-building'] });
const movingFrom = (id: ItemId, lot: string) => ({ card: nameOf(id), selected: lot, hint: 'Tap where it should go', buttons: ['cancel-move'] });

describe('residents', () => {
  const count = () => find('city-residents').props.accessibilityLabel;

  it('are counted in the header, for one and for more', async () => {
    await open({ bakery: 1, 'flower-kiosk': 1 }, [at('cobblestone-street', 2, 4)]);
    expect(count()).toBe('0 residents');
    await pick('flower-kiosk');
    await tap(1, 4);
    expect(await confirm()).toEqual([
      'welcome flower-kiosk:1,4',
      'town changed',
      'vibrate medium',
      'sound build',
      ...built('Flower Kiosk built', '1 beaver moved in'),
    ]);
    expect(count()).toBe('1 resident');
    await pick('bakery');
    await tap(2, 3);
    await confirm();
    expect(count()).toBe('3 residents');
    await undo();
    expect(count()).toBe('1 resident');
  });

  it('come out as the steps get closer to the goal, while the count stays', async () => {
    const town = [at('grand-theater', 2, 1), at('bakery', 5, 1), ...[2, 3, 4, 5].map((x) => at('cobblestone-street', x, 3)), at('cobblestone-street', 5, 2)];
    await open({}, town, { stepsToday: 0, goal: 6000 });
    const outside = async (steps: number, goal = 6000) => {
      await elsewhere(() => useGameStore.setState({ stepsToday: steps, goal }));
      return mockMap.residentsOut;
    };
    expect(mockMap.residentsOut).toBe(2);
    expect(await outside(3000)).toBe(5);
    expect(await outside(6000)).toBe(8);
    expect(await outside(6000, 12000)).toBe(5);
    expect(await outside(0)).toBe(2);
    expect(count()).toBe('8 residents');
    // While the tab is covered the map waits, and catches up on the return.
    await leaveTab();
    expect(await outside(6000)).toBe(2);
    await returnToTab();
    expect(mockMap.residentsOut).toBe(8);
  });

  it('move in when a single tile reaches their building', async () => {
    await open({ 'cobblestone-street': 2 }, [at('bakery', 2, 3)]);
    await pick('cobblestone-street');
    await tap(2, 4);
    expect((await confirm()).slice(-2)).toEqual(built('Cobblestone Street built', '2 beavers moved in'));
    expect(count()).toBe('2 residents');
  });

  it('are explained on a tap, until the tab is left', async () => {
    const rule = 'One beaver moves in for each lot of a building that touches a path. More come out as you get closer to today’s goal.';
    const explained = () => root.container.queryAll((node) => textOf(node) === rule).length > 0;
    await open({});
    expect(await press('city-residents')).toContain(`say ${rule}`);
    expect(explained()).toBe(true);
    await leaveTab();
    await returnToTab();
    expect(explained()).toBe(false);
  });
});

describe('building', () => {
  it('shows the ghost on the first tap and builds on the second', async () => {
    await open({ bakery: 1 });
    await pick('bakery');
    expectShown(BAKERY);

    expect(await tap(2, 3)).toEqual(['camera to 100,200', 'vibrate tick', `say ${FITS}`]);
    expectShown({ ...BAKERY, hint: FITS, ghost: { at: '2,3', green: '2,3 3,3', red: '' } });
    expect(mockMap.placing!.confirmLabel).toBe('Build Bakery here');
    expectTown();

    expect(await tap(2, 3)).toEqual(['town changed', 'vibrate medium', 'sound build', ...built('Bakery built', NO_PATH)]);
    expectTown('bakery 2,3');
    expectShown({});
  });

  it('keeps the card while copies remain', async () => {
    await open({ 'lamp-post': 2 });
    await pick('lamp-post');
    await tap(2, 3);
    await tap(2, 3);
    expectShown({ ...LAMP, ...WITH_SPARES });
  });

  it('moves the ghost on a tap elsewhere, without the camera', async () => {
    await open({ bakery: 1 });
    await pick('bakery');
    await tap(2, 3);
    expect(await tap(5, 5)).toEqual(['vibrate tick', `say ${FITS}`]);
    expectShown({ ...BAKERY, hint: FITS, ghost: { at: '5,5', green: '5,5 6,5', red: '' } });
  });

  it('says why a building doesn’t fit, and keeps its ghost', async () => {
    await open({ bakery: 1, 'lamp-post': 1 }, [at('lamp-post', 3, 3)]);
    const red = { ...BAKERY, hint: NO_FIT, ghost: { at: '2,3', green: '', red: '2,3 3,3' } };
    await pick('bakery');
    expect(await tap(2, 3)).toEqual(['camera to 100,200', 'vibrate warning', `say ${NO_FIT}`]);
    expectShown(red);
    expect(await tap(2, 3)).toEqual([
      'vibrate warning',
      'toast city-fit: Doesn’t fit here | Bakery needs 2×1 of free lawn from that lot.',
    ]);
    expectShown(red);
    expectTown('lamp-post 3,3');
  });

  it('checks the ghost before the object under it', async () => {
    await open({ 'lamp-post': 2, bakery: 1 }, [at('bakery', 5, 5)]);
    await pick('lamp-post');
    await tap(2, 3);
    await drop(5, 5);
    expect(await tap(5, 5)).toEqual(['vibrate warning', 'toast city-fit: Doesn’t fit here | That lot is taken.']);
    expectShown({ ...LAMP, ...WITH_SPARES, hint: NO_FIT, ghost: { at: '5,5', green: '', red: '5,5' } });
  });

  it('only vibrates when the last copy is gone meanwhile', async () => {
    await open({ bakery: 1 });
    await pick('bakery');
    await tap(2, 3);
    await elsewhere(() => useGameStore.setState({ placedElsewhere: { bakery: 1 } }));
    expect(await tap(2, 3)).toEqual(['vibrate warning']);
    expectShown({ ...BAKERY, hint: FITS, ghost: { at: '2,3', green: '2,3 3,3', red: '' } });
  });

  it('turns the ghost red when another phone builds there', async () => {
    await open({ bakery: 1, 'lamp-post': 1 });
    await pick('bakery');
    await tap(2, 3);
    await elsewhere(() => useGameStore.setState({ city: [at('lamp-post', 3, 3)] }));
    expectShown({ ...BAKERY, hint: NO_FIT, ghost: { at: '2,3', green: '', red: '2,3 3,3' } });
  });

  it('selects an object instead, and drops the card', async () => {
    await open({ bakery: 1, 'lamp-post': 1 }, [at('lamp-post', 3, 3)]);
    await pick('bakery');
    await tap(6, 6);
    expect(await tap(3, 3)).toEqual(['vibrate tick']);
    expectShown(selectedAt('lamp-post', '3,3'));
  });

  it('drops the card on a tap off the lawn', async () => {
    await open({ bakery: 1 });
    await pick('bakery');
    await tap(2, 3);
    expect(await tapOffTheLawn()).toEqual([]);
    expectShown({});
  });

  it.each([
    ['a building', 'lamp-post'],
    ['a path', 'cobblestone-street'],
  ] as const)('ends the first-visit hint with %s', async (_, id) => {
    await open({ [id]: 1 }, [], { cityHintSeen: false });
    expectShown({ hint: 'Tap a building below, then tap the lawn to build itGot it' });
    await pick(id);
    await tap(2, 3);
    expect(game().cityHintSeen).toBe(false);
    await tap(2, 3);
    expect(game().cityHintSeen).toBe(true);
    expectShown({});
  });
});

describe('the ghost’s buttons and dragging it', () => {
  it('✓ builds what the second tap builds', async () => {
    await open({ bakery: 1 });
    await pick('bakery');
    await tap(2, 3);
    expect(await confirm()).toEqual(['town changed', 'vibrate medium', 'sound build', ...built('Bakery built', NO_PATH)]);
    expectTown('bakery 2,3');
    expectShown({});
  });

  it('✓ builds a path’s line', async () => {
    await open({ 'cobblestone-street': 4 });
    await pick('cobblestone-street');
    await tap(1, 1);
    await tap(2, 1);
    expect(mockMap.placing!.confirmLabel).toBe('Build 2 Cobblestone Street tiles');
    expect(await confirm()).toEqual([
      'town changed',
      'sound tiles 2',
      'vibrate medium',
      ...built('2 Cobblestone Street tiles built'),
    ]);
    expectShown(STREET);
  });

  it('✕ takes the ghost away and keeps the card', async () => {
    await open({ bakery: 1 });
    await pick('bakery');
    await tap(2, 3);
    expect(await remove()).toEqual([]);
    expectShown(BAKERY);
    expect(await confirm()).toEqual([]);
    // The next ghost brings the camera again.
    expect((await tap(2, 3))[0]).toBe('camera to 100,200');
  });

  it('do nothing without a ghost', async () => {
    await open({ bakery: 1 }, [at('bakery', 2, 3)]);
    await tap(2, 3);
    expect([...(await confirm()), ...(await remove()), ...(await drop(5, 5))]).toEqual([]);
    expectShown(selectedAt('bakery', '2,3'));
  });

  it('a dropped ghost is still a ghost, green or red', async () => {
    await open({ bakery: 1, 'lamp-post': 1 }, [at('lamp-post', 9, 9)]);
    await pick('bakery');
    await tap(2, 3);
    expect(await drop(5, 5)).toEqual(['vibrate tick', `say ${FITS}`]);
    expectShown({ ...BAKERY, hint: FITS, ghost: { at: '5,5', green: '5,5 6,5', red: '' } });
    expect(await drop(8, 9)).toEqual(['vibrate warning', `say ${NO_FIT}`]);
    expectShown({ ...BAKERY, hint: NO_FIT, ghost: { at: '8,9', green: '', red: '8,9 9,9' } });
    expectTown('lamp-post 9,9');
  });
});

describe('the room for the ghost’s buttons', () => {
  const layout = (node: TestInstance, size: { y?: number; height: number }) =>
    act(async () => node.props.onLayout({ nativeEvent: { layout: size } }));
  /** The hint and the card get these heights, on a map this tall. */
  async function measure(map: number, hint: number, card: number) {
    const measured = measuredViews();
    await layout(measured[0], { height: map });
    await layout(measured.find((node) => textOf(node) === shown().hint)!, { y: 10.5, height: hint });
    await layout(find('city-detail'), { height: card });
  }
  const covered = () => ({ top: mockMap.coverTop, bottom: mockMap.coverBottom });
  const cardHidden = () => (StyleSheet.flatten(find('city-detail').props.style) as { opacity: number }).opacity === 0;

  it('is what the hint and the card leave', async () => {
    await open({ bakery: 1 });
    await pick('bakery');
    await tap(2, 3);
    await measure(328, 55.6, 137);
    expect(covered()).toEqual({ top: 67, bottom: 149 });
    expect(cardHidden()).toBe(false);
  });

  it('takes the card’s place when there’s none between them, until the ghost is gone', async () => {
    await open({ bakery: 1 });
    await pick('bakery');
    await measure(286, 78, 182);
    expect(cardHidden()).toBe(false);
    await tap(2, 3);
    expect(cardHidden()).toBe(true);
    expect(find('city-detail').props).toMatchObject({ pointerEvents: 'none', importantForAccessibility: 'no-hide-descendants' });
    expect(covered()).toEqual({ top: 89, bottom: 0 });
    await remove();
    expect(cardHidden()).toBe(false);
    expect(covered()).toEqual({ top: 89, bottom: 194 });
  });
});

describe('paths', () => {
  it('build one tile when the start is tapped twice', async () => {
    await open({ 'cobblestone-street': 4 });
    await pick('cobblestone-street');
    expectShown(STREET);
    expect(await tap(1, 1)).toEqual(['vibrate tick', `say ${PATH_STARTED}`]);
    expectShown({ ...STREET, hint: PATH_STARTED, ghost: { at: '1,1', green: '1,1', red: '' } });
    expect(await tap(1, 1)).toEqual(['town changed', 'sound tiles 1', 'vibrate light']);
    expectTown('cobblestone-street 1,1');
    expectShown(STREET);
  });

  it('build a line on a tap anywhere on it, taken lots too', async () => {
    await open({ 'cobblestone-street': 4, 'lamp-post': 1 }, [at('lamp-post', 2, 1)]);
    await pick('cobblestone-street');
    await tap(1, 1);
    expect(await tap(4, 1)).toEqual(['vibrate tick', 'say Tap the path to build 3 tiles']);
    expectShown({ ...STREET, hint: 'Tap the path to build 3 tiles', ghost: { at: '1,1', green: '1,1 3,1 4,1', red: '' } });
    expect(await tap(2, 1)).toEqual([
      'town changed',
      'sound tiles 3',
      'vibrate medium',
      ...built('3 Cobblestone Street tiles built'),
    ]);
    expectTown('lamp-post 2,1', 'cobblestone-street 1,1', 'cobblestone-street 3,1', 'cobblestone-street 4,1');
    expectShown(STREET);
  });

  it('may end on a taken lot, but start on none', async () => {
    await open({ 'cobblestone-street': 4, 'lamp-post': 1 }, [at('lamp-post', 3, 1)]);
    await pick('cobblestone-street');
    await tap(1, 1);
    expect(await tap(3, 1)).toEqual(['vibrate tick', 'say Tap the path to build 2 tiles']);
    expectShown({ ...STREET, hint: 'Tap the path to build 2 tiles', ghost: { at: '1,1', green: '1,1 2,1', red: '' } });

    await pick('cobblestone-street');
    await pick('cobblestone-street');
    expect(await tap(3, 1)).toEqual(['vibrate tick']);
    expectShown(selectedAt('lamp-post', '3,1'));
  });

  it('start over on a tap beside a finished line, or select the object there', async () => {
    await open({ 'cobblestone-street': 4, 'lamp-post': 1 }, [at('lamp-post', 3, 5)]);
    await pick('cobblestone-street');
    await tap(1, 1);
    await tap(3, 1);
    expect(await tap(6, 6)).toEqual(['vibrate tick', `say ${PATH_STARTED}`]);
    expectShown({ ...STREET, hint: PATH_STARTED, ghost: { at: '6,6', green: '6,6', red: '' } });
    await tap(8, 6);
    expect(await tap(3, 5)).toEqual(['vibrate tick']);
    expectShown(selectedAt('lamp-post', '3,5'));
  });

  it('build what the tiles on hand reach, and drop the card', async () => {
    await open({ 'cobblestone-street': 2 });
    await pick('cobblestone-street');
    await tap(1, 1);
    const hint = '2 of 4 tiles on hand. Tap the path to build them';
    expect(await tap(1, 4)).toEqual(['vibrate tick', `say ${hint}`]);
    expectShown({ ...STREET, hint, ghost: { at: '1,1', green: '1,1 1,2', red: '1,3 1,4' } });
    expect(await tap(1, 4)).toEqual([
      'town changed',
      'sound tiles 2',
      'vibrate medium',
      ...built('2 Cobblestone Street tiles built', 'Out of tiles: 2 lots left empty'),
    ]);
    expectShown({});
  });

  it('name a single tile and a single empty lot', async () => {
    await open({ 'cobblestone-street': 1 });
    await pick('cobblestone-street');
    await tap(1, 1);
    await tap(2, 1);
    expect((await tap(2, 1)).slice(-2)).toEqual(built('Cobblestone Street built', 'Out of tiles: 1 lot left empty'));
  });

  it('only vibrate when every lot on the line is taken', async () => {
    await open({ 'cobblestone-street': 2, 'lamp-post': 2 });
    await pick('cobblestone-street');
    await tap(1, 1);
    await elsewhere(() => useGameStore.setState({ city: [at('lamp-post', 1, 1), at('lamp-post', 2, 1)] }));
    const hint = 'Every lot on this line is taken. Tap another lot';
    expect(await tap(2, 1)).toEqual(['vibrate warning', `say ${hint}`]);
    expect(await tap(2, 1)).toEqual(['vibrate warning']);
    expectShown({ ...STREET, hint, ghost: { at: '1,1', green: '', red: '' } });
  });
});

describe('selecting, moving and putting away', () => {
  it('selects a building on a tap on any of its lots', async () => {
    await open({ 'corner-cafe': 1 }, [at('corner-cafe', 4, 4)]);
    expect(await tap(4, 5)).toEqual(['vibrate tick']);
    expectShown(selectedAt('corner-cafe', '4,4'));
    // The free corner of the L isn't the café.
    expect(await tap(5, 5)).toEqual([]);
    expectShown({});
  });

  it('moves a building where the next tap says', async () => {
    await open({ bakery: 1 }, [at('bakery', 2, 3)]);
    await tap(2, 3);
    expect(await press('move-building')).toEqual(['vibrate tick']);
    expectShown(movingFrom('bakery', '2,3'));
    // One lot over: its own old lots don't count.
    expect(await tap(3, 3)).toEqual(['town changed', 'vibrate medium', 'close city-built']);
    expectTown('bakery 3,3');
    expectShown(selectedAt('bakery', '3,3'));
  });

  it('swaps two buildings of the same size', async () => {
    await open({ bakery: 1, bookshop: 1 }, [at('bakery', 2, 3), at('bookshop', 6, 6)]);
    await tap(2, 3);
    await press('move-building');
    expect(await tap(6, 6)).toEqual(['town changed', 'vibrate medium', 'close city-built']);
    expectTown('bakery 6,6', 'bookshop 2,3');
    expectShown(selectedAt('bakery', '6,6'));
  });

  it('says why a move doesn’t fit, and keeps moving', async () => {
    await open({ bakery: 1, 'lamp-post': 1 }, [at('bakery', 2, 3), at('lamp-post', 6, 6)]);
    await tap(2, 3);
    await press('move-building');
    expect(await tap(6, 6)).toEqual([
      'vibrate warning',
      'toast city-fit: Doesn’t fit here | Bakery needs 2×1 of free lawn from that lot.',
    ]);
    expectShown(movingFrom('bakery', '2,3'));
  });

  it.each([
    ['Cancel move', () => press('cancel-move'), ['vibrate tick'], selectedAt('bakery', '2,3')],
    ['a tap on its own lot', () => tap(2, 3), [], selectedAt('bakery', '2,3')],
    ['a tap off the lawn', tapOffTheLawn, [], {}],
  ])('stops moving on %s', async (_, stop, caused, after) => {
    await open({ bakery: 1 }, [at('bakery', 2, 3)]);
    await tap(2, 3);
    await press('move-building');
    expect(await stop()).toEqual(caused);
    expectTown('bakery 2,3');
    expectShown(after);
  });

  it('puts a building away', async () => {
    await open({ bakery: 1 }, [at('bakery', 2, 3)]);
    await tap(3, 3);
    expect(await press('remove-building')).toEqual(['vibrate tick', 'town changed', 'vibrate light', 'close city-built']);
    expectTown();
    expectShown({});
  });

  describe('a line of tiles', () => {
    const ROAD = [at('cobblestone-street', 1, 1), at('brick-sidewalk', 2, 1), at('lamp-post', 3, 1), at('cobblestone-street', 4, 1)];
    const TILE = { card: nameOf('cobblestone-street'), selected: '1,1' };
    const LINE = { ...TILE, marked: '1,1 2,1 4,1', hint: 'Tap the line to put away 3 tiles', buttons: ['remove-line', 'cancel-line'] };
    const openRoad = async (more: Parameters<typeof open>[2] = {}) => {
      await open({ 'cobblestone-street': 4, 'brick-sidewalk': 4, 'lamp-post': 1 }, ROAD, more);
      await tap(1, 1);
    };
    const markRoad = async () => {
      await press('mark-line');
      return tap(4, 1);
    };

    it('is marked from the selected tile, and put away with Undo', async () => {
      await openRoad();
      expectShown({ ...TILE, buttons: ['move-building', 'remove-building', 'mark-line'] });
      expect(await press('mark-line')).toEqual(['vibrate tick', 'say Tap where the line ends']);
      expectShown({ ...TILE, hint: 'Tap where the line ends', buttons: ['cancel-line'] });
      expect(await tap(4, 1)).toEqual(['vibrate tick', 'say Tap the line to put away 3 tiles']);
      expectShown(LINE);
      expect(textOf(find('remove-line'))).toContain('Put away 3 tiles');
      expectTown('cobblestone-street 1,1', 'brick-sidewalk 2,1', 'lamp-post 3,1', 'cobblestone-street 4,1');

      const removed = ['town changed', 'town changed', 'town changed', 'vibrate medium', ...built('3 tiles put away')];
      expect(await press('remove-line')).toEqual(['vibrate tick', ...removed]);
      expectTown('lamp-post 3,1');
      expectShown({});

      expect(await undo()).toEqual(['town changed', 'town changed', 'vibrate light']);
      expectTown('lamp-post 3,1', 'cobblestone-street 1,1', 'cobblestone-street 4,1', 'brick-sidewalk 2,1');
      expectShown({});
      expect(await undo()).toEqual([]);
    });

    it('is queued tile by tile while offline, and so is Undo', async () => {
      await openRoad({ cloud: 'offline' });
      await markRoad();
      await tap(2, 1);
      const queued = () => game().pendingCity.map((op) => `${op.op} ${'x' in op ? lots([op]) : ''}`);
      expect(queued()).toEqual(['remove 1,1', 'remove 2,1', 'remove 4,1']);
      await undo();
      expect(queued().slice(3)).toEqual(['place 1,1', 'place 4,1', 'place 2,1']);
    });

    it('follows what another phone changes, and ends with its start', async () => {
      await openRoad();
      await markRoad();
      await elsewhere(() => useGameStore.setState({ city: ROAD.filter((p) => p.x !== 2) }));
      expectShown({ ...LINE, marked: '1,1 4,1', hint: 'Tap the line to put away 2 tiles' });
      await elsewhere(() => useGameStore.setState({ city: ROAD.slice(1) }));
      expectShown({});
    });

    it('is dropped on Cancel, a view switch and leaving the tab, and the tile stays selected', async () => {
      const tile = { ...TILE, buttons: ['move-building', 'remove-building', 'mark-line'] };
      await openRoad();
      await markRoad();
      await press('cancel-line');
      expectShown(tile);
      await markRoad();
      await press('city-view-toggle');
      expectShown({ ...tile, view: 'top' });
      await markRoad();
      expectShown({ ...LINE, view: 'top' });
      await leaveTab();
      await returnToTab();
      expectShown({ ...tile, view: 'top' });
    });
  });

  it('stops moving a building that is gone', async () => {
    await open({ bakery: 1, 'lamp-post': 1 }, [at('bakery', 2, 3), at('lamp-post', 5, 5)]);
    await tap(2, 3);
    await press('move-building');
    await elsewhere(() => useGameStore.setState({ city: [at('lamp-post', 5, 5)] }));
    expectShown({});
    expect(await tap(5, 5)).toEqual(['vibrate tick']);
    expectShown(selectedAt('lamp-post', '5,5'));
  });

  it('doesn’t select what stands there after a building is gone', async () => {
    await open({ bakery: 1, bookshop: 1 }, [at('bakery', 2, 3)]);
    await tap(2, 3);
    await elsewhere(() => useGameStore.setState({ city: [at('bookshop', 2, 3)] }));
    expectShown({});
    // Not the same building either, when it's put back later.
    await elsewhere(() => useGameStore.setState({ city: [at('bakery', 2, 3)] }));
    expectShown({});
  });

  it('keeps the selection in a refresh, which makes new objects of all buildings', async () => {
    await open({ bakery: 1 }, [at('bakery', 2, 3)]);
    await tap(2, 3);
    await elsewhere(() => useGameStore.setState({ city: [at('bakery', 2, 3)] }));
    expectShown(selectedAt('bakery', '2,3'));
  });
});

describe('dragging in the top view', () => {
  const TOP = { view: 'top' };
  const openTop = async (...args: Parameters<typeof open>) => {
    await open(...args);
    await press('city-view-toggle');
  };

  it('moves a building and leaves the selection alone', async () => {
    await openTop({ bakery: 1, 'lamp-post': 1 }, [at('bakery', 2, 3), at('lamp-post', 9, 9)]);
    expectShown({ ...TOP, hint: DRAG_HINT });
    expect(await drag([2, 3], [5, 5])).toEqual(['town changed', 'vibrate medium', 'close city-built']);
    expectTown('bakery 5,5', 'lamp-post 9,9');
    expectShown({ ...TOP, hint: DRAG_HINT });
    await tap(9, 9);
    await drag([5, 5], [2, 3]);
    expectShown({ ...TOP, ...selectedAt('lamp-post', '9,9') });
  });

  it('keeps the dragged building selected', async () => {
    await openTop({ bakery: 1 }, [at('bakery', 2, 3)]);
    await tap(2, 3);
    await drag([2, 3], [5, 5]);
    expectShown({ ...TOP, ...selectedAt('bakery', '5,5') });
  });

  it('says why a drop doesn’t fit', async () => {
    await openTop({ bakery: 1, 'lamp-post': 1 }, [at('bakery', 2, 3), at('lamp-post', 9, 9)]);
    expect(await drag([2, 3], [9, 9])).toEqual([
      'vibrate warning',
      'toast city-fit: Doesn’t fit here | Bakery needs 2×1 of free lawn from that lot.',
    ]);
    expect(await drag([4, 4], [9, 9])).toEqual(['vibrate warning']);
    expectTown('bakery 2,3', 'lamp-post 9,9');
  });

  it('keeps the selected building selected when another swaps with it', async () => {
    await openTop({ bakery: 1, bookshop: 1 }, [at('bakery', 2, 3), at('bookshop', 6, 6)]);
    await tap(6, 6);
    await drag([2, 3], [6, 6]);
    expectTown('bakery 6,6', 'bookshop 2,3');
    expectShown({ ...TOP, ...selectedAt('bookshop', '2,3') });
  });

  it('stops moving when the building being moved is dragged', async () => {
    await openTop({ bakery: 1 }, [at('bakery', 2, 3)]);
    await tap(2, 3);
    await press('move-building');
    await drag([2, 3], [5, 5]);
    expectShown({ ...TOP, ...selectedAt('bakery', '5,5') });
    expect(await tap(8, 8)).toEqual([]);
    expectShown({ ...TOP, hint: DRAG_HINT });
  });
});

describe('the inventory', () => {
  it('picks a card, changes it and puts it down', async () => {
    await open({ bakery: 1, 'lamp-post': 1 });
    expect(await pick('bakery')).toEqual(['vibrate tick', 'sound prepareBuild']);
    await tap(2, 3);
    // The sounds are loaded already.
    expect(await pick('lamp-post')).toEqual(['vibrate tick']);
    expectShown(LAMP);
    expect(await pick('lamp-post')).toEqual(['vibrate tick']);
    expectShown({});
  });

  it('puts the card down on a tap on its count', async () => {
    await open({ bakery: 1 });
    await pick('bakery');
    await tap(2, 3);
    expect(await press('city-left')).toEqual(['vibrate tick']);
    expectShown({});
  });

  it('ignores a card with no copies left', async () => {
    await open({ bakery: 1 }, [at('bakery', 2, 3)]);
    expect(await pick('bakery')).toEqual([]);
    expectShown({});
  });

  it('takes over from a building being moved', async () => {
    await open({ bakery: 1, 'lamp-post': 1 }, [at('bakery', 2, 3)]);
    await tap(2, 3);
    await press('move-building');
    await pick('lamp-post');
    expectShown(LAMP);
  });

  it('opens Recycle for a card with spares and keeps it picked', async () => {
    await open({ bakery: 3 });
    await pick('bakery');
    expect(await press('city-recycle')).toEqual(['vibrate tick', 'open /recycle?item=bakery']);
    expectShown({ ...BAKERY, ...WITH_SPARES });
  });
});

describe('Undo', () => {
  const build = async (id: ItemId, ...taps: [number, number][]) => {
    await pick(id);
    for (const [x, y] of taps) await tap(x, y);
  };

  it('takes the building back and leaves the picked card alone', async () => {
    await open({ bakery: 2 });
    await build('bakery', [2, 3], [2, 3]);
    await tap(8, 8);
    expect(await undo()).toEqual(['town changed', 'vibrate light']);
    expectTown();
    expectShown({ ...BAKERY, ...WITH_SPARES, hint: FITS, ghost: { at: '8,8', green: '8,8 9,8', red: '' } });
    expect(await undo()).toEqual([]);
  });

  it('takes back the tiles of a line that still stand there', async () => {
    await open({ 'cobblestone-street': 4 });
    await build('cobblestone-street', [1, 1], [3, 1], [3, 1]);
    await elsewhere(() => game().removeAt(2, 1));
    expect(await undo()).toEqual(['town changed', 'town changed', 'vibrate light']);
    expectTown();
  });

  it('does nothing once the building stands elsewhere', async () => {
    await open({ bakery: 1 });
    await build('bakery', [2, 3], [2, 3]);
    await elsewhere(() => game().moveItem(2, 3, 5, 5));
    expect(await undo()).toEqual([]);
    expectTown('bakery 5,5');
  });

  it('does nothing in another city, even with the same building there', async () => {
    await open({ bakery: 2 }, [], { cityTiles: { two: [at('bakery', 2, 3)] }, placedElsewhere: { bakery: 1 } });
    await build('bakery', [2, 3], [2, 3]);
    await elsewhere(() => game().switchCity('two'));
    expect(await undo()).toEqual([]);
    expectTown('bakery 2,3');
  });

  it('leaves nothing selected when it takes that building back', async () => {
    await open({ bakery: 1 });
    await build('bakery', [2, 3], [2, 3], [2, 3]);
    expectShown(selectedAt('bakery', '2,3'));
    await press('move-building');
    await undo();
    expectShown({});
    expect(await tap(5, 5)).toEqual([]);
  });
});

describe('switching city and leaving the tab', () => {
  it('drops the selection and closes Undo in another city', async () => {
    await open({ bakery: 1 });
    await pick('bakery');
    await tap(2, 3);
    expect(await elsewhere(() => game().switchCity('two'))).toEqual([
      'town changed',
      'close city-built',
      // The server's copy of the new city.
      'town changed',
    ]);
    expectShown({});
  });

  it('ends expand mode in another city', async () => {
    await open({ bakery: 1 });
    await press('city-expand');
    await elsewhere(() => game().switchCity('two'));
    expectShown({});
  });

  it('takes the ghost away when leaving and keeps the card', async () => {
    await open({ bakery: 1 });
    await pick('bakery');
    await tap(2, 3);
    await leaveTab();
    expectShown(BAKERY);
    await returnToTab();
    expectShown(BAKERY);
  });

  it('drops the card on return when its last copies are gone', async () => {
    await open({ bakery: 2 }, [at('bakery', 9, 9)]);
    await pick('bakery');
    await leaveTab();
    await elsewhere(() => useGameStore.setState({ collection: { bakery: { count: 1, foil: 0 } } }));
    // Covered, the screen still shows what it had.
    expectShown({ ...BAKERY, ...WITH_SPARES });
    await returnToTab();
    expectShown({});
  });

  it('keeps a selected building, and one being moved', async () => {
    await open({ bakery: 1 }, [at('bakery', 2, 3)]);
    await tap(2, 3);
    await leaveTab();
    await returnToTab();
    expectShown(selectedAt('bakery', '2,3'));
    await press('move-building');
    await leaveTab();
    await returnToTab();
    expectShown(movingFrom('bakery', '2,3'));
  });

  it('ends expand mode when leaving', async () => {
    await open({ bakery: 1 });
    await press('city-expand');
    await leaveTab();
    await returnToTab();
    expectShown({});
  });
});

describe('arriving from a pack', () => {
  const arriveWith = (focus: string) =>
    effects(() => {
      Object.assign(mockTab, { focused: true, focus });
      root.render(<CityScreen />);
    });

  it('picks the pack’s building, once', async () => {
    await open({ bakery: 1, 'lamp-post': 1 }, [at('lamp-post', 9, 9)]);
    await tap(9, 9);
    await leaveTab();
    // Won while the City was covered.
    await elsewhere(() => useGameStore.setState({ collection: { ...game().collection, bookshop: { count: 1, foil: 0 } } }));
    expect(await arriveWith('bookshop')).toEqual(['sound prepareBuild']);
    const bookshop = pickedCard('bookshop', BAKERY.hint);
    expectShown(bookshop);
    expect(mockTab.focus).toBeUndefined();

    await render();
    expectShown(bookshop);
    await pick('bookshop');
    await leaveTab();
    await returnToTab();
    expectShown({});
  });

  it('keeps the selection when the building has no free copy', async () => {
    await open({ bakery: 1 }, [at('bakery', 2, 3)]);
    await tap(2, 3);
    await leaveTab();
    expect(await arriveWith('bakery')).toEqual([]);
    expectShown(selectedAt('bakery', '2,3'));
    expect(mockTab.focus).toBeUndefined();
  });
});

describe('switching the view', () => {
  it('takes the ghost away and keeps the card', async () => {
    await open({ bakery: 1 });
    await pick('bakery');
    await tap(2, 3);
    // The button's own light tap, then the switch.
    expect(await press('city-view-toggle')).toEqual(['vibrate light', 'vibrate medium']);
    expectShown({ ...BAKERY, view: 'top' });
    await press('city-view-toggle');
    expectShown(BAKERY);
  });

  it('keeps a building being moved, and ends expand mode', async () => {
    await open({ bakery: 1 }, [at('bakery', 2, 3)]);
    await tap(2, 3);
    await press('move-building');
    await press('city-view-toggle');
    expectShown({ ...movingFrom('bakery', '2,3'), view: 'top' });

    await tapOffTheLawn();
    await press('city-expand');
    await press('city-view-toggle');
    expectShown({ view: 'top', hint: DRAG_HINT });
  });

  it('has the camera buttons change nothing else', async () => {
    await open({ bakery: 1 });
    await pick('bakery');
    await tap(2, 3);
    const before = shown();
    expect(await press('city-zoom-in')).toEqual(['vibrate tick', 'camera in']);
    expect(await press('city-zoom-out')).toEqual(['vibrate tick', 'camera out']);
    expect(await press('city-recenter')).toEqual(['vibrate tick', 'camera recenter']);
    expect(shown()).toEqual(before);
  });
});

describe('expand mode', () => {
  const EXPANDING = { expand: 'none', hint: 'Tap a strip to add 5 rows of land' };
  const wider = { ...START_BOUNDS, w: START_BOUNDS.w + 5 };
  /** The server's answer to buying land in the east. */
  const sold = { id: 'one', min_x: 0, min_y: 0, width: wider.w, height: wider.h, expansions: 1, price: 500, balance: 4500 };
  const openExpanding = async () => {
    await open({ bakery: 1 });
    await press('city-expand');
  };

  it('drops the picked card and goes to the 3D view', async () => {
    await open({ bakery: 1 });
    await press('city-view-toggle');
    await pick('bakery');
    expect(await press('city-expand')).toEqual(['vibrate medium', 'camera recenter', 'sound prepareExpand']);
    expectShown(EXPANDING);
  });

  it('picks a side on the map or on the card', async () => {
    await openExpanding();
    expect(await tapStrip(null)).toEqual([]);
    expectShown(EXPANDING);
    expect(await tapStrip('east')).toEqual(['vibrate tick']);
    expectShown({ ...EXPANDING, expand: 'east' });
    // The button's own tick, then the pick's.
    expect(await press('city-expand-side-north')).toEqual(['vibrate tick', 'vibrate tick']);
    expectShown({ ...EXPANDING, expand: 'north' });
  });

  it.each([
    ['Cancel', () => press('city-expand-cancel'), {}],
    ['a tap on an inventory card', () => pick('bakery'), BAKERY],
    ['land bought on another phone', () => elsewhere(() => useGameStore.setState({ cities: [{ ...game().cities[0], bounds: wider }] })), {}],
  ])('ends on %s', async (_, end, after) => {
    await openExpanding();
    await tapStrip('east');
    await end();
    expectShown(after);
  });

  it('buys the land and ends', async () => {
    await openExpanding();
    await tapStrip('east');
    let answer = (_: typeof sold) => {};
    mocked.expandCity.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const pressed = await press('city-expand-buy');
    // Nothing changes before the answer, and a second tap doesn't buy again.
    expect([...pressed, ...(await press('city-expand-buy'))].filter((e) => !e.startsWith('vibrate'))).toEqual([]);
    expect(mocked.expandCity.mock.calls).toEqual([['one', 'east']]);
    expectShown({ ...EXPANDING, expand: 'east' });

    expect(await effects(() => answer(sold))).toEqual(['land changed', 'vibrate success', 'sound expand', 'camera recenter']);
    expect(mockMap.bounds).toEqual(wider);
    expectShown({});
  });

  it('says why the land wasn’t bought, and stays', async () => {
    await openExpanding();
    await tapStrip('east');
    mocked.expandCity.mockRejectedValueOnce(refusal('insufficient_wood'));
    const caused = await press('city-expand-buy');
    expect(caused.slice(-2)).toEqual(['vibrate warning', 'toast city-expand: Not enough Wood yet: keep walking!']);
    expectShown({ ...EXPANDING, expand: 'east' });
  });

  it('says nothing when another account signed in meanwhile', async () => {
    await openExpanding();
    await tapStrip('east');
    const { expandCity } = game();
    useGameStore.setState({ expandCity: async () => ({ ok: false, reason: 'account_changed' }) });
    const caused = await press('city-expand-buy');
    useGameStore.setState({ expandCity });
    expect(caused.filter((e) => e.startsWith('toast') || e === 'vibrate warning')).toEqual([]);
  });

  it('says so when the land was bought but the answer got lost', async () => {
    await openExpanding();
    await tapStrip('east');
    mocked.expandCity.mockRejectedValueOnce(refusal('offline'));
    mocked.fetchState.mockImplementation(async () => serverState(wider, 1));
    const caused = await press('city-expand-buy');
    expect(caused.slice(caused.indexOf('land changed'))).toEqual([
      'land changed',
      'vibrate success',
      'sound expand',
      'camera recenter',
      'toast city-expand: Land bought | The connection dropped, but your new lots are here.',
    ]);
    expectShown({});
  });
});
