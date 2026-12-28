import React, { act } from 'react';
import { Modal, ScrollView } from 'react-native';
import { createRoot, type Root } from 'test-renderer';

import * as api from '../../state/backend';
import { dayKey, initialData } from '../../state/gameLogic';
import { useGameStore } from '../../state/useGameStore';
import { RewardPopups } from './RewardPopups';

// One reward popup at a time (#373): the real cards and the real store, whose `connect` talks to
// a stand-in for the server. Every rule on its own is in `logic/rewardPopups.test.ts`.

/** Every card that started playing, in order. A card that is hidden and comes back plays twice. */
const mockPlayed: string[] = [];
/** The close button of the card that is open. */
let mockClose = () => {};

// On a tab the whole time; the other screens are in `src/popupScreens.test.tsx`.
jest.mock('expo-router', () => ({ useSegments: () => ['(tabs)'] }));
jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
}));
// Every animation is at its end at once.
jest.mock('react-native-reanimated', () => {
  const { useState } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const nothing = () => {};
  const toEnd = (value: unknown, _config: unknown, done?: (finished: boolean) => void) => {
    done?.(true);
    return value;
  };
  return {
    __esModule: true,
    default: { View },
    Easing: { linear: nothing, cubic: nothing, quad: nothing, in: nothing, out: nothing, inOut: nothing },
    cancelAnimation: nothing,
    useAnimatedReaction: nothing,
    useAnimatedStyle: () => ({}),
    useReducedMotion: () => false,
    useSharedValue: (initial: unknown) =>
      useState(() => ({
        value: initial,
        set(next: unknown) {
          this.value = next;
        },
      }))[0],
    withDelay: (_ms: number, animation: unknown) => animation,
    withSpring: toEnd,
    withTiming: toEnd,
  };
});
jest.mock('../../theme/motion', () => ({ SPRING: {}, REDUCE_MOTION: false }));
jest.mock('@shopify/react-native-skia', () => {
  const none = () => null;
  const path = { moveTo: () => path, lineTo: () => path, build: none };
  return { Canvas: none, useCanvasRef: () => ({ current: null }), Group: none, Path: none, Skia: { PathBuilder: { Make: () => path } } };
});
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../lib/haptics', () => ({ setHapticsEnabled: () => {}, haptic: new Proxy({}, { get: () => () => {} }) }));
jest.mock('../../lib/sound', () => ({ setSoundEnabled: () => {}, sound: new Proxy({}, { get: () => () => {} }) }));
jest.mock('../../lib/notify', () => ({ permissionStatus: async () => 'denied', pushSupported: () => false }));
jest.mock('../ui/toast', () => ({ toast: new Proxy({}, { get: () => () => {} }), dismissToast: () => {} }));
jest.mock('../effects/ChipBurst', () => ({ ChipBurst: () => null }));
jest.mock('../card/PackWood', () => ({ PackWood: () => null }));
jest.mock('../share/ShareMyDay', () => ({ ShareMyDay: () => null }));
jest.mock('../ui/AnimatedCounter', () => ({ AnimatedCounter: () => null }));
jest.mock('../ui/CardForest', () => ({ CardForest: () => null, REWARD_CARD: {} }));
jest.mock('../ui/WalletSpot', () => ({ measureWallet: () => {} }));
jest.mock('../ui/WoodIcon', () => ({ WoodIcon: () => null }));
jest.mock('./Campfire', () => ({ Campfire: () => null }));
jest.mock('./GoalRing', () => ({ GoalRing: () => null }));
jest.mock('./StreakTrail', () => ({ StreakTrail: () => null }));
jest.mock('../ui/kit', () => {
  const { useEffect } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    Card: (props: { testID: string }) => {
      const { testID } = props;
      useEffect(() => {
        mockPlayed.push(testID);
      }, [testID]);
      return <View {...props} />;
    },
    PillButton: ({ onPress }: { onPress: () => void }) => {
      mockClose = onPress;
      return null;
    },
    formatNumber: String,
  };
});
jest.mock('../../state/backend', () => ({
  BackendError: class extends Error {
    reason: string;
    constructor(reason: string) {
      super(reason);
      this.reason = reason;
    }
  },
  ensureSession: jest.fn(async () => 'guest-1'),
  getAccountEmail: jest.fn(async () => null),
  syncSteps: jest.fn(),
  fetchState: jest.fn(),
  subscribePlayer: jest.fn(async () => () => {}),
}));

// React Native loads these on first use, which without Jest's cache (as in CI) takes longer than a test may.
void [Modal, ScrollView];

const mocked = api as jest.Mocked<typeof api>;
const game = () => useGameStore.getState();
const NOON = new Date(2026, 11, 28, 12);
const TODAY = '2026-12-28';
const YESTERDAY = '2026-12-27';

let root: Root;
const render = () => act(async () => root.render(<RewardPopups />));

