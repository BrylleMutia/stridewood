import type { CanvasRef } from '@shopify/react-native-skia';
import React, { act } from 'react';
import { AppState, Platform, type AppStateStatus } from 'react-native';
import { createRoot, type Root } from 'test-renderer';

import { useRedrawOnReturn } from './useCanvasReady';

// Which canvases are asked to draw when the app comes back (#377). That Android then
// shows them can only be checked on a phone.

const mockRedrawn: number[] = [];

jest.mock('react-native-reanimated', () => ({}));
jest.mock('react-native-worklets', () => {
  // Skia's native module puts this on the global object before our file is read.
  (globalThis as { SkiaViewApi?: unknown }).SkiaViewApi = { requestRedraw: (id: number) => mockRedrawn.push(id) };
  return { scheduleOnUI: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args) };
});

const canvas = (id: number) => ({ current: { getNativeId: () => id } as CanvasRef });

function Still({ of }: { of: { current: CanvasRef | null } }) {
  useRedrawOnReturn(of);
  return null;
}

let listeners: ((state: AppStateStatus) => void)[] = [];
let root: Root;
const appGoes = (...states: AppStateStatus[]) => states.forEach((state) => listeners.forEach((l) => l(state)));
const show = (ui: React.ReactElement) => act(async () => root.render(ui));

beforeEach(() => {
  Platform.OS = 'android';
  mockRedrawn.length = 0;
  listeners = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    const l = listener as (state: AppStateStatus) => void;
    listeners.push(l);
    return { remove: () => (listeners = listeners.filter((other) => other !== l)) } as ReturnType<
      typeof AppState.addEventListener
    >;
  });
  root = createRoot();
});
afterEach(() => act(async () => root.unmount()));

it('draws each canvas once on every return, and not on leaving', async () => {
  await show(
    <>
      <Still of={canvas(7)} />
      <Still of={canvas(8)} />
    </>,
  );
  expect(mockRedrawn).toEqual([]);
  appGoes('background');
  expect(mockRedrawn).toEqual([]);
  appGoes('active');
  expect(mockRedrawn).toEqual([7, 8]);
  appGoes('background', 'active');
  expect(mockRedrawn).toEqual([7, 8, 7, 8]);
});

it('leaves a canvas alone that is not there', async () => {
  await show(<Still of={{ current: null }} />);
  appGoes('background', 'active');
  expect(mockRedrawn).toEqual([]);
});

it('stops when the popup closes', async () => {
  await show(<Still of={canvas(7)} />);
  await show(<></>);
  appGoes('background', 'active');
  expect(mockRedrawn).toEqual([]);
});

it('does nothing on iOS, which keeps the drawings', async () => {
  Platform.OS = 'ios';
  await show(<Still of={canvas(7)} />);
  appGoes('background', 'active');
  expect(mockRedrawn).toEqual([]);
});
