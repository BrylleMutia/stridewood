import React, { act } from 'react';
import { Modal, StyleSheet } from 'react-native';
import { createRoot, type Root } from 'test-renderer';

import { cozyDowntown } from '../../data/sets/cozyDowntown';
import { colors } from '../../theme/tokens';
import { FoilSetUnlockedModal } from './FoilSetUnlockedModal';

// How dark the screen is while the popup opens and closes, several times on one screen (#343).
// What the player sees between two frames can only be checked on a phone.

let mockReduceMotion = false;
/** The building's canvas reaches the screen. */
let mockDraw: (() => void)[] = [];
const mockButtons: Record<string, () => void> = {};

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
    Easing: { linear: nothing, quad: nothing, in: nothing, inOut: nothing },
    cancelAnimation: nothing,
    interpolateColor: nothing,
    useAnimatedReaction: (prepare: () => number, react: (now: number, before: number | null) => void) =>
      useEffect(() => {
        mockDraw.push(() => react(prepare(), 0));
      }, []), // eslint-disable-line react-hooks/exhaustive-deps
    useAnimatedStyle: (worklet: () => unknown) => worklet(),
    useDerivedValue: (worklet: () => unknown) => ({ value: worklet() }),
    useSharedValue: (initial: unknown) => useState(() => sharedValue(initial))[0],
    withDelay: (_ms: number, animation: unknown) => animation,
    withSpring: toEnd,
    withTiming: toEnd,
  };
});
jest.mock('../../theme/motion', () => ({
  SPRING: {},
  popIn: () => undefined,
  get REDUCE_MOTION() {
    return mockReduceMotion;
  },
}));
jest.mock('@shopify/react-native-skia', () => {
  const none = () => null;
  return { Canvas: none, Group: none, Picture: none, useCanvasRef: none };
});
jest.mock('../../lib/haptics', () => ({ haptic: new Proxy({}, { get: () => () => {} }) }));
jest.mock('../../lib/sound', () => ({ sound: new Proxy({}, { get: () => () => {} }) }));
jest.mock('../card/PackWood', () => ({ PackWood: () => null }));
jest.mock('../effects/ChipBurst', () => ({ ChipBurst: () => null }));
jest.mock('../effects/useCanvasReady', () => ({
  CanvasRecorded: () => null,
  useCanvasReady: (_canvas: unknown, drawn: { set: (value: number) => void }) => {
    mockDraw.unshift(() => drawn.set(1));
  },
}));
jest.mock('../items/ItemArt', () => ({ itemArtPicture: () => null }));
jest.mock('../ui/kit', () => {
  const { View } = jest.requireActual('react-native');
  const button = ({ testID, onPress }: { testID: string; onPress: () => void }) => {
    mockButtons[testID] = onPress;
    return null;
  };
  return { Card: View, PillButton: button, TextButton: button, formatNumber: String };
});

// React Native loads it on first use, which without Jest's cache (as in CI) takes longer than a test may.
void Modal;

let root: Root;
const onPlace = jest.fn();
const onClose = jest.fn();
const render = (visible: boolean) =>
  act(async () =>
    root.render(
      <FoilSetUnlockedModal visible={visible} set={cozyDowntown} wood={1000} onPlace={onPlace} onClose={onClose} />,
    ),
  );

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockReduceMotion = false;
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
const open = () => {
  mockDraw = [];
  return render(true);
};
const draw = async () => {
  await act(async () => mockDraw.forEach((run) => run()));
  await render(true);
};
const tap = (testID: string) => act(async () => mockButtons[testID]());

it('opens every time on a light screen, dims it once the card is drawn, and leaves it light (#343)', async () => {
  await render(false);
  const seen = [];
  for (const button of ['foil-set-close', 'foil-set-place', 'foil-set-close']) {
    await open();
    const opened = dimmed();
    await draw();
    const drawn = dimmed();
    await tap(button);
    // The window is still there: its screen closes it only now.
    await render(true);
    const left = dimmed();
    await render(false);
    seen.push({ button, opened, drawn, left, closed: dimmed() });
  }
  expect(seen).toEqual([
    { button: 'foil-set-close', opened: 0, drawn: 1, left: 0, closed: null },
    { button: 'foil-set-place', opened: 0, drawn: 1, left: 0, closed: null },
    { button: 'foil-set-close', opened: 0, drawn: 1, left: 0, closed: null },
  ]);
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(onPlace).toHaveBeenCalledTimes(1);
});

it('opens on a dark screen under reduced motion, where nothing fades in', async () => {
  mockReduceMotion = true;
  await render(false);
  for (const button of ['foil-set-close', 'foil-set-place']) {
    await open();
    expect(dimmed()).toBe(1);
    await tap(button);
    await render(false);
    expect(dimmed()).toBeNull();
  }
});
