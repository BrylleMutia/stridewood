import { createContext, useContext, useEffect } from 'react';
import Animated, { measure, useAnimatedReaction, type AnimatedRef, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { halfSeen } from '../../logic/seen';

/** The scrolling page around a component: how far it's scrolled, and the part of it that shows. */
export interface PageView {
  scrollY: SharedValue<number>;
  frame: AnimatedRef<Animated.View>;
}

/** Set by `PullToRefresh`. A shared value, so scrolling re-renders nobody. */
export const PageViewContext = createContext<PageView | null>(null);

/**
 * Draws nothing; calls `onSeen` once at least half of `target` is on screen, for
 * something that should only play when it can be watched. Mount it while waiting
 * and unmount it in `onSeen`. On a page that doesn't scroll, that's at once.
 */
export function WhenSeen({
  target,
  ready,
  moved,
  onSeen,
}: {
  target: AnimatedRef<Animated.View>;
  /** 1 once the target has been drawn. */
  ready: SharedValue<number>;
  /** Any new value looks again: the target can also move without a scroll. */
  moved: SharedValue<number>;
  onSeen: () => void;
}) {
  const page = useContext(PageViewContext);
  const scrollY = page?.scrollY;
  const frame = page?.frame;

  useEffect(() => {
    if (!page) onSeen();
  }, [page, onSeen]);

  useAnimatedReaction(
    () => {
      // Read so that a scroll or a move runs this again; the positions come from `measure`.
      void scrollY?.value;
      void moved.value;
      if (ready.value !== 1 || !frame) return false;
      const t = measure(target);
      const p = measure(frame);
      if (!t || !p) return false;
      return halfSeen({ top: t.pageY, height: t.height }, { top: p.pageY, height: p.height });
    },
    (seen, before) => {
      if (seen && !before) scheduleOnRN(onSeen);
    },
  );

  return null;
}
