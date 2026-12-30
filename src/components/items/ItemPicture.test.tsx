import type { CanvasRef } from '@shopify/react-native-skia';
import React, { act, type ReactNode, type Ref } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { ItemPicture } from './ItemPicture';

// Which drawings are asked for once more (#402). Losing one is a race in Skia's native code,
// so that the pictures then always show can only be counted on a phone.

let mockLog: string[] = [];
let mockOnUI = false;

jest.mock('react-native-reanimated', () => ({}));
jest.mock('react-native-worklets', () => {
  // Skia's native module puts this on the global object before our file is read.
  (globalThis as { SkiaViewApi?: unknown }).SkiaViewApi = {
    requestRedraw: (id: number) => mockLog.push(`draw ${id} again${mockOnUI ? '' : ' (wrong thread)'}`),
  };
  return {
    scheduleOnUI: (fn: (...args: unknown[]) => void, ...args: unknown[]) => {
      mockOnUI = true;
      fn(...args);
      mockOnUI = false;
    },
  };
});
// Like the real one, it renders its children in a commit of their own, after its ref is set.
jest.mock('@shopify/react-native-skia', () => {
  const { useImperativeHandle, useLayoutEffect, useRef, useState } = jest.requireActual('react');
  return {
    useCanvasRef: () => useRef(null),
    Canvas: ({ children, ref }: { children: ReactNode; ref: Ref<CanvasRef> }) => {
      const [drawn, setDrawn] = useState(null);
      useImperativeHandle(ref, () => ({ getNativeId: () => 7 }), []);
      useLayoutEffect(() => setDrawn(children), [children]);
      return drawn;
    },
  };
});
jest.mock('./ItemArt', () => ({
  ItemArt: ({ id, x, y, width, height }: { id: string; x: number; y: number; width: number; height: number }) => {
    mockLog.push(`${id} at ${x},${y}, ${width} x ${height}`);
    return null;
  },
}));

let root: Root;
const show = (ui: React.ReactElement) => act(async () => root.render(ui));
/** What happened since the last call. */
const log = () => mockLog.splice(0);

beforeEach(() => {
  mockLog = [];
  root = createRoot();
});
afterEach(() => act(async () => root.unmount()));

it('draws the item, then asks the UI thread for one more draw', async () => {
  await show(<ItemPicture id="bakery" width={56} height={56} pad={3} />);
  expect(log()).toEqual(['bakery at 3,3, 50 x 50', 'draw 7 again']);
});

it('does the same for another item, or the old one could stay', async () => {
  await show(<ItemPicture id="bakery" width={68} height={68} />);
  log();
  await show(<ItemPicture id="lamp-post" width={68} height={68} />);
  expect(log()).toEqual(['lamp-post at 0,0, 68 x 68', 'draw 7 again']);
});

it('draws nothing when only the page around it renders again', async () => {
  await show(<ItemPicture id="bakery" width={56} height={56} pad={3} />);
  log();
  await show(<ItemPicture id="bakery" width={56} height={56} pad={3} />);
  expect(log()).toEqual([]);
});

it('can have other room at the sides', async () => {
  await show(<ItemPicture id="bakery" width={132} height={112} pad={6} padX={8} />);
  expect(log()[0]).toBe('bakery at 8,6, 116 x 100');
});
