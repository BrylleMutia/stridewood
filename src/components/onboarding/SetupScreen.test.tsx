import React, { act } from 'react';
import { Keyboard, Text, TextInput, type KeyboardEvent } from 'react-native';
import { createRoot, type Root } from 'test-renderer';

import { SetupScreen } from './SetupScreen';

// How a setup page scrolls to its field when the keyboard is up (#311). The e2e flows can't cover
// it: they run in Expo Go, and the bug only showed in the installed app.

const mockMotion = { reduced: true };
jest.mock('../../theme/motion', () => ({
  get REDUCE_MOTION() {
    return mockMotion.reduced;
  },
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 24, left: 0, right: 0 }),
  useSafeAreaFrame: () => ({ x: 0, y: 0, width: 427, height: 952 }),
}));
jest.mock('./OnboardingArt', () => ({ OnboardingArt: () => null }));
jest.mock('../ui/AppText', () => ({ AppText: () => null }));
jest.mock('../ui/kit', () => ({ IconButton: () => null }));

// The code screen on the emulator, in dp: the keyboard's top at 616, the boxes 203 above the end.
const KEYBOARD_TOP = 616;
const OPEN = { viewport: 540, content: 700, children: 203 };
const CLOSED = { viewport: 852, content: 852, children: 203 };
const IN_PLACE = OPEN.content - OPEN.viewport;

type Sizes = typeof OPEN;
type Part = keyof Sizes;

let root: Root;
let frames: Map<number, () => void>;
let listeners: Record<string, (e: KeyboardEvent) => void>;
/** The page as Android draws it: `layout` only takes effect at the next frame. */
let native: { layout: Sizes; next: Sizes; y: number; goal: number | null };

const clamp = (y: number) => Math.max(0, Math.min(y, native.layout.content - native.layout.viewport));

/** Android's order (`MountItemDispatcher`): the new layout first, then what JS asked for in this frame. */
function frame() {
  native.layout = native.next;
  native.y = clamp(native.goal ?? native.y);
  const due = [...frames.values()];
  frames.clear();
  act(() => due.forEach((run) => run()));
}
const settle = () => [1, 2, 3].forEach(frame);

const mockScrollTo = jest.fn(({ y, animated }: { y: number; animated: boolean }) => {
  native.goal = animated ? y : null; // an animation sets the position again on every frame
  if (!animated) native.y = clamp(y);
});

const find = (match: (props: Record<string, unknown>) => boolean) =>
  root.container.queryAll((node) => match(node.props))[0].props as Record<string, (...args: unknown[]) => void>;
const scroller = () => find((p) => 'onScrollBeginDrag' in p);
const layoutEvent = (height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 427, height } } });

/** JS hears of a new size; its layout is still waiting for the next frame. */
function measure(part: Part, sizes: Sizes) {
  native.next = { ...native.next, [part]: sizes[part] };
  act(() => {
    if (part === 'viewport') scroller().onLayout(layoutEvent(sizes.viewport));
    if (part === 'content') mockContentSize(427, sizes.content);
    if (part === 'children') find((p) => p.className === 'mt-6').onLayout(layoutEvent(sizes.children));
  });
}
let mockContentSize: (width: number, height: number) => void;
const keyboard = (open: boolean) =>
  act(() => listeners[open ? 'keyboardDidShow' : 'keyboardDidHide']({ endCoordinates: { screenY: KEYBOARD_TOP } } as KeyboardEvent));

jest.mock('react-native/Libraries/Components/ScrollView/ScrollView', () => {
  const { createElement, useImperativeHandle } = jest.requireActual('react');
  const { default: View } = jest.requireActual('react-native/Libraries/Components/View/View');
  function ScrollView({ ref, onContentSizeChange, ...props }: Record<string, unknown>) {
    mockContentSize = onContentSizeChange as typeof mockContentSize;
    useImperativeHandle(ref, () => ({ scrollTo: mockScrollTo }));
    return createElement(View, props);
  }
  return { __esModule: true, default: ScrollView };
});

