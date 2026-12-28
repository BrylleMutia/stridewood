// The rules for taking over the server's state, each on a fresh module with a fake store and server.
import { BackendError, type BackendReason } from './backend';
import { dayKey, initialData, START_GRID, type CityOp, type CitySummary } from './gameLogic';
import type { ServerState } from './serverState';
import { createSync, inOrder, nothingUnsent, type SyncState } from './sync';

jest.mock('../lib/supabase', () => ({ backendConfigured: true, supabase: {} }));

const HOME = 'home';
const SECOND = 'second';
const TODAY = dayKey();
const now = new Date();
const YESTERDAY = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));

const tick = (ms = 0) => jest.advanceTimersByTimeAsync(ms);
/** Past the wait of `getLatestSoon`. */
const soon = () => tick(400);

const profile = {
  display_name: 'Walker',
  step_goal: 6000,
  avatar_id: 'timber',
  balance: 1000,
  lifetime_steps: 0,
  packs_opened: 2,
  is_tester: false,
};
const city = (id: string) => ({ id, name: null, position: 0, lots: 0 });
/** An answer: its balance says which one is in the store. */
const answer = (balance: number, more: Partial<ServerState> = {}): ServerState => ({
  profile: { ...profile, balance },
  steps: {},
  inventory: { bakery: { count: 2, foil: 0 }, 'lamp-post': { count: 1, foil: 0 } },
  city: [],
  cities: [city(HOME)],
  city_id: HOME,
  placed: {},
  ...more,
});
const summary = (id: string): CitySummary => ({
  id,
  name: null,
  position: 0,
  lots: 0,
  bounds: { x: 0, y: 0, w: START_GRID, h: START_GRID },
  expansions: 0,
});

