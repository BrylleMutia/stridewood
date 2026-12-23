import { createStore } from 'zustand/vanilla';

import { heldStore, holdsState } from './heldStore';

describe('holdsState', () => {
  it('follows the store while the tab is on screen', () => {
    expect(holdsState(true, false, false)).toBe(false);
  });

  it('holds once another screen or tab covers it, and lets go when it returns', () => {
    expect(holdsState(false, false, false)).toBe(true);
    expect(holdsState(false, false, true)).toBe(true);
    expect(holdsState(true, false, true)).toBe(false);
  });

  it('keeps the tab under a bottom sheet live, but not the tabs behind it', () => {
    expect(holdsState(false, true, false)).toBe(false);
    expect(holdsState(false, true, true)).toBe(true);
  });
});

describe('heldStore', () => {
  it('keeps the state it was given while the real store moves on', () => {
    const store = createStore<{ wood: number }>(() => ({ wood: 300 }));
    const held = heldStore(store.getState());
    const changed = jest.fn();
    held.subscribe(changed);
    store.setState({ wood: 0 });
    expect(held.getState()).toEqual({ wood: 300 });
    expect(store.getState()).toEqual({ wood: 0 });
    expect(changed).not.toHaveBeenCalled();
  });
});