function open({ keyboardUp }: { keyboardUp: boolean }) {
  jest.spyOn(Keyboard, 'metrics').mockReturnValue(keyboardUp ? { screenX: 0, screenY: KEYBOARD_TOP, width: 427, height: 336 } : undefined);
  root = createRoot();
  act(() =>
    root.render(
      <SetupScreen scene="code" title="Check your inbox" body="We sent a code." footer={null}>
        <Text>boxes</Text>
      </SetupScreen>,
    ),
  );
}

function orders<T>(items: T[]): T[][] {
  if (items.length < 2) return [items];
  return items.flatMap((item, i) => orders([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]));
}
const PARTS: Part[] = ['viewport', 'content', 'children'];

beforeEach(() => {
  frames = new Map();
  listeners = {};
  const nothing = { viewport: 0, content: 0, children: 0 };
  native = { layout: nothing, next: nothing, y: 0, goal: null };
  mockScrollTo.mockClear();
  let id = 0;
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((run) => {
    frames.set(++id, () => run(0));
    return id;
  });
  jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((frameId) => void frames.delete(frameId as number));
  jest.spyOn(Keyboard, 'addListener').mockImplementation((name, listener) => {
    // Both platforms' events land on the same names, so the test runs as either.
    listeners[name.replace('Will', 'Did')] = listener as (e: KeyboardEvent) => void;
    return { remove: () => {} } as ReturnType<typeof Keyboard.addListener>;
  });
  jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(undefined);
});
afterEach(() => {
  act(() => root.unmount());
  jest.restoreAllMocks();
});

describe.each([
  ['off', true],
  ['on', false],
])('with animations %s', (_, reduced) => {
  beforeEach(() => {
    mockMotion.reduced = reduced;
  });

  it.each(orders(PARTS).map((order) => [order.join(', '), order] as const))(
    'opens in place when the keyboard is already up: %s',
    (_name, order) => {
      open({ keyboardUp: true });
      order.forEach((part) => measure(part, OPEN));
      settle();
      expect(native.y).toBe(IN_PLACE);
      // In place from the start, not scrolling there.
      expect(mockScrollTo.mock.calls.every(([to]) => !to.animated)).toBe(true);
    },
  );

  it.each(orders(PARTS).map((order) => [order.join(', '), order] as const))(
    'gets there when a frame passes between the sizes: %s',
    (_name, order) => {
      open({ keyboardUp: true });
      order.forEach((part) => {
        measure(part, OPEN);
        frame();
      });
      settle();
      expect(native.y).toBe(IN_PLACE);
    },
  );

  it.each(orders<Part | 'keyboard'>([...PARTS, 'keyboard']).map((order) => [order.join(', '), order] as const))(
    'scrolls when the keyboard opens on a page that was at its top: %s',
    (_name, order) => {
      open({ keyboardUp: false });
      PARTS.forEach((part) => measure(part, CLOSED));
      settle();
      expect(mockScrollTo).not.toHaveBeenCalled();

      order.forEach((step) => (step === 'keyboard' ? keyboard(true) : measure(step, OPEN)));
      settle();
      expect(native.y).toBe(IN_PLACE);
    },
  );

  it('leaves the player’s own scrolling alone until the keyboard opens again', () => {
    open({ keyboardUp: true });
    PARTS.forEach((part) => measure(part, OPEN));
    settle();
    act(() => scroller().onScrollBeginDrag());
    native.goal = null;
    native.y = 20;
    measure('content', { ...OPEN, content: 762 }); // an error note appears
    settle();
    expect(native.y).toBe(20);

    keyboard(false);
    PARTS.forEach((part) => measure(part, CLOSED));
    settle();
    keyboard(true);
    PARTS.forEach((part) => measure(part, OPEN));
    settle();
    expect(native.y).toBe(IN_PLACE);
  });
});

it('scrolls on until the focused input shows, when it isn’t the first thing under the text', () => {
  const measureLayout = jest.fn((_to: unknown, done: (x: number, y: number, w: number, h: number) => void) => done(0, 79, 300, 56));
  jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({ measureLayout } as never);
  open({ keyboardUp: true });
  const short = { viewport: 180, content: 560, children: 221 };
  PARTS.forEach((part) => measure(part, short));
  settle();
  expect(short.content - short.children + 135 - native.y).toBe(short.viewport);
});
