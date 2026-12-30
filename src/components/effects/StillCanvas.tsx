import { Canvas, useCanvasRef, type CanvasProps, type CanvasRef } from '@shopify/react-native-skia';
import React, { useLayoutEffect, type RefObject } from 'react';

import { drawAgain } from './useCanvasReady';

/**
 * A `<Canvas>` for a drawing that doesn't move. Skia 2 can lose a drawing for good (#329, #402,
 * AGENTS.md §8), so this one asks for one more draw. Unlike `useCanvasReady` it checks nothing on
 * every frame, so it's cheap enough for a page full of pictures, but it can't tell when the
 * drawing is on screen. In a `Modal` it also needs `useRedrawOnReturn`.
 */
export function StillCanvas({ children, ...props }: Omit<CanvasProps, 'ref'>) {
  const canvas = useCanvasRef();
  return (
    <Canvas ref={canvas} {...props}>
      {children}
      <DrawAgain canvas={canvas} />
    </Canvas>
  );
}

/**
 * Skia hands a drawing over just before the layout effects of the canvas's own React tree run.
 * No dependencies: this has to follow every drawing, or a changed one could keep showing the old.
 */
function DrawAgain({ canvas }: { canvas: RefObject<CanvasRef | null> }) {
  useLayoutEffect(() => drawAgain(canvas));
  return null;
}
