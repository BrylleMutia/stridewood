import { dismissToast, isFannedOut, removeToast, toast, useToastStore } from './toast';

const toasts = () => useToastStore.getState().toasts;

beforeEach(() => useToastStore.setState({ toasts: [] }));

describe('fan-out', () => {
  it('fans out only a stack of two or more', () => {
    expect(isFannedOut(true, 0)).toBe(false);
    expect(isFannedOut(true, 1)).toBe(false);
    expect(isFannedOut(true, 2)).toBe(true);
    expect(isFannedOut(true, 3)).toBe(true);
    expect(isFannedOut(false, 3)).toBe(false);
  });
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
