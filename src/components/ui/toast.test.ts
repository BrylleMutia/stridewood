import { closeHitSlop, dismissToast, removeToast, toast, toggleFan, useToastStore } from './toast';

const toasts = () => useToastStore.getState().toasts;
const fanned = () => useToastStore.getState().fanned;

beforeEach(() => useToastStore.setState({ toasts: [], fanned: false }));

it('the close button never reaches into the action beside it (#275)', () => {
  expect(closeHitSlop(true).left).toBe(0);
  expect(closeHitSlop(false).left).toBeGreaterThan(0);
});

describe('toast', () => {
  it('adds newest first with a type and default duration', () => {
    toast('One');
    toast.success('Two', { description: 'more' });
    expect(toasts().map((t) => [t.title, t.type])).toEqual([
      ['Two', 'success'],
      ['One', 'default'],
    ]);
    expect(toasts()[0].duration).toBe(4000);
    expect(toast.loading('Wait') && toasts()[0].duration).toBe(Infinity);
  });

  it('keeps a `behind` toast under a front one with an action, else on top', () => {
    const action = { label: 'Undo', onPress: () => {} };
    const built = toast('Built', { action });
    toast.info('Offline', { behind: true });
    expect(toasts().map((t) => t.title)).toEqual(['Built', 'Offline']);

    // An ordinary toast still goes on top; so does a `behind` one once the action toast is leaving.
    toast.warning('No room');
    expect(toasts()[0].title).toBe('No room');
    useToastStore.setState({ toasts: toasts().filter((t) => t.id === built) });
    dismissToast(built);
    toast.info('Offline', { behind: true });
    expect(toasts()[0].title).toBe('Offline');
  });

  it('updates in place when an id is reused', () => {
    const id = toast.loading('Saving…');
    toast.success('Saved', { id });
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]).toMatchObject({ id, type: 'success', title: 'Saved', version: 2 });
  });

  it('morphs a promise toast into success or error', async () => {
    await toast.promise(Promise.resolve(5), { loading: 'Buying', success: (n) => `Got ${n}`, error: 'Nope' });
    expect(toasts()[0]).toMatchObject({ type: 'success', title: 'Got 5' });

    await expect(
      toast.promise(Promise.reject(new Error('x')), { loading: 'Buying', success: 'Yes', error: 'Nope' }),
    ).rejects.toThrow('x');
    expect(toasts()[0]).toMatchObject({ type: 'error', title: 'Nope' });
  });

  it('dismiss marks closing; remove ignores a stale version', () => {
    const id = toast('Hi');
    dismissToast(id);
    expect(toasts()[0].closing).toBe(true);

    toast('Hi again', { id }); // re-shown while exiting
    removeToast(id, 1); // late callback from the first exit
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0].closing).toBe(false);

    removeToast(id, 2);
    expect(toasts()).toHaveLength(0);
  });
});

describe('fanning out the stack', () => {
  it('ignores a tap on a single toast, so the next pair starts stacked', () => {
    const id = toast('One');
    toggleFan();
    expect(fanned()).toBe(false);

    // The same when the tap lands while that toast is already leaving.
    dismissToast(id);
    toggleFan();
    toast('Two');
    toast('Three');
    expect(fanned()).toBe(false);
  });

  it('fans out two or more on a tap and stacks them on the next', () => {
    toast('One');
    toast('Two');
    toggleFan();
    expect(fanned()).toBe(true);
    toggleFan();
    expect(fanned()).toBe(false);
  });

  it('stays fanned out while two are left, and ends with the next one closed', () => {
    const one = toast('One');
    const two = toast('Two');
    toast('Three');
    toggleFan();
    dismissToast(one);
    expect(fanned()).toBe(true);
    dismissToast(two);
    expect(fanned()).toBe(false);

    toast('Four');
    expect(fanned()).toBe(false);
  });

  it('ends when a swipe or "dismiss all" leaves fewer than two', () => {
    const one = toast('One');
    toast('Two');
    toggleFan();
    removeToast(one, 1); // a swiped toast is removed without closing first
    expect(fanned()).toBe(false);

    toast('Three');
    toggleFan();
    expect(fanned()).toBe(true);
    toast.dismiss();
    expect(fanned()).toBe(false);
  });
});