/** The cards on screen. */
const open = () =>
  root.container
    .queryAll((node) => ['wood-haul', 'goal-reached', 'streak-card'].includes(node.props.testID as string))
    .map((node) => node.props.testID as string);
const close = () => act(async () => mockClose());
/** Steps counted on the phone; the server hasn't heard of them yet. */
const walk = (steps: number) => act(async () => game().addSteps(steps));

/** Connecting has begun; `finish` lets the server answer, with every step credited that it didn't have. */
async function startConnect({ offline = false } = {}) {
  let answer = () => {};
  mocked.ensureSession.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        answer = () =>
          offline
            ? reject(new (api.BackendError as unknown as new (reason: string) => Error)('offline'))
            : resolve('guest-1');
      }),
  );
  let done: Promise<void>;
  await act(async () => {
    done = game().connect();
  });
  return {
    finish: () =>
      act(async () => {
        answer();
        await done;
      }),
  };
}
const connect = async () => (await startConnect()).finish();

/** A reward earned yesterday that this phone hasn't shown. */
const REWARD = { days: 5, lastDay: YESTERDAY, rewards: [{ days: 5, day: YESTERDAY, wood: 50 }] };

let credited: Record<string, number>;

beforeEach(async () => {
  jest.useFakeTimers({ now: NOON });
  mockPlayed.length = 0;
  credited = {};
  mocked.syncSteps.mockImplementation(async (day, total) => {
    const fresh = Math.max(0, total - (credited[day] ?? 0));
    credited[day] = Math.max(credited[day] ?? 0, total);
    return { day, steps: credited[day], credited: fresh, wood: Math.floor(fresh / 10), balance: 300 };
  });
  mocked.fetchState.mockImplementation(async () => ({ profile: null, steps: { ...credited }, inventory: {}, city: [] }));
  useGameStore.setState({ ...useGameStore.getInitialState(), ...initialData(), goal: 6000, onboarded: true, cloud: 'online' });
  root = createRoot();
  await render();
});
afterEach(async () => {
  game().pauseLive();
  await act(async () => root.unmount());
  jest.useRealTimers();
});

it('leaves the goal card alone when the app comes back with 500 new steps', async () => {
  credited[TODAY] = 6000;
  await walk(6000);
  expect(open()).toEqual(['goal-reached']);

  await walk(700);
  await connect();
  expect(open()).toEqual(['goal-reached']);
  expect(mockPlayed).toEqual(['goal-reached']);

  // The Wood popup waits for the next app open; the streak card doesn't.
  await close();
  expect(open()).toEqual(['streak-card']);
  await close();
  expect(open()).toEqual([]);
  await connect();
  expect(open()).toEqual(['wood-haul']);
});

it('leaves the streak card alone when today’s goal is reached under it', async () => {
  await act(async () => useGameStore.setState({ streakInfo: REWARD }));
  expect(open()).toEqual(['streak-card']);

  await walk(6000);
  expect(open()).toEqual(['streak-card']);
  await close();
  expect(open()).toEqual(['goal-reached']);
  expect(mockPlayed).toEqual(['streak-card', 'goal-reached']);
});

it('keeps what is credited under the Wood popup for the next one', async () => {
  await walk(800);
  await connect();
  expect(open()).toEqual(['wood-haul']);

  await walk(600);
  await connect();
  expect(open()).toEqual(['wood-haul']);
  await close();
  expect(open()).toEqual([]);
  expect(game().haul).toEqual({ steps: 600, wood: 60 });
  expect(mockPlayed).toEqual(['wood-haul']);
});

it('opens nothing while connecting, then Wood, goal and streak in that order', async () => {
  const { finish } = await startConnect();
  await walk(6000);
  expect(open()).toEqual([]);

  await finish();
  expect(open()).toEqual(['wood-haul']);
  await close();
  expect(open()).toEqual(['goal-reached']);
  await close();
  expect(open()).toEqual(['streak-card']);
  await close();
  expect(open()).toEqual([]);
  expect(mockPlayed).toEqual(['wood-haul', 'goal-reached', 'streak-card']);
});

it('opens the goal and streak cards offline, once connecting has failed', async () => {
  const { finish } = await startConnect({ offline: true });
  await walk(6000);
  expect(open()).toEqual([]);

  await finish();
  expect(open()).toEqual(['goal-reached']);
  await close();
  expect(open()).toEqual(['streak-card']);
});

it('keeps the goal card open over midnight, and still celebrates the next day', async () => {
  await walk(6000);
  jest.setSystemTime(new Date(2026, 11, 29, 0, 5));
  await walk(10);
  expect(game().dateKey).toBe('2026-12-29');
  expect(open()).toEqual(['goal-reached']);

  // The new day's goal is reached before the old card is closed.
  await walk(6000);
  await close();
  expect(open()).toEqual(['goal-reached']);
  expect(game().goalCelebratedDay).toBe(TODAY);
  expect(mockPlayed).toEqual(['goal-reached', 'goal-reached']);
  await close();
  expect(game().goalCelebratedDay).toBe(dayKey());
});
