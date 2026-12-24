import { useIsFocused } from 'expo-router';
import { createContext, useContext, useState } from 'react';
import { useStore } from 'zustand';

import { heldStore, holdsState, type ReadableStore } from '../logic/heldStore';
import { useGameStore } from './useGameStore';

type GameState = ReturnType<typeof useGameStore.getState>;

/** True while a bottom sheet is on top of the tabs (set by the tabs' layout). */
export const UnderSheet = createContext(false);

/**
 * `useGameStore` for screens that stay mounted while others cover them: the tabs and
 * the set page. One purchase used to re-render all of them behind the pack screen,
 * which held the pack back by seconds (#231). A covered screen holds the state it had
 * and catches up in one render when it returns. Actions work as usual: they never change.
 *
 * `leaving`: it's about to be covered, so it already holds (the set page while a purchase is out).
 */
export function useScreenStore<T>(selector: (s: GameState) => T, leaving = false): T {
  const focused = useIsFocused() && !leaving;
  const underSheet = useContext(UnderSheet);
  const [held, setHeld] = useState<ReadableStore<GameState> | null>(null);
  const hold = holdsState(focused, underSheet, held !== null);
  let source = held;
  if (hold !== (held !== null)) {
    source = hold ? heldStore(useGameStore.getState()) : null;
    setHeld(source);
  }
  // `source`, not `held`: the render that brings a screen back must already read the
  // live state (the City selects the building just won in that very render).
  return useStore(source ?? useGameStore, selector);
}
