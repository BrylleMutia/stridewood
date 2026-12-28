import { router, Slot, type Href } from 'expo-router';
import { ExpoRoot } from 'expo-router/build/ExpoRoot';
import { inMemoryContext } from 'expo-router/build/testing-library/context-stubs';
import React, { act } from 'react';
import { createRoot, type Root } from 'test-renderer';

import RootLayout from './app/_layout';
import { SCREEN_SLIDE_MS } from './components/home/RewardPopups';
import * as api from './state/backend';
import { initialData } from './state/gameLogic';
import { useGameStore } from './state/useGameStore';

// Reward popups open only on the four tabs (#374): the real router with our real root layout and
// the real store. The cards are stand-ins; `components/home/RewardPopups.test.tsx` has the real ones.

/** Every card that started playing, in order. */
const mockPlayed: string[] = [];
/** The close button of the card that is open. */
let mockClose = () => {};

// A function declaration: the mocks below run before this file's constants exist.
function mockCard(name: string) {
  const { useEffect } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return function Card({ onClose }: { onClose: () => void }) {
    useEffect(() => {
      mockPlayed.push(name);
    }, []);
    mockClose = onClose;
    return <View testID={name} />;
  };
}
jest.mock('./components/wood/WoodHaulModal', () => {
  const Card = mockCard('wood');
  return { WoodHaulModal: ({ shown, onClose }: { shown: object | null; onClose: () => void }) => shown && <Card onClose={onClose} /> };
});
jest.mock('./components/home/GoalReachedModal', () => {
  const Card = mockCard('goal');
  return {
    GoalReachedModal: ({ steps, onClose }: { steps: number | null; onClose: () => void }) =>
      steps !== null && <Card onClose={onClose} />,
  };
});
jest.mock('./components/home/StreakModal', () => {
  const Card = mockCard('streak');
  return { StreakPopup: ({ shown, onClose }: { shown: object | null; onClose: () => void }) => shown && <Card onClose={onClose} /> };
});

jest.mock('../global.css', () => ({}));
jest.mock('expo-linking', () => ({
  ...jest.requireActual('expo-linking'),
  createURL: (path: string) => `stridewood://${path.replace(/^\//, '')}`,
  getLinkingURL: () => 'stridewood://',
  addEventListener: () => ({ remove: () => {} }),
}));
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated', () => jest.requireActual('react-native-reanimated/mock'));
jest.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: jest.requireActual('react-native').View }));
jest.mock('@expo-google-fonts/plus-jakarta-sans', () => ({ useFonts: () => [true, null] }));
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: async () => {},
  hideAsync: async () => {},
  setOptions: () => {},
}));
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('./state/useCloudSync', () => ({ useCloudSync: () => {} }));
jest.mock('./state/useReminders', () => ({ useReminders: () => {} }));
jest.mock('./state/useStepTracker', () => ({ useStepTracker: () => {} }));
jest.mock('./components/ui/Toaster', () => ({ Toaster: () => null }));
jest.mock('./components/ui/CrashScreen', () => ({
  CrashScreen: ({ error }: { error: Error }) => {
    throw error;
  },
}));
jest.mock('./lib/haptics', () => ({ setHapticsEnabled: () => {}, haptic: new Proxy({}, { get: () => () => {} }) }));
jest.mock('./lib/sound', () => ({ setSoundEnabled: () => {}, sound: new Proxy({}, { get: () => () => {} }) }));
jest.mock('./lib/notify', () => ({ permissionStatus: async () => 'denied', pushSupported: () => false }));
jest.mock('./state/backend', () => ({
  BackendError: class extends Error {},
  ensureSession: async () => 'guest-1',
  getAccountEmail: async () => null,
  syncSteps: jest.fn(),
  fetchState: jest.fn(),
  subscribePlayer: async () => () => {},
}));

const group = () => <Slot />;
const page = () => null;
const routes = inMemoryContext({
  _layout: { default: RootLayout },
  '(tabs)/_layout': group,
  '(tabs)/index': page,
  '(tabs)/city': page,
  '(tabs)/shop': page,
  '(tabs)/profile': page,
  'open-pack': page,
  'account/code': page,
  cities: page,
  // The root layout has never heard of this one.
  'brand-new': page,
});

