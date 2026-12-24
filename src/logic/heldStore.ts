import type { StoreApi } from 'zustand';

/** What a hook needs to read a store. */
export type ReadableStore<S> = Pick<StoreApi<S>, 'getState' | 'getInitialState' | 'subscribe'>;

/**
 * Whether a screen keeps showing the state it had instead of following the store.
 * It does while another screen or tab covers it. A bottom sheet leaves the tab
 * under it visible, so that tab stays live, but one already covered stays held.
 */
export function holdsState(focused: boolean, underSheet: boolean, held: boolean): boolean {
  return !focused && (held || !underSheet);
}

/** A store that stays at `state`: every update makes a new state object, so keeping this one is enough. */
export function heldStore<S>(state: S): ReadableStore<S> {
  return { getState: () => state, getInitialState: () => state, subscribe: () => () => {} };
}
