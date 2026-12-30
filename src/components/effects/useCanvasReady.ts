import type { CanvasRef } from '@shopify/react-native-skia';
import { useCallback, useEffect, useLayoutEffect, type RefObject } from 'react';
import { AppState, Platform } from 'react-native';
import { useAnimatedReaction, useFrameCallback, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { canvasReadyStep } from '../../logic/canvasReady';

/** Skia's view API, installed on the global object by its native module (not exported by the package). */
interface SkiaViewApi {
  size: (nativeId: number) => { width: number; height: number };
  requestRedraw: (nativeId: number) => void;
}
const viewApi = (globalThis as unknown as { SkiaViewApi?: SkiaViewApi }).SkiaViewApi;

function requestRedraw(nativeId: number) {
  'worklet';
  viewApi?.requestRedraw(nativeId);
}

/** One more draw, asked for on the UI thread, where Skia draws: a request from here could be forgotten (#329). */
export function drawAgain(ref: RefObject<CanvasRef | null>) {
  const id = ref.current?.getNativeId() ?? -1;
  if (id >= 0) scheduleOnUI(requestRedraw, id);
}

/**
 * Draws the canvas behind `ref` once more when the player returns to the app.
 * Android empties every canvas in a `Modal` while the app is away and tells
 * nobody, so one that doesn't move would stay blank (#377, AGENTS.md §8).
 * `useCanvasReady` includes this.
 */
export function useRedrawOnReturn(ref: RefObject<CanvasRef | null>) {
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') drawAgain(ref);
    });
    return () => sub.remove();
  }, [ref]);
}

/**
 * Sets `drawn` to 1 once the canvas behind `ref` has its first frame on screen
 * (see logic/canvasReady), so native views that belong with its art can wait
 * for it instead of showing on their own (#115). Render the returned
 * `recorded` value's `<CanvasRecorded>` inside that canvas. Checks once per
 * frame on the UI thread, then stops.
 *
 * It also repairs a lost first drawing (#329) and a canvas emptied while the app
 * was away (#377, both in AGENTS.md §8). A canvas that never changes and that
 * nothing waits for can be a `StillCanvas` instead, which costs less.
 */
export function useCanvasReady(ref: RefObject<CanvasRef | null>, drawn: SharedValue<number>) {
  const nativeId = useSharedValue(-1);
  const recorded = useSharedValue(0);
  const sizedFrames = useSharedValue(0);

  const check = useFrameCallback((frame) => {
    'worklet';
    if (drawn.value === 1) return;
    const id = nativeId.value;
    const width = id >= 0 && viewApi ? viewApi.size(id).width : 0;
    const step = canvasReadyStep(sizedFrames.value, recorded.value === 1, width, frame.timeSinceFirstFrame);
    sizedFrames.set(step.sizedFrames);
    if (!step.ready) return;
    // Skia 2 forgets a drawing that arrives while it draws the still empty canvas (#329).
    // It draws on this thread, so a request made here can't be forgotten the same way.
    if (id >= 0) viewApi?.requestRedraw(id);
    drawn.set(1);
  });
  const stop = useCallback(() => check.setActive(false), [check]);
  useAnimatedReaction(
    () => drawn.value,
    (now, before) => {
      if (now === 1 && before !== 1) scheduleOnRN(stop);
    },
  );

  useRedrawOnReturn(ref);

  useEffect(() => {
    nativeId.set(ref.current?.getNativeId() ?? -1);
  }, [ref, nativeId]);

  return recorded;
}

/**
 * Goes inside a Skia `<Canvas>` and draws nothing. Skia sends a canvas's drawing
 * to the native view when its own React tree commits, just before that tree's
 * layout effects run, so this one firing means the drawing has been handed over.
 */
export function CanvasRecorded({ recorded }: { recorded: SharedValue<number> }) {
  useLayoutEffect(() => {
    recorded.set(1);
  }, [recorded]);
  return null;
}