const game = () => useGameStore.getState();
const mocked = api as jest.Mocked<typeof api>;

let root: Root;
/** The cards on screen. */
const open = () =>
  root.container
    .queryAll((node) => ['wood', 'goal', 'streak'].includes(node.props.testID as string))
    .map((node) => node.props.testID as string);
const go = (href: string) => act(async () => router.push(href as Href));
/** Back, and the screen has arrived. */
const back = async () => {
  await act(async () => router.back());
  await act(async () => jest.advanceTimersByTime(SCREEN_SLIDE_MS));
};
const close = () => act(async () => mockClose());
const reachGoal = () => act(async () => game().addSteps(6000));

beforeEach(async () => {
  // The layout names every screen of the app; this test only has a few.
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  // The store sends counted steps a moment later: never after the test has ended.
  jest.useFakeTimers();
  mockPlayed.length = 0;
  let credited = 0;
  mocked.syncSteps.mockImplementation(async (day, total) => {
    const fresh = Math.max(0, total - credited);
    credited += fresh;
    return { day, steps: credited, credited: fresh, wood: Math.floor(fresh / 10), balance: 300 };
  });
  mocked.fetchState.mockImplementation(async () => ({
    profile: null,
    steps: credited ? { [game().dateKey]: credited } : {},
    inventory: {},
    city: [],
  }));
  useGameStore.setState({
    ...useGameStore.getInitialState(),
    ...initialData(),
    goal: 6000,
    hydrated: true,
    onboarded: true,
    cloud: 'online',
  });
  root = createRoot();
  await act(async () => root.render(<ExpoRoot context={routes} />));
});
afterEach(async () => {
  game().pauseLive();
  await act(async () => root.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it.each(['/', '/city', '/shop', '/profile'])('opens a popup on the tab %s', async (tab) => {
  await go(tab);
  await reachGoal();
  expect(open()).toEqual(['goal']);
});

it.each([
  ['the pack screen', '/open-pack'],
  ['the code screen', '/account/code'],
  ['a sheet', '/cities'],
  ['a screen nobody listed', '/brand-new'],
])('opens nothing on %s, and the goal and streak cards back on the tab', async (_, screen) => {
  await go('/shop');
  await go(screen);
  await reachGoal();
  expect(open()).toEqual([]);

  await back();
  expect(open()).toEqual(['goal']);
  await close();
  expect(open()).toEqual(['streak']);
  await close();
  expect(open()).toEqual([]);
  expect(mockPlayed).toEqual(['goal', 'streak']);
});

it('keeps the Wood popup of an app open on the code screen for the return to a tab, before the goal card', async () => {
  await go('/account/code');
  await reachGoal();
  // Back from the mail app with a code.
  await act(async () => game().connect());
  expect(game().cloud).toBe('online');
  expect(open()).toEqual([]);

  await back();
  expect(open()).toEqual(['wood']);
  await close();
  expect(open()).toEqual(['goal']);
  await close();
  expect(open()).toEqual(['streak']);
  expect(mockPlayed).toEqual(['wood', 'goal', 'streak']);
});

it('leaves an open popup alone when the screen under it changes, and opens the next one on a tab', async () => {
  await reachGoal();
  expect(open()).toEqual(['goal']);

  // A tapped reminder, for example.
  await go('/brand-new');
  expect(open()).toEqual(['goal']);
  await close();
  expect(open()).toEqual([]);

  await back();
  expect(open()).toEqual(['streak']);
  expect(mockPlayed).toEqual(['goal', 'streak']);
});

it('waits until the tab has slid in, and not at all when the player goes on to another screen', async () => {
  await go('/open-pack');
  await reachGoal();
  await act(async () => router.back());
  await act(async () => jest.advanceTimersByTime(SCREEN_SLIDE_MS - 1));
  expect(open()).toEqual([]);

  await go('/cities');
  await act(async () => jest.advanceTimersByTime(SCREEN_SLIDE_MS));
  expect(open()).toEqual([]);

  await back();
  expect(open()).toEqual(['goal']);
});
