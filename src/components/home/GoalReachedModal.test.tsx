import React, { act } from 'react';
import { Modal, ScrollView, StyleSheet } from 'react-native';
import { createRoot, type Root } from 'test-renderer';

import { useGameStore } from '../../state/useGameStore';
import { colors } from '../../theme/tokens';
import { GoalReachedModal } from './GoalReachedModal';

// How dark the screen is while the card opens and closes, over several days in one run of the
// app (#334). What the player sees between two frames can only be checked on a phone.

let mockReduceMotion = false;
/** The ring's and the forest's canvases reach the screen. */
let mockDraw: (() => void)[] = [];
let mockClose = () => {};

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
}));
// Every animation is at its end at once. A style is read when its component renders, so the tree
// shows what the window opened with, whatever an effect sets afterwards.
jest.mock('react-native-reanimated', () => {
  const { useEffect, useState } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const nothing = () => {};
  const toEnd = (value: unknown, _config: unknown, done?: (finished: boolean) => void) => {
    done?.(true);
    return value;
  };
  const sharedValue = (value: unknown) => ({
    value,
    set(next: unknown) {
      this.value = next;
    },
  });
  return {
    __esModule: true,
    default: { View },
    Easing: { linear: nothing, cubic: nothing, quad: nothing, in: nothing, out: nothing, inOut: nothing },
    useAnimatedReaction: (prepare: () => boolean, react: (now: boolean, before: boolean | null) => void) =>
      useEffect(() => {
        mockDraw.push(() => react(prepare(), false));
      }, []), // eslint-disable-line react-hooks/exhaustive-deps
    useAnimatedStyle: (worklet: () => unknown) => worklet(),
    useReducedMotion: () => mockReduceMotion,
    useSharedValue: (initial: unknown) => useState(() => sharedValue(initial))[0],
    withDelay: (_ms: number, animation: unknown) => animation,
    withSpring: toEnd,
    withTiming: toEnd,
  };
});
jest.mock('../../theme/motion', () => ({ SPRING: {} }));
jest.mock('@shopify/react-native-skia', () => {
  const none = () => null;
  const path = { moveTo: () => path, lineTo: () => path, build: none };
  return { Canvas: none, Group: none, Path: none, Skia: { PathBuilder: { Make: () => path } } };
});
jest.mock('../../lib/haptics', () => ({ haptic: new Proxy({}, { get: () => () => {} }) }));
jest.mock('../../lib/sound', () => ({ sound: new Proxy({}, { get: () => () => {} }) }));
jest.mock('../../state/useGameStore', () => {
  const { create } = jest.requireActual('zustand');
  const useGameStore = create((set: (change: object) => void, get: () => { dateKey: string }) => ({
    dateKey: '2026-12-26',
    stepsToday: 0,
    goal: 6000,
    goalCelebratedDay: null,
    showHaul: false,
    markGoalCelebrated: () => set({ goalCelebratedDay: get().dateKey }),
  }));
  return { useGameStore };
});
jest.mock('../effects/ChipBurst', () => ({ ChipBurst: () => null }));
const mockDrawn = ({ drawn }: { drawn: { set: (value: number) => void } }) => {
  mockDraw.unshift(() => drawn.set(1));
  return null;
};
jest.mock('../ui/CardForest', () => ({
  CardForest: (props: Parameters<typeof mockDrawn>[0]) => mockDrawn(props),
  REWARD_CARD: {},
}));
jest.mock('./GoalRing', () => ({ GoalRing: (props: Parameters<typeof mockDrawn>[0]) => mockDrawn(props) }));
jest.mock('../ui/kit', () => {
  const { View } = jest.requireActual('react-native');
  return {
    Card: View,
    PillButton: ({ onPress }: { onPress: () => void }) => {
      mockClose = onPress;
      return null;
    },
    formatNumber: String,
  };
});

// React Native loads these on first use, which without Jest's cache (as in CI) takes longer than a test may.
void [Modal, ScrollView];

let root: Root;
const render = () => act(async () => root.render(<GoalReachedModal />));

beforeEach(() => {
  jest.useFakeTimers();
  mockReduceMotion = false;
  useGameStore.setState({ dateKey: '2026-12-26', stepsToday: 0, goalCelebratedDay: null });
  root = createRoot();
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
});

/** Opacity of the layer over the screen, or null while no window is open. */
function dimmed(): number | null {
  const [layer] = root.container.queryAll(
    (node) => StyleSheet.flatten(node.props.style)?.backgroundColor === colors.scrim,
  );
  return layer ? (StyleSheet.flatten(layer.props.style).opacity as number) : null;
}
const reachGoal = (dateKey: string) =>
  act(async () => {
    mockDraw = [];
    useGameStore.setState({ dateKey, stepsToday: 6000 });
  });
const draw = async () => {
  await act(async () => mockDraw.forEach((run) => run()));
  await render();
};
const close = () => act(async () => mockClose());

it('opens every card of one run on a light screen, and dims it once the card is drawn (#334)', async () => {
  await render();
  const seen = [];
  for (const day of ['2026-12-26', '2026-12-27', '2026-12-28']) {
    await reachGoal(day);
    const opened = dimmed();
    await draw();
    const drawn = dimmed();
    await close();
    seen.push({ day, opened, drawn, closed: dimmed() });
  }
  expect(seen).toEqual([
    { day: '2026-12-26', opened: 0, drawn: 1, closed: null },
    { day: '2026-12-27', opened: 0, drawn: 1, closed: null },
    { day: '2026-12-28', opened: 0, drawn: 1, closed: null },
  ]);
});

it('opens on a dark screen under reduced motion, where nothing fades in', async () => {
  mockReduceMotion = true;
  await render();
  for (const day of ['2026-12-26', '2026-12-27']) {
    await reachGoal(day);
    expect(dimmed()).toBe(1);
    await close();
    expect(dimmed()).toBeNull();
  }
});
