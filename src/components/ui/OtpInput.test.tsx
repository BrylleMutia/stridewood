import React, { act, createRef } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { OtpInput, type OtpInputHandle } from './OtpInput';

// What the boxes show for what the phone's keyboard sends. How fast a real keyboard is can only be
// checked on a phone.

jest.mock('react-native-reanimated', () => {
  const { useState } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const nothing = () => {};
  return {
    __esModule: true,
    default: { View },
    Easing: { quad: nothing, inOut: nothing },
    cancelAnimation: nothing,
    interpolateColor: nothing,
    useAnimatedStyle: (worklet: () => unknown) => worklet(),
    useSharedValue: (initial: unknown) => useState(() => ({ value: initial, set: nothing }))[0],
    withDelay: nothing,
    withRepeat: nothing,
    withSequence: nothing,
    withSpring: nothing,
    withTiming: nothing,
  };
});
jest.mock('../../theme/motion', () => ({ SPRING: {} }));
jest.mock('../../lib/haptics', () => ({ haptic: new Proxy({}, { get: () => () => {} }) }));
jest.mock('./AppText', () => ({ AppText: 'AppText' }));
jest.mock('./Tap', () => ({ Tap: 'Tap' }));
jest.mock('react-native/Libraries/Components/TextInput/TextInput', () => {
  const { useImperativeHandle } = jest.requireActual('react');
  function TextInput({ ref, ...props }: Record<string, unknown>) {
    useImperativeHandle(ref, () => ({ focus: () => {} }));
    mockField = props as typeof mockField;
    return null;
  }
  return { __esModule: true, default: TextInput };
});

/** The hidden field's props at its last render. */
let mockField: {
  onKeyPress: (e: { nativeEvent: { key: string } }) => void;
  onChangeText: (text: string) => void;
};

let root: Root;
/** What the phone's own text field holds. */
let native: string;
const onChange = jest.fn();
const onComplete = jest.fn();
const otp = createRef<OtpInputHandle>();
const render = (props: Partial<React.ComponentProps<typeof OtpInput>> = {}) =>
  act(() => root.render(<OtpInput ref={otp} onChange={onChange} onComplete={onComplete} {...props} />));

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  native = '';
  root = createRoot();
  render();
});
afterEach(() => {
  act(() => root.unmount());
  jest.useRealTimers();
});

const boxes = () => root.container.queryAll((node) => node.type === 'Tap');
/** The boxes from left to right, "·" for an empty one. */
const shown = () =>
  boxes()
    .map((box) => box.queryAll((node) => node.type === 'AppText')[0].children.join('') || '·')
    .join('');

/** One key press, as Android reports it: the key, then the field's new text. */
function press(key: string) {
  mockField.onKeyPress({ nativeEvent: { key } });
  const before = native;
  native = key === 'Backspace' ? native.slice(0, -1) : native + key;
  if (native !== before) mockField.onChangeText(native);
}
/** Slow: the app has emptied the field before the next key. */
const type = (...keys: string[]) =>
  keys.forEach((key) => {
    act(() => press(key));
    native = '';
  });
/** Fast: the field is only emptied after the last key. */
function typeFast(...keys: string[]) {
  keys.forEach((key) => act(() => press(key)));
  native = '';
}
const tapBox = (i: number) => act(() => (boxes()[i].props as { onPress: () => void }).onPress());

describe('typing', () => {
  it('fills one box per key press', () => {
    type('1', '2', '3');
    expect(shown()).toBe('123···');
  });

  it('fills one box per key press when they come faster than the field is emptied (#400)', () => {
    typeFast('1', '2');
    expect(shown()).toBe('12····');
    typeFast('3', '4', '5');
    expect(shown()).toBe('12345·');
    expect(onComplete).not.toHaveBeenCalled();
    typeFast('6');
    expect(shown()).toBe('123456');
    expect(onComplete.mock.calls).toEqual([['123456']]);
  });

  it('keeps every digit when key presses come before the last one has rendered', () => {
    act(() => ['1', '2', '3', '4', '5', '6'].forEach(press));
    expect(shown()).toBe('123456');
    expect(onChange.mock.calls.map(([code]) => code)).toEqual(['1', '12', '123', '1234', '12345', '123456']);
    expect(onComplete.mock.calls).toEqual([['123456']]);
  });

  it('fills two boxes with a repeated digit, slow and fast', () => {
    type('1', '1');
    expect(shown()).toBe('11····');
    typeFast('1', '1');
    expect(shown()).toBe('1111··');
  });

  it('keeps a digit that looks like a deletion', () => {
    typeFast('1', '2');
    type('1');
    expect(shown()).toBe('121···');
  });
});

describe('backspace', () => {
  it('steps back from an empty box, and clears a full one in place', () => {
    type('1', '2', '3', 'Backspace');
    expect(shown()).toBe('12····');
    type('4', '5', '6', '7', 'Backspace');
    expect(shown()).toBe('12456·');
    type('8');
    expect(shown()).toBe('124568');
  });

  it('takes away one digit when the field still held some', () => {
    typeFast('1', '2', 'Backspace');
    expect(shown()).toBe('1·····');
    typeFast('3', '4', 'Backspace', 'Backspace', '5');
    expect(shown()).toBe('15····');
  });
});

it('changes the box that was tapped, and never one past the first empty box', () => {
  type('1', '2', '3');
  tapBox(0);
  typeFast('8', '9');
  expect(shown()).toBe('893···');
  tapBox(5);
  type('4');
  expect(shown()).toBe('8934··');
});

describe('a whole code', () => {
  const fillIn = (code: string) => act(() => mockField.onChangeText(code));

  it('from the keyboard fills every box, whatever was typed before', () => {
    type('9', '4');
    fillIn('482913');
    expect(shown()).toBe('482913');
    expect(onComplete.mock.calls).toEqual([['482913']]);
  });

  it('from Paste code replaces every box', () => {
    typeFast('9', '4');
    act(() => otp.current?.paste('482913'));
    expect(shown()).toBe('482913');
    expect(onComplete.mock.calls).toEqual([['482913']]);
  });
});

it('empties after a wrong code and takes the next one, typed or filled in', () => {
  typeFast('1', '2', '3', '4', '5', '6');
  render({ resetKey: 1 });
  expect(shown()).toBe('······');
  typeFast('1', '2', '3', '4', '5', '7');
  expect(shown()).toBe('123457');
  render({ resetKey: 2 });
  act(() => mockField.onChangeText('123457'));
  expect(shown()).toBe('123457');
  expect(onComplete.mock.calls).toEqual([['123456'], ['123457'], ['123457']]);
});