function setup(start: Partial<SyncState> = {}) {
  let state: SyncState = {
    ...initialData(),
    balance: 0,
    cities: [summary(HOME)],
    activeCityId: HOME,
    cloud: 'online',
    pendingCity: [],
    profilePending: false,
    cityTiles: {},
    notifications: [],
    notificationsReadPending: [],
    ...start,
  };
  /** Every download so far, in the order they were asked for. */
  const asked: { cityId: string | null; answer: (s: ServerState) => Promise<void>; fail: (r: BackendReason) => Promise<void> }[] = [];
  const unsent = nothingUnsent();
  const onResult = jest.fn();
  const sync = createSync({
    store: { get: () => state, set: (update) => (state = { ...state, ...update(state) }) },
    server: {
      fetchState: (cityId) =>
        new Promise((resolve, reject) => {
          asked.push({
            cityId,
            answer: (s) => (resolve(s), tick()),
            fail: (reason) => (reject(new BackendError(reason)), tick()),
          });
        }),
    },
    unsent,
    onResult,
  });
  /** A purchase that stays out until it's ended. */
  const buy = () => {
    let end = (_error?: Error) => {};
    let check = async () => false;
    const done = sync.purchase((ownCheck) => {
      check = ownCheck;
      return new Promise<void>((resolve, reject) => {
        end = (error) => (error ? reject(error) : resolve());
      });
    });
    return {
      check: () => check(),
      end: async (error?: Error) => {
        end(error);
        await done.catch(() => {});
      },
    };
  };
  return {
    sync,
    asked,
    unsent,
    onResult,
    buy,
    state: () => state,
    change: (patch: Partial<SyncState>) => (state = { ...state, ...patch }),
  };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('the result', () => {
  it('is online once the answer is in the store', async () => {
    const cityTiles = { [HOME]: [], [SECOND]: [] };
    const t = setup({ activeCityId: SECOND, cities: [summary(HOME), summary(SECOND)], cityTiles });
    const result = t.sync.getLatest();
    expect(t.asked[0].cityId).toBe(SECOND);
    await t.asked[0].answer(answer(500, { city_id: SECOND, cities: [city(HOME), city(SECOND)] }));
    expect(await result).toBe('online');
    expect(t.state().balance).toBe(500);
    // Kept for the other cities only: the one on screen has its own.
    expect(t.state().cityTiles).toEqual({ [HOME]: [] });
  });

  it.each([
    ['offline', 'offline'],
    ['profile_missing', 'account_gone'],
    ['unknown', 'failed'],
  ] as const)('of an error (%s) is %s, and nothing changes', async (reason, expected) => {
    const t = setup();
    const before = t.state();
    const result = t.sync.getLatest();
    await t.asked[0].fail(reason);
    expect(await result).toBe(expected);
    expect(t.state()).toBe(before);
    // Whoever asked has the result already.
    expect(t.onResult).not.toHaveBeenCalled();
  });
});

describe('what stays on top of an answer', () => {
  it('is today’s steps, unless they were confirmed before it was asked for', async () => {
    const t = setup({ stepsToday: 900 });
    t.unsent.stepDays.set(TODAY, null);
    void t.sync.getLatest();
    // Confirmed only now, so the answer may not have them.
    t.unsent.stepDays.set(TODAY, t.sync.now());
    await t.asked[0].answer(answer(1, { steps: { [TODAY]: 400 } }));
    expect(t.state().stepsToday).toBe(900);

    void t.sync.getLatest();
    await t.asked[1].answer(answer(2, { steps: { [TODAY]: 400 } }));
    expect(t.state().stepsToday).toBe(400);
    expect(t.unsent.stepDays.size).toBe(0);
  });

  it('is a past day’s steps, by the same rule', async () => {
    const t = setup({ history: { [YESTERDAY]: 900 } });
    t.unsent.stepDays.set(YESTERDAY, null);
    void t.sync.getLatest();
    await t.asked[0].answer(answer(1, { steps: { [YESTERDAY]: 400 } }));
    expect(t.state().history[YESTERDAY]).toBe(900);

    t.unsent.stepDays.set(YESTERDAY, t.sync.now());
    void t.sync.getLatest();
    await t.asked[1].answer(answer(2, { steps: { [YESTERDAY]: 400 } }));
    expect(t.state().history[YESTERDAY]).toBe(400);
  });

  it('is a city change, unless it was confirmed before the answer was asked for', async () => {
    const op: CityOp = { cityId: HOME, op: 'place', itemId: 'lamp-post', x: 2, y: 3 };
    const built = [{ itemId: 'lamp-post' as const, x: 2, y: 3 }];
    const t = setup({ city: built });
    t.unsent.sentCity = [{ op, confirmed: null }];
    void t.sync.getLatest();
    t.unsent.sentCity = [{ op, confirmed: t.sync.now() }];
    await t.asked[0].answer(answer(1));
    expect(t.state().city).toEqual(built);

    void t.sync.getLatest();
    await t.asked[1].answer(answer(2));
    expect(t.state().city).toEqual([]);
    expect(t.unsent.sentCity).toEqual([]);
  });

  it('is every queued city change, after the ones sent before it', async () => {
    const t = setup({ city: [{ itemId: 'bakery', x: 7, y: 7 }] });
    const place: CityOp = { cityId: HOME, op: 'place', itemId: 'bakery', x: 3, y: 3 };
    const move: CityOp = { cityId: HOME, op: 'move', fx: 3, fy: 3, tx: 7, ty: 7 };
    t.unsent.cityOrder.set(place, t.sync.now());
    t.unsent.cityOrder.set(move, t.sync.now());
    t.unsent.sentCity = [{ op: place, confirmed: null }];
    t.change({ pendingCity: [move] });
    void t.sync.getLatest();
    await t.asked[0].answer(answer(1));
    expect(t.state().city).toEqual([{ itemId: 'bakery', x: 7, y: 7 }]);
    // One from before this start has no place in the order: it's the oldest.
    const old: CityOp = { cityId: HOME, op: 'remove', x: 1, y: 1 };
    expect(inOrder([move, place, old], t.unsent)).toEqual([old, place, move]);
  });

  it('is the balance of a step sync that ended after the answer was asked for', async () => {
    const t = setup({ balance: 80 });
    void t.sync.getLatest();
    t.sync.now();
    t.sync.balanceConfirmed();
    await t.asked[0].answer(answer(10));
    expect(t.state().balance).toBe(80);

    void t.sync.getLatest();
    await t.asked[1].answer(answer(90));
    expect(t.state().balance).toBe(90);
  });

  it('is the name, goal and portrait while they wait to be sent', async () => {
    const t = setup({ displayName: 'Bry', goal: 9000, profilePending: true });
    void t.sync.getLatest();
    await t.asked[0].answer(answer(1));
    expect(t.state()).toMatchObject({ displayName: 'Bry', goal: 9000, balance: 1 });

    t.change({ profilePending: false });
    void t.sync.getLatest();
    await t.asked[1].answer(answer(2));
    expect(t.state()).toMatchObject({ displayName: 'Walker', goal: 6000 });
  });

  it('is a notification read on this phone', async () => {
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const notice = { id, kind: 'news', title: 'Hi', body: 'Hello', created_at: '2026-12-01T00:00:00Z', read_at: null };
    const t = setup({ notificationsReadPending: [id] });
    void t.sync.getLatest();
    await t.asked[0].answer(answer(1, { notifications: [notice] }));
    expect(t.state().notifications[0].readAt).not.toBeNull();
  });
});

describe('an answer that is out of date', () => {
  it('is dropped when a newer one is in the store', async () => {
    const t = setup();
    void t.sync.getLatest();
    void t.sync.getLatest();
    await t.asked[1].answer(answer(2));
    await t.asked[0].answer(answer(1));
    expect(t.state().balance).toBe(2);
  });

  it('is fetched again when something changed after it was asked for', async () => {
    const t = setup();
    const result = t.sync.getLatest();
    t.sync.ignoreEarlier();
    await t.asked[0].answer(answer(1));
    expect(await result).toBe('online');
    expect(t.state().balance).toBe(0);
    await soon();
    await t.asked[1].answer(answer(2));
    expect(t.state().balance).toBe(2);
  });

  it('is fetched again at most twice in a row', async () => {
    const t = setup();
    void t.sync.getLatest();
    for (let i = 0; i < 3; i++) {
      t.sync.ignoreEarlier();
      await t.asked[i].answer(answer(1));
      await soon();
    }
    expect(t.asked).toHaveLength(3);
  });

  it('counts from zero again once an answer got in', async () => {
    const t = setup();
    void t.sync.getLatest();
    for (const outdated of [true, true, false]) {
      if (outdated) t.sync.ignoreEarlier();
      await t.asked[t.asked.length - 1].answer(answer(1));
      await soon();
    }
    void t.sync.getLatest();
    t.sync.ignoreEarlier();
    await t.asked[3].answer(answer(2));
    await soon();
    expect(t.asked).toHaveLength(5);
  });

  it('about another city changes everything but the city, which is fetched again', async () => {
    // Another phone deleted a city: two answers, asked for the same one, overtook each other.
    const t = setup({
      cities: [summary(HOME), summary(SECOND)],
      activeCityId: SECOND,
      city: [{ itemId: 'lamp-post', x: 4, y: 4 }],
    });
    void t.sync.getLatest();
    await t.asked[0].answer(
      answer(7, { cities: [city(HOME), city(SECOND)], city: [{ x: 1, y: 1, item_id: 'bakery' }] }),
    );
    expect(t.state()).toMatchObject({
      balance: 7,
      activeCityId: SECOND,
      city: [{ itemId: 'lamp-post', x: 4, y: 4 }],
    });
    await soon();
    expect(t.asked[1].cityId).toBe(SECOND);
  });

  it('takes the city it names when the one on screen is gone', async () => {
    const t = setup({ cities: [summary(HOME), summary(SECOND)], activeCityId: SECOND, cityTiles: { [SECOND]: [] } });
    void t.sync.getLatest();
    await t.asked[0].answer(answer(7));
    expect(t.state().activeCityId).toBe(HOME);
    // Nor are its tiles kept for a city that isn't there.
    expect(t.state().cityTiles).toEqual({});
    await soon();
    expect(t.asked).toHaveLength(1);
  });
});

describe('another account', () => {
  it('never gets an answer that was on its way for the old one', async () => {
    const t = setup();
    void t.sync.getLatest();
    t.sync.forget();
    const fresh = t.change({ balance: 300, cloud: 'connecting' });
    await t.asked[0].answer(answer(9999));
    await soon();
    expect(t.state()).toBe(fresh);
    expect(t.asked).toHaveLength(1);
  });

  it('never gets an answer that a purchase of the old one held back', async () => {
    const t = setup();
    const purchase = t.buy();
    void t.sync.getLatest();
    await t.asked[0].answer(answer(9999));
    t.sync.forget();
    const fresh = t.change({ balance: 300 });
    await purchase.end();
    await soon();
    expect(t.state()).toBe(fresh);
    expect(t.asked).toHaveLength(1);
  });

  it('starts with a full count of fetching again', async () => {
    const t = setup();
    void t.sync.getLatest();
    for (let i = 0; i < 2; i++) {
      t.sync.ignoreEarlier();
      await t.asked[i].answer(answer(1));
      await soon();
    }
    t.sync.forget();
    await t.asked[2].answer(answer(1));
    await soon();
    expect(t.asked).toHaveLength(4);
  });
});

describe('a purchase', () => {
  it('holds an answer back until it ends, while the result is online', async () => {
    const t = setup();
    const purchase = t.buy();
    const result = t.sync.getLatest();
    await t.asked[0].answer(answer(5));
    expect(await result).toBe('online');
    expect(t.state().balance).toBe(0);
    await purchase.end();
    expect(t.state().balance).toBe(5);
    // It may be from before the purchase reached the server.
    await soon();
    expect(t.asked).toHaveLength(2);
  });

  it('never lets an answer from before it in', async () => {
    const t = setup();
    const purchase = t.buy();
    void t.sync.getLatest();
    await t.asked[0].answer(answer(5));
    t.sync.ignoreEarlier();
    t.change({ balance: 40 });
    await purchase.end();
    expect(t.state().balance).toBe(40);
    await soon();
    await t.asked[1].answer(answer(41));
    expect(t.state().balance).toBe(41);
  });

  it('ends after an error too, and passes it on', async () => {
    const t = setup();
    await expect(t.sync.purchase(() => Promise.reject(new Error('lost')))).rejects.toThrow('lost');
    void t.sync.getLatest();
    await t.asked[0].answer(answer(5));
    expect(t.state().balance).toBe(5);
  });

  it('hands back what it returned', async () => {
    expect(await setup().sync.purchase(async () => 'bought')).toBe('bought');
  });

  it('holds answers back until the last one ends', async () => {
    const t = setup();
    const [first, second] = [t.buy(), t.buy()];
    void t.sync.getLatest();
    await t.asked[0].answer(answer(5));
    await first.end();
    expect(t.state().balance).toBe(0);
    await second.end();
    expect(t.state().balance).toBe(5);
  });

  describe('its own check', () => {
    it('takes the answer over while it is still out', async () => {
      const t = setup();
      const purchase = t.buy();
      const checked = purchase.check();
      await t.asked[0].answer(answer(5));
      expect(await checked).toBe(true);
      expect(t.state().balance).toBe(5);
      expect(t.onResult).toHaveBeenCalledWith('online');
      await purchase.end();
    });

    it('uses the answer held back when the server can’t be asked', async () => {
      const t = setup();
      const purchase = t.buy();
      void t.sync.getLatest();
      await t.asked[0].answer(answer(5));
      const checked = purchase.check();
      await t.asked[1].fail('offline');
      expect(await checked).toBe(false);
      expect(t.state().balance).toBe(5);
      expect(t.onResult).toHaveBeenCalledWith('offline');
      await purchase.end();
    });

    it('is held back while another purchase is out', async () => {
      const t = setup();
      const [first, second] = [t.buy(), t.buy()];
      const checked = first.check();
      await t.asked[0].answer(answer(5));
      expect(await checked).toBe(false);
      expect(t.state().balance).toBe(0);
      await first.end();
      await second.end();
      expect(t.state().balance).toBe(5);
    });
  });
});

describe('a live update', () => {
  it('downloads once for several in a row, and reports how it ended', async () => {
    const t = setup();
    t.sync.getLatestSoon();
    await tick(300);
    t.sync.getLatestSoon();
    await tick(300);
    expect(t.asked).toHaveLength(0);
    await tick(100);
    expect(t.asked).toHaveLength(1);
    await t.asked[0].fail('profile_missing');
    expect(t.onResult.mock.calls).toEqual([['account_gone']]);
  });

  it('waits until a purchase has ended', async () => {
    const t = setup();
    const purchase = t.buy();
    t.sync.getLatestSoon();
    await tick(2000);
    expect(t.asked).toHaveLength(0);
    await purchase.end();
    await soon();
    expect(t.asked).toHaveLength(1);
  });

  it('does nothing while the app isn’t online', async () => {
    const t = setup({ cloud: 'offline' });
    t.sync.getLatestSoon();
    await soon();
    expect(t.asked).toHaveLength(0);
  });

  it('is cancelled by a pause', async () => {
    const t = setup();
    t.sync.getLatestSoon();
    t.sync.pause();
    await soon();
    expect(t.asked).toHaveLength(0);
  });
});
