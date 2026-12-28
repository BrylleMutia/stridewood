// The rules for taking over the server's state and for sending what it doesn't have yet, each
// on a fresh module with a fake store and server.
import { rewardKey, streakCard } from '../logic/streakRewards';
import { BackendError, type BackendReason } from './backend';
import { dayKey, initialData, START_GRID, type CityOp, type CitySummary } from './gameLogic';
import type { ServerState } from './serverState';
import { createSync, type StepAnswer, type SyncState } from './sync';

jest.mock('../lib/supabase', () => ({ backendConfigured: true, supabase: {} }));

const HOME = 'home';
const SECOND = 'second';
const TODAY = dayKey();
const now = new Date();
const daysAgo = (n: number) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
const YESTERDAY = daysAgo(1);

const tick = (ms = 0) => jest.advanceTimersByTimeAsync(ms);
/** Past the wait of `getLatestSoon`. */
const soon = () => tick(400);
/** Past the wait before today's steps are sent. */
const walked = () => tick(1200);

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
const place = (x: number, cityId: string | null = HOME): CityOp => ({ cityId, op: 'place', itemId: 'bakery', x, y: x });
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
    haul: { steps: 0, wood: 0 },
    pendingCity: [],
    profilePending: false,
    cityTiles: {},
    notifications: [],
    notificationsReadPending: [],
    ...start,
  };
  /** Every download so far, in the order they were asked for. */
  const asked: { cityId: string | null; answer: (s: ServerState) => Promise<void>; fail: (r: BackendReason) => Promise<void> }[] = [];
  /** Every day's steps so far, in the order they were sent. */
  const sent: {
    day: string;
    steps: number;
    answer: (a?: Partial<StepAnswer>) => Promise<void>;
    fail: (r: BackendReason) => Promise<void>;
  }[] = [];
  /** Every city change, profile save and read so far, in the order they were sent. */
  const calls: { call: string; args: unknown[]; answer: () => Promise<void>; fail: (r: BackendReason) => Promise<void> }[] = [];
  const call =
    (name: string) =>
    (...args: unknown[]) =>
      new Promise<unknown>((resolve, reject) => {
        calls.push({
          call: name,
          args,
          answer: () => (resolve({}), tick()),
          fail: (reason) => (reject(new BackendError(reason)), tick()),
        });
      });
  const onCityNews = jest.fn();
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
      syncSteps: (day, steps) =>
        new Promise((resolve, reject) => {
          sent.push({
            day,
            steps,
            answer: (a) => (resolve({ credited: 0, wood: 0, balance: 0, ...a }), tick()),
            fail: (reason) => (reject(new BackendError(reason)), tick()),
          });
        }),
      placeItem: call('place'),
      removeItem: call('remove'),
      moveItem: call('move'),
      updateProfile: call('profile'),
      markNotificationsRead: call('read'),
    },
    onResult,
    onCityNews,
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
  /** Raises today's steps, like a walk. */
  const walk = (stepsToday: number) => {
    state = { ...state, stepsToday };
    sync.changed({ kind: 'steps', days: [TODAY] });
  };
  /** The same for finished days. */
  const walkedOn = (days: Record<string, number>) => {
    state = { ...state, history: { ...state.history, ...days } };
    sync.changed({ kind: 'steps', days: Object.keys(days) });
  };
  return {
    sync,
    asked,
    sent,
    walk,
    walkedOn,
    sentDays: () => sent.map((s) => s.day),
    calls,
    /** What was sent so far, such as "place 1,1". */
    ops: () => calls.map(({ call, args }) => `${call} ${args.filter((a) => typeof a === 'number').join()}`),
    city: (...ops: CityOp[]) => ops.forEach((op) => sync.changed({ kind: 'city', op })),
    onResult,
    onCityNews,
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
    const t = setup();
    t.walk(900);
    await walked();
    void t.sync.getLatest();
    // Confirmed only now, so the answer may not have them.
    await t.sent[0].answer();
    await t.asked[0].answer(answer(1, { steps: { [TODAY]: 400 } }));
    expect(t.state().stepsToday).toBe(900);

    void t.sync.getLatest();
    await t.asked[1].answer(answer(2, { steps: { [TODAY]: 400 } }));
    expect(t.state().stepsToday).toBe(400);
  });

  it('is a past day’s steps, by the same rule', async () => {
    const t = setup();
    t.walkedOn({ [YESTERDAY]: 900 });
    void t.sync.getLatest();
    await t.asked[0].answer(answer(1, { steps: { [YESTERDAY]: 400 } }));
    expect(t.state().history[YESTERDAY]).toBe(900);

    await t.sent[0].answer();
    void t.sync.getLatest();
    await t.asked[1].answer(answer(2, { steps: { [YESTERDAY]: 400 } }));
    expect(t.state().history[YESTERDAY]).toBe(400);
  });

  it('is a city change, unless it was confirmed before the answer was asked for', async () => {
    const built = [{ itemId: 'bakery' as const, x: 2, y: 2 }];
    const t = setup({ city: built });
    t.city(place(2));
    void t.sync.getLatest();
    await t.calls[0].answer();
    await t.asked[0].answer(answer(1));
    expect(t.state().city).toEqual(built);

    void t.sync.getLatest();
    await t.asked[1].answer(answer(2));
    expect(t.state().city).toEqual([]);
  });

  it('is every queued city change, after the ones sent before it', async () => {
    const t = setup({ city: [{ itemId: 'bakery', x: 7, y: 7 }] });
    t.city(place(3));
    t.change({ cloud: 'connecting' });
    t.city({ cityId: HOME, op: 'move', fx: 3, fy: 3, tx: 7, ty: 7 });
    void t.sync.getLatest();
    await t.asked[0].answer(answer(1));
    expect(t.state().city).toEqual([{ itemId: 'bakery', x: 7, y: 7 }]);
  });

  it('is a queued city change once it went up, until it surely is in the answer', async () => {
    const built = [{ itemId: 'bakery' as const, x: 2, y: 2 }];
    const t = setup({ city: built, pendingCity: [place(2)] });
    t.sync.sendAfterDownload();
    void t.sync.getLatest();
    await tick();
    await t.calls[0].answer();
    expect(t.state().pendingCity).toEqual([]);
    await t.asked[0].answer(answer(1));
    expect(t.state().city).toEqual(built);
  });

  it('is the balance of a step sync that ended after the answer was asked for', async () => {
    const t = setup();
    t.walk(900);
    await walked();
    void t.sync.getLatest();
    await t.sent[0].answer({ balance: 80 });
    await t.asked[0].answer(answer(10));
    expect(t.state().balance).toBe(80);

    void t.sync.getLatest();
    await t.asked[1].answer(answer(90));
    expect(t.state().balance).toBe(90);
  });

  it('is that balance too when more steps were counted while the sync was on its way', async () => {
    const t = setup({ balance: 70 });
    t.walk(100);
    await walked();
    void t.sync.getLatest();
    t.walk(200);
    await t.sent[0].answer({ balance: 80 });
    await t.asked[0].answer(answer(70));
    expect(t.state().balance).toBe(80);
    // Still to be sent: the sync only had the first 100.
    expect(t.sync.hasUnsent()).toBe(true);

    void t.sync.getLatest();
    await t.asked[1].answer(answer(90));
    expect(t.state().balance).toBe(90);
  });

  describe('is the streak of a step sync that ended after the answer was asked for', () => {
    const reward = { days: 5, day: TODAY, wood: 50 };
    const fourDays = { days: 4, last_day: YESTERDAY, rewards: [] };
    const fiveDays = { days: 5, last_day: TODAY, rewards: [reward] };
    /** Only a reward can make the card due here: today's goal card hasn't been closed. */
    const due = (s: SyncState) => streakCard({ ...s, goalCelebratedDay: null });
    /** On the fourth day, with a walk and then a download on their way. */
    const walkThenDownload = async () => {
      const t = setup({ streakInfo: { days: 4, lastDay: YESTERDAY, rewards: [] } });
      t.walk(900);
      await walked();
      void t.sync.getLatest();
      return t;
    };

    it('and a reward’s card comes once', async () => {
      const t = await walkThenDownload();
      await t.sent[0].answer({ streak: fiveDays });
      expect(due(t.state())).toMatchObject({ wood: 50 });

      t.change({ streakSeen: [rewardKey(reward)] });
      await t.asked[0].answer(answer(1, { streak: fourDays }));
      expect(t.state()).toMatchObject({ streakInfo: { days: 5 }, streakSeen: [rewardKey(reward)] });

      void t.sync.getLatest();
      await t.asked[1].answer(answer(2, { streak: fiveDays }));
      expect(due(t.state())).toBeNull();
    });

    it('but not once an answer was asked for later', async () => {
      const t = await walkThenDownload();
      await t.sent[0].answer({ streak: fiveDays });
      t.change({ streakSeen: [rewardKey(reward)] });
      void t.sync.getLatest();
      await t.asked[1].answer(answer(1, { streak: { days: 1, last_day: TODAY, rewards: [] } }));
      expect(t.state()).toMatchObject({ streakInfo: { days: 1 }, streakSeen: [] });
    });

    it('but not when that sync brought none, from an older server', async () => {
      const t = await walkThenDownload();
      await t.sent[0].answer({ balance: 80 });
      await t.asked[0].answer(answer(1, { streak: fiveDays }));
      expect(t.state()).toMatchObject({ balance: 80, streakInfo: { days: 5 } });
      expect(due(t.state())).toMatchObject({ wood: 50 });
    });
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

  it('doesn’t wait for a purchase of the old one', async () => {
    const t = setup();
    const purchase = t.buy();
    t.sync.forget();
    void t.sync.getLatest();
    await t.asked[0].answer(answer(300));
    expect(t.state().balance).toBe(300);
    await purchase.end();
    await soon();
    expect(t.asked).toHaveLength(1);
  });

  it('still waits for its own purchase when one of the old one ends', async () => {
    const t = setup();
    const old = t.buy();
    t.sync.forget();
    const own = t.buy();
    void t.sync.getLatest();
    await old.end();
    await t.asked[0].answer(answer(300));
    expect(t.state().balance).toBe(0);
    await own.end();
    expect(t.state().balance).toBe(300);
  });

  it.each(['offline', 'profile_missing'] as const)('never hears that the old one’s purchase check failed (%s)', async (reason) => {
    const t = setup();
    const purchase = t.buy();
    const checked = purchase.check();
    t.sync.forget();
    const fresh = t.change({ balance: 300 });
    await t.asked[0].fail(reason);
    await expect(checked).resolves.toBe(false);
    expect(t.onResult).not.toHaveBeenCalled();
    expect(t.state()).toBe(fresh);
    await purchase.end();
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

describe('sending steps', () => {
  it('waits a moment and sends today’s newest total once', async () => {
    const t = setup();
    t.walk(100);
    await tick(1000);
    t.walk(250);
    await tick(1000);
    expect(t.sent).toHaveLength(0);
    expect(t.sync.hasUnsent()).toBe(true);
    await tick(200);
    expect(t.sent).toMatchObject([{ day: TODAY, steps: 250 }]);
    expect(t.sync.hasUnsent()).toBe(true);
    await t.sent[0].answer();
    expect(t.sync.hasUnsent()).toBe(false);
  });

  it('puts what the server credited in the store', async () => {
    const t = setup({ haul: { steps: 100, wood: 9 } });
    t.walk(900);
    await walked();
    await t.sent[0].answer({ credited: 900, wood: 88, balance: 388, streak: { days: 3, last_day: TODAY, rewards: [] } });
    expect(t.state()).toMatchObject({ balance: 388, haul: { steps: 1000, wood: 97 }, streakInfo: { days: 3 } });
  });

  it('sends past days at once, the oldest first and one at a time', async () => {
    const t = setup();
    t.walkedOn({ [daysAgo(2)]: 4000, [YESTERDAY]: 3000 });
    expect(t.sentDays()).toEqual([daysAgo(2)]);
    await t.sent[0].answer();
    expect(t.sent[1]).toMatchObject({ day: YESTERDAY, steps: 3000 });
  });

  it('sends nothing while the app isn’t online, and keeps it unsent', async () => {
    const t = setup({ cloud: 'offline' });
    t.walkedOn({ [YESTERDAY]: 3000 });
    t.walk(500);
    await walked();
    expect(t.sent).toHaveLength(0);
    expect(t.sync.hasUnsent()).toBe(true);
  });

  it('keeps a day unsent when more steps were counted while it was on its way', async () => {
    const t = setup();
    t.walk(500);
    await walked();
    t.change({ stepsToday: 700 });
    await t.sent[0].answer();
    expect(t.sync.hasUnsent()).toBe(true);
    void t.sync.sendSteps();
    expect(t.sent[1]).toMatchObject({ day: TODAY, steps: 700 });
  });

  it('sends today along without new steps: a lowered goal can complete a streak', async () => {
    const t = setup({ stepsToday: 5000 });
    t.sync.changed({ kind: 'profile', values: { goal: 5000 } });
    await t.calls[0].answer();
    expect(t.sync.hasUnsent()).toBe(true);
    await walked();
    expect(t.sent).toMatchObject([{ day: TODAY, steps: 5000 }]);
  });

  it('sends days that failed again, the oldest first and before today', async () => {
    const t = setup();
    t.walkedOn({ [daysAgo(2)]: 4000 });
    t.walkedOn({ [daysAgo(4)]: 1000, [daysAgo(3)]: 2000 });
    await t.sent[0].fail('unknown');
    await t.sent[1].fail('unknown');
    // One failure doesn't hold up the next day.
    await t.sent[2].fail('unknown');
    expect(t.onResult).not.toHaveBeenCalled();
    t.walk(100);
    await walked();
    for (let i = 3; i < 7; i++) await t.sent[i].answer();
    expect(t.sentDays().slice(3)).toEqual([daysAgo(4), daysAgo(3), daysAgo(2), TODAY]);
    expect(t.sync.hasUnsent()).toBe(false);
  });

  it('stops when the phone is offline, and says so', async () => {
    const t = setup();
    t.walkedOn({ [daysAgo(2)]: 4000, [YESTERDAY]: 3000 });
    await t.sent[0].fail('offline');
    expect(t.onResult.mock.calls).toEqual([['offline']]);
    expect(t.sent).toHaveLength(1);
    expect(t.sync.hasUnsent()).toBe(true);
  });

  describe('while another is on its way', () => {
    /** Today at 100 steps, sent but not answered; then on to 200. */
    const walkOn = async () => {
      const t = setup({ balance: 70 });
      t.walk(100);
      await walked();
      t.walk(200);
      return t;
    };

    it('waits for its answer, so the Wood can’t go back to an older number', async () => {
      const t = await walkOn();
      await tick(5000);
      expect(t.sent).toHaveLength(1);
      expect(t.sync.hasUnsent()).toBe(true);
      await t.sent[0].answer({ credited: 100, wood: 10, balance: 80 });
      // Counted while waiting: only the newest total goes up.
      t.walk(250);
      await walked();
      expect(t.sent.slice(1)).toMatchObject([{ day: TODAY, steps: 250 }]);
      await t.sent[1].answer({ credited: 150, wood: 15, balance: 95 });
      expect(t.state()).toMatchObject({ balance: 95, haul: { steps: 250, wood: 25 } });
      expect(t.sync.hasUnsent()).toBe(false);
    });

    it('loses no steps when that one fails', async () => {
      const t = await walkOn();
      await t.sent[0].fail('unknown');
      await walked();
      expect(t.sent[1]).toMatchObject({ day: TODAY, steps: 200 });
    });

    it('goes out right after it for a purchase, which waits for both', async () => {
      const t = await walkOn();
      const ready = jest.fn();
      void t.sync.sendSteps().then(ready);
      await tick();
      expect(t.sent).toHaveLength(1);
      await t.sent[0].answer({ balance: 80 });
      expect(t.sent[1]).toMatchObject({ day: TODAY, steps: 200 });
      expect(ready).not.toHaveBeenCalled();
      await t.sent[1].answer({ balance: 90 });
      expect(ready).toHaveBeenCalled();
      expect(t.state().balance).toBe(90);
      await walked();
      expect(t.sent).toHaveLength(2);
    });

    it('isn’t needed for a purchase when that one had every step', async () => {
      const t = setup();
      t.walk(100);
      await walked();
      const ready = jest.fn();
      void t.sync.sendSteps().then(ready);
      await tick();
      expect(ready).not.toHaveBeenCalled();
      await t.sent[0].answer({ balance: 80 });
      expect(ready).toHaveBeenCalled();
      expect(t.sent).toHaveLength(1);
    });

    it('waits while connecting too, and then has the newest total', async () => {
      const t = await walkOn();
      t.change({ cloud: 'connecting' });
      const sending = t.sync.sendBeforeDownload();
      await tick();
      expect(t.sent).toHaveLength(1);
      t.change({ stepsToday: 300 });
      await t.sent[0].answer({ balance: 80 });
      expect(t.sent[1]).toMatchObject({ day: TODAY, steps: 300 });
      await t.sent[1].answer({ balance: 100 });
      await sending;
    });

    it('doesn’t wait for one of another account, and is dropped when it was that account’s', async () => {
      const t = await walkOn();
      void t.sync.sendBeforeDownload();
      t.sync.forget();
      t.change({ stepsToday: 0, balance: 300 });
      t.walk(40);
      await walked();
      expect(t.sent.slice(1)).toMatchObject([{ day: TODAY, steps: 40 }]);
      await t.sent[0].answer({ balance: 80 });
      expect(t.state().balance).toBe(300);
      await t.sent[1].answer({ balance: 304 });
      await tick(5000);
      expect(t.sent).toHaveLength(2);
      expect(t.state().balance).toBe(304);
    });
  });

  // The server may have handled either one first, so neither answer says how much Wood there is now.
  describe('that overlap a purchase', () => {
    const reward = { days: 5, day: TODAY, wood: 50 };
    const fiveDays = { days: 5, last_day: TODAY, rewards: [reward] };
    /** A purchase on its way, and then steps. */
    const buyAndWalk = async () => {
      const t = setup({ balance: 1000 });
      const purchase = t.buy();
      t.walk(100);
      await walked();
      const bought = async (balance: number) => {
        t.sync.ignoreEarlier();
        t.change({ balance });
        await purchase.end();
      };
      return { t, purchase, bought };
    };

    it('don’t put back the Wood from before it, and a download brings the right number', async () => {
      const { t, bought } = await buyAndWalk();
      await bought(700);
      await t.sent[0].answer({ credited: 100, wood: 10, balance: 1010, streak: fiveDays });
      // The streak comes with its Wood: alone, its reward would be taken off the Wood shown.
      expect(t.state()).toMatchObject({ balance: 700, haul: { steps: 100, wood: 10 }, streakInfo: null });
      expect(t.sync.hasUnsent()).toBe(false);
      await soon();
      await t.asked[0].answer(answer(760, { steps: { [TODAY]: 100 }, streak: fiveDays }));
      expect(t.state()).toMatchObject({ balance: 760, stepsToday: 100, streakInfo: { days: 5 } });
    });

    it('don’t lose their Wood when they were answered before it', async () => {
      const { t, bought } = await buyAndWalk();
      await t.sent[0].answer({ credited: 100, wood: 10, balance: 710 });
      await bought(700);
      expect(t.state()).toMatchObject({ balance: 700, haul: { steps: 100, wood: 10 } });
      await soon();
      await t.asked[0].answer(answer(710));
      expect(t.state().balance).toBe(710);
    });

    it('don’t count over its own check', async () => {
      const { t, purchase } = await buyAndWalk();
      void purchase.check();
      await t.sent[0].answer({ balance: 1010 });
      await t.asked[0].answer(answer(710));
      expect(t.state().balance).toBe(710);
      await purchase.end();
    });

    it('bring their Wood again once they’re sent after it', async () => {
      const { t, bought } = await buyAndWalk();
      await bought(700);
      await t.sent[0].answer({ balance: 1010 });
      t.walk(200);
      await walked();
      await t.sent[1].answer({ balance: 720 });
      expect(t.state().balance).toBe(720);
    });
  });

  describe('a day the server refuses', () => {
    it('is given up when it’s in the past', async () => {
      const t = setup();
      t.walkedOn({ [daysAgo(7)]: 4000 });
      await t.sent[0].fail('day_out_of_range');
      expect(t.sync.hasUnsent()).toBe(false);
      void t.sync.getLatest();
      await t.asked[0].answer(answer(1, { steps: { [daysAgo(7)]: 50 } }));
      expect(t.state().history[daysAgo(7)]).toBe(50);
    });

    it('stays unsent when it’s today, also when nothing was counted since the start', async () => {
      const t = setup({ stepsToday: 800 });
      const sending = t.sync.sendBeforeDownload();
      await t.sent[0].fail('day_out_of_range');
      await sending;
      expect(t.sync.hasUnsent()).toBe(true);
      void t.sync.getLatest();
      await t.asked[0].answer(answer(1));
      expect(t.state().stepsToday).toBe(800);
    });
  });

  it('sends steps counted while connecting as soon as the app is online', async () => {
    const t = setup({ cloud: 'connecting' });
    t.walk(500);
    t.change({ cloud: 'online' });
    t.sync.sendAfterDownload();
    expect(t.sent).toMatchObject([{ day: TODAY, steps: 500 }]);
  });

  describe('without the timer', () => {
    it('sends what is unsent once', async () => {
      const t = setup();
      t.walk(500);
      const sending = t.sync.sendSteps();
      expect(t.sent).toMatchObject([{ day: TODAY, steps: 500 }]);
      await t.sent[0].answer();
      await sending;
      await walked();
      expect(t.sent).toHaveLength(1);
    });

    it('asks nothing when everything is sent', async () => {
      const t = setup({ stepsToday: 500 });
      await t.sync.sendSteps();
      expect(t.sent).toHaveLength(0);
    });
  });

  describe('while connecting', () => {
    it('sends every day of the last 8 that has steps, whatever the status', async () => {
      const history = { [daysAgo(8)]: 1, [daysAgo(7)]: 7000, [YESTERDAY]: 3000, [daysAgo(2)]: 0 };
      const t = setup({ cloud: 'connecting', history, stepsToday: 200 });
      const sending = t.sync.sendBeforeDownload();
      for (let i = 0; i < 3; i++) await t.sent[i].answer();
      await sending;
      expect(t.sent.map(({ day, steps }) => [day, steps])).toEqual([
        [daysAgo(7), 7000],
        [YESTERDAY, 3000],
        [TODAY, 200],
      ]);
    });

    it('skips a refused day, and passes any other error on', async () => {
      const t = setup({ cloud: 'connecting', history: { [daysAgo(7)]: 7000, [YESTERDAY]: 3000 }, stepsToday: 200 });
      const failed = expect(t.sync.sendBeforeDownload()).rejects.toMatchObject({ reason: 'unknown' });
      await t.sent[0].fail('day_out_of_range');
      await t.sent[1].fail('unknown');
      await failed;
      expect(t.sent).toHaveLength(2);
    });
  });
});

describe('unsent steps', () => {
  it('of another account are forgotten, and their Wood never arrives', async () => {
    const t = setup();
    t.walk(500);
    await walked();
    t.sync.forget();
    expect(t.sync.hasUnsent()).toBe(false);
    const fresh = t.change({ stepsToday: 0, balance: 300 });
    await t.sent[0].answer({ credited: 500, wood: 50, balance: 9999 });
    expect(t.state()).toBe(fresh);
  });

  it.each(['answer', 'refuse'] as const)('of the new account aren’t settled by an old request (%s)', async (how) => {
    const t = setup();
    t.walkedOn({ [YESTERDAY]: 500 });
    t.sync.forget();
    t.change({ cloud: 'connecting' });
    t.walkedOn({ [YESTERDAY]: 400 });
    if (how === 'answer') await t.sent[0].answer();
    else await t.sent[0].fail('day_out_of_range');
    expect(t.sync.hasUnsent()).toBe(true);
  });

  it('of today aren’t made by a refusal for the old account', async () => {
    const t = setup();
    t.walk(500);
    await walked();
    t.sync.forget();
    await t.sent[0].fail('day_out_of_range');
    expect(t.sync.hasUnsent()).toBe(false);
  });

  it('are forgotten with the progress, as are answers from before', async () => {
    const t = setup({ cloud: 'connecting' });
    t.walkedOn({ [YESTERDAY]: 500 });
    void t.sync.getLatest();
    t.sync.forgetProgress();
    t.change({ history: {}, cloud: 'online' });
    expect(t.sync.hasUnsent()).toBe(false);
    await t.asked[0].answer(answer(9999));
    expect(t.state().balance).toBe(0);
    await soon();
    expect(t.asked).toHaveLength(2);
  });

  it('aren’t sent any more, nor is anything downloaded, once it’s quiet', async () => {
    const t = setup();
    t.walk(500);
    t.sync.getLatestSoon();
    await t.sync.quiet();
    await walked();
    expect(t.sent).toHaveLength(0);
    expect(t.asked).toHaveLength(0);
    expect(t.sync.hasUnsent()).toBe(true);
  });
});

describe('sending city changes', () => {
  it('sends one at once, and it’s unsent until the server answers', async () => {
    const t = setup();
    t.city({ cityId: SECOND, op: 'move', fx: 1, fy: 2, tx: 3, ty: 4 }, { cityId: HOME, op: 'remove', x: 5, y: 6 });
    expect(t.calls.map((c) => [c.call, ...c.args])).toEqual([
      ['move', SECOND, 1, 2, 3, 4],
      ['remove', HOME, 5, 6],
    ]);
    await t.calls[0].answer();
    expect(t.sync.hasUnsent()).toBe(true);
    await t.calls[1].answer();
    expect(t.sync.hasUnsent()).toBe(false);
    expect(t.onCityNews).not.toHaveBeenCalled();
  });

  it('queues them while offline, in order, and says so once', () => {
    const t = setup({ cloud: 'offline' });
    t.city(place(1), place(2));
    expect(t.calls).toHaveLength(0);
    expect(t.state().pendingCity).toEqual([place(1), place(2)]);
    expect(t.sync.hasUnsent()).toBe(true);
    expect(t.onCityNews.mock.calls).toEqual([['saved_on_phone']]);
  });

  it('queues them while connecting without a word', () => {
    const t = setup({ cloud: 'connecting' });
    t.city(place(1));
    expect(t.state().pendingCity).toEqual([place(1)]);
    expect(t.onCityNews).not.toHaveBeenCalled();
  });

  it('queues ones whose connection failed where they belong', async () => {
    const t = setup({ pendingCity: [] });
    t.onResult.mockImplementation(() => t.change({ cloud: 'offline' }));
    t.city(place(1), place(2));
    await t.calls[1].fail('offline');
    t.city(place(3));
    await t.calls[0].fail('offline');
    expect(t.state().pendingCity).toEqual([place(1), place(2), place(3)]);
    expect(t.onResult).toHaveBeenCalledWith('offline');
    expect(t.onCityNews.mock.calls).toEqual([['saved_on_phone']]);
  });

  it('drops a refused one and loads the server’s city', async () => {
    const t = setup({ city: [{ itemId: 'bakery', x: 1, y: 1 }] });
    t.city(place(1));
    await t.calls[0].fail('tile_occupied');
    expect(t.onCityNews.mock.calls).toEqual([['refused']]);
    expect(t.sync.hasUnsent()).toBe(false);
    await t.asked[0].answer(answer(1));
    expect(t.state().city).toEqual([]);
    expect(t.onResult).toHaveBeenCalledWith('online');
  });

  describe('the queue', () => {
    it('goes up one at a time, and new changes join it', async () => {
      const t = setup({ pendingCity: [place(1)] });
      t.city(place(2));
      await tick();
      expect(t.ops()).toEqual(['place 1,1']);
      t.city(place(3));
      await t.calls[0].answer();
      expect(t.ops()).toEqual(['place 1,1', 'place 2,2']);
      await t.calls[1].answer();
      await t.calls[2].answer();
      expect(t.ops()).toEqual(['place 1,1', 'place 2,2', 'place 3,3']);
      expect(t.sync.hasUnsent()).toBe(false);
    });

    it('waits for changes already on their way', async () => {
      const t = setup();
      t.city(place(1));
      t.change({ cloud: 'connecting' });
      t.city(place(2));
      void t.sync.sendBeforeDownload();
      await tick();
      expect(t.ops()).toEqual(['place 1,1']);
      await t.calls[0].answer();
      expect(t.ops()).toEqual(['place 1,1', 'place 2,2']);
    });

    it('reloads the city once when one was refused, after the rest went up', async () => {
      const t = setup({ pendingCity: [place(1), place(2)] });
      t.sync.sendAfterDownload();
      await tick();
      await t.calls[0].fail('tile_occupied');
      expect(t.onCityNews).not.toHaveBeenCalled();
      await t.calls[1].answer();
      expect(t.onCityNews.mock.calls).toEqual([['refused']]);
      expect(t.asked).toHaveLength(1);
    });

    it('stops when the connection fails, and keeps the rest', async () => {
      const t = setup({ pendingCity: [place(1), place(2)] });
      t.onResult.mockImplementation(() => t.change({ cloud: 'offline' }));
      t.sync.sendAfterDownload();
      await tick();
      await t.calls[0].fail('offline');
      expect(t.calls).toHaveLength(1);
      expect(t.state()).toMatchObject({ cloud: 'offline', pendingCity: [place(1), place(2)] });
      expect(t.onCityNews.mock.calls).toEqual([['saved_on_phone']]);
    });

    it('leaves the rest to the next connect when the app isn’t online any more', async () => {
      const t = setup({ pendingCity: [place(1), place(2)] });
      t.sync.sendAfterDownload();
      await tick();
      t.change({ cloud: 'connecting' });
      const connecting = t.sync.sendBeforeDownload();
      await tick();
      // Not sent a second time while its answer is out.
      expect(t.ops()).toEqual(['place 1,1']);
      await t.calls[0].answer();
      expect(t.ops()).toEqual(['place 1,1', 'place 2,2']);
      await t.calls[1].answer();
      await connecting;
      expect(t.state().pendingCity).toEqual([]);
    });

    it('stops after the one on its way when the app went offline', async () => {
      const t = setup({ pendingCity: [place(1), place(2)] });
      t.sync.sendAfterDownload();
      await tick();
      t.change({ cloud: 'offline' });
      await t.calls[0].answer();
      expect(t.ops()).toEqual(['place 1,1']);
      expect(t.state().pendingCity).toEqual([place(2)]);
    });

    it('goes up again the next time there is one', async () => {
      const t = setup({ pendingCity: [place(1)] });
      t.sync.sendAfterDownload();
      await tick();
      await t.calls[0].answer();
      t.change({ pendingCity: [place(2)] });
      t.sync.sendAfterDownload();
      await tick();
      expect(t.ops()).toEqual(['place 1,1', 'place 2,2']);
    });

    it('leaves a failure to the connect that began meanwhile', async () => {
      const t = setup({ pendingCity: [place(1)] });
      t.sync.sendAfterDownload();
      await tick();
      t.change({ cloud: 'connecting' });
      await t.calls[0].fail('offline');
      expect(t.onResult).not.toHaveBeenCalled();
      expect(t.state().pendingCity).toEqual([place(1)]);
    });
  });

  describe('while connecting', () => {
    it('sends changes from before the app was closed, in order', async () => {
      const t = setup({ cloud: 'connecting', pendingCity: [place(1), place(2)] });
      const connecting = t.sync.sendBeforeDownload();
      await tick();
      await t.calls[0].answer();
      await t.calls[1].answer();
      // Nobody was told about them since the start.
      expect(await connecting).toBe(0);
      expect(t.ops()).toEqual(['place 1,1', 'place 2,2']);
      expect(t.state().pendingCity).toEqual([]);
    });

    it('counts the ones the player was told about, and tells again the next time', async () => {
      const t = setup({ cloud: 'offline' });
      t.city(place(1), place(2));
      t.change({ cloud: 'connecting' });
      const connecting = t.sync.sendBeforeDownload();
      await tick();
      // Refused ones are dropped quietly: the download that follows puts the city right.
      await t.calls[0].fail('tile_occupied');
      await t.calls[1].answer();
      expect(await connecting).toBe(2);
      expect(t.onCityNews).toHaveBeenCalledTimes(1);
      t.change({ cloud: 'online' });
      t.sync.sendAfterDownload();

      t.change({ cloud: 'offline' });
      t.city(place(3));
      expect(t.onCityNews).toHaveBeenCalledTimes(2);
    });

    it('stops without a connection, and keeps everything', async () => {
      const t = setup({ cloud: 'connecting', pendingCity: [place(1), place(2)] });
      const failed = expect(t.sync.sendBeforeDownload()).rejects.toMatchObject({ reason: 'offline' });
      await tick();
      await t.calls[0].fail('offline');
      await failed;
      expect(t.state().pendingCity).toEqual([place(1), place(2)]);
    });
  });

  it('are settled once none is on its way, sent alone or from the queue', async () => {
    const t = setup();
    const done = jest.fn();
    t.city(place(1));
    void t.sync.settled().then(done);
    await tick();
    expect(done).not.toHaveBeenCalled();
    await t.calls[0].answer();
    expect(done).toHaveBeenCalledTimes(1);

    t.change({ pendingCity: [place(2)] });
    t.city(place(3));
    void t.sync.settled().then(done);
    await tick();
    await t.calls[1].answer();
    expect(done).toHaveBeenCalledTimes(1);
    await t.calls[2].answer();
    expect(done).toHaveBeenCalledTimes(2);
  });

  it('of a cleared city are dropped, sent or queued', async () => {
    const t = setup({ cities: [summary(HOME), summary(SECOND)], city: [{ itemId: 'bakery', x: 1, y: 1 }] });
    t.city(place(1));
    t.change({ cloud: 'connecting' });
    // No city id: the first one.
    t.city(place(2), place(3, null), place(4, SECOND));
    void t.sync.getLatest();
    t.sync.cityCleared(HOME);
    expect(t.state().pendingCity).toEqual([place(4, SECOND)]);
    t.change({ city: [], cloud: 'online' });
    // From before the city was cleared: fetched again.
    await t.asked[0].answer(answer(1));
    expect(t.state().balance).toBe(0);
    await soon();
    // Built on another phone meanwhile.
    const elsewhere = [{ x: 9, y: 9, item_id: 'lamp-post' }];
    await t.asked[1].answer(answer(2, { cities: [city(HOME), city(SECOND)], city: elsewhere }));
    expect(t.state()).toMatchObject({ balance: 2, city: [{ itemId: 'lamp-post', x: 9, y: 9 }] });
  });

  it('of a deleted city leave the queue, and earlier answers don’t count', async () => {
    const t = setup({ cloud: 'connecting', cities: [summary(HOME), summary(SECOND)] });
    t.city(place(1), place(2, SECOND));
    void t.sync.getLatest();
    t.sync.cityDeleted(SECOND);
    expect(t.state().pendingCity).toEqual([place(1)]);
    await t.asked[0].answer(answer(1));
    expect(t.state().balance).toBe(0);
  });

  it('aren’t brought back when their city was cleared while they were on their way', async () => {
    const t = setup({ pendingCity: [place(1), place(2, SECOND)], cities: [summary(HOME), summary(SECOND)] });
    t.sync.sendAfterDownload();
    await tick();
    t.sync.cityCleared(HOME);
    void t.sync.getLatest();
    await t.calls[0].answer();
    // The one after it is sent and removed, not the one that is gone.
    expect(t.calls[1].args[0]).toBe(SECOND);
    expect(t.state().pendingCity).toEqual([place(2, SECOND)]);
    // With a building from another phone.
    const elsewhere = [{ x: 9, y: 9, item_id: 'lamp-post' }];
    await t.asked[0].answer(answer(1, { cities: [city(HOME), city(SECOND)], city: elsewhere }));
    expect(t.state().city).toEqual([{ itemId: 'lamp-post', x: 9, y: 9 }]);
  });
});

describe('the profile', () => {
  const save = (t: ReturnType<typeof setup>, goal: number) => t.sync.changed({ kind: 'profile', values: { goal } });
  const goals = (t: ReturnType<typeof setup>) => t.calls.map((c) => (c.args[0] as { goal: number }).goal);

  it('is saved with all its values and today’s date, and unsent until the server has it', async () => {
    const t = setup({ displayName: 'Bry' });
    save(t, 9000);
    expect(t.state()).toMatchObject({ goal: 9000, profilePending: true });
    expect(t.calls[0]).toMatchObject({ call: 'profile', args: [{ displayName: 'Bry', goal: 9000, day: TODAY }] });
    expect(t.sync.hasUnsent()).toBe(true);
    await t.calls[0].answer();
    expect(t.sync.hasUnsent()).toBe(false);
  });

  it('goes out one save at a time, and only the newest values follow', async () => {
    const t = setup();
    for (const goal of [7000, 7500, 8000]) save(t, goal);
    expect(goals(t)).toEqual([7000]);
    await t.calls[0].answer();
    expect(goals(t)).toEqual([7000, 8000]);
    expect(t.state().profilePending).toBe(true);
    await t.calls[1].answer();
    expect(t.state()).toMatchObject({ goal: 8000, profilePending: false });
    save(t, 8500);
    expect(goals(t)).toEqual([7000, 8000, 8500]);
  });

  it('waits while the app isn’t online, and goes up once it is', async () => {
    const t = setup({ cloud: 'offline' });
    save(t, 9000);
    expect(t.calls).toHaveLength(0);
    t.change({ cloud: 'online' });
    t.sync.sendAfterDownload();
    expect(goals(t)).toEqual([9000]);
  });

  it('stays unsent without a connection, and isn’t tried again by itself', async () => {
    const t = setup();
    t.onResult.mockImplementation(() => t.change({ cloud: 'offline' }));
    save(t, 9000);
    await t.calls[0].fail('offline');
    expect(t.onResult.mock.calls).toEqual([['offline']]);
    expect(t.state().profilePending).toBe(true);
    expect(t.calls).toHaveLength(1);
  });

  it('is given up when the server refuses it', async () => {
    const t = setup();
    save(t, 9000);
    await t.calls[0].fail('unknown');
    expect(t.state().profilePending).toBe(false);
  });

  it('makes an answer from before the save out of date', async () => {
    const t = setup();
    save(t, 9000);
    void t.sync.getLatest();
    await t.calls[0].answer();
    await t.asked[0].answer(answer(1));
    expect(t.state()).toMatchObject({ goal: 9000, balance: 0 });
  });

  it('sends no steps when the goal isn’t reached', async () => {
    const t = setup({ stepsToday: 5000 });
    save(t, 9000);
    await t.calls[0].answer();
    await walked();
    expect(t.sent).toHaveLength(0);
  });

  it('on its way holds up a connect', async () => {
    const t = setup();
    save(t, 9000);
    const done = jest.fn();
    void t.sync.sendBeforeDownload().then(done);
    await tick();
    expect(done).not.toHaveBeenCalled();
    await t.calls[0].answer();
    expect(done).toHaveBeenCalled();
  });

  it.each(['answer', 'refuse'] as const)('of the new account isn’t settled by an old save (%s)', async (how) => {
    const t = setup();
    save(t, 9000);
    t.sync.forget();
    t.change({ cloud: 'connecting' });
    save(t, 9000);
    if (how === 'answer') await t.calls[0].answer();
    else await t.calls[0].fail('unknown');
    expect(t.state().profilePending).toBe(true);
  });
});

describe('read notifications', () => {
  const notice = (id: string) => ({ id, kind: 'news', title: 'Hi', body: 'Hello', link: null, createdAt: '2026-12-01', readAt: null });
  const start = { notifications: [notice('a'), notice('b')] as SyncState['notifications'] };
  const read = (t: ReturnType<typeof setup>, id: string) => t.sync.changed({ kind: 'read', id });

  it('are read at once, and unsent until the server has them', async () => {
    const t = setup(start);
    read(t, 'a');
    expect(t.state().notifications.map((n) => !!n.readAt)).toEqual([true, false]);
    expect(t.calls[0]).toMatchObject({ call: 'read', args: [['a']] });
    // Read while the first one is on its way.
    t.change({ cloud: 'connecting' });
    read(t, 'b');
    expect(t.calls).toHaveLength(1);
    await t.calls[0].answer();
    expect(t.state().notificationsReadPending).toEqual(['b']);
    expect(t.sync.hasUnsent()).toBe(true);
  });

  it('stay unsent without a connection, and go up with the next one', async () => {
    const t = setup(start);
    read(t, 'a');
    await t.calls[0].fail('offline');
    expect(t.onResult.mock.calls).toEqual([['offline']]);
    expect(t.state().notificationsReadPending).toEqual(['a']);
    t.sync.sendAfterDownload();
    await t.calls[1].answer();
    expect(t.sync.hasUnsent()).toBe(false);
  });

  it('are given up when the server refuses them', async () => {
    const t = setup(start);
    read(t, 'a');
    await t.calls[0].fail('unknown');
    expect(t.state().notificationsReadPending).toEqual([]);
  });
});

describe('everything unsent', () => {
  const start = { profilePending: true, notificationsReadPending: ['a'] };

  it('goes up before a sign-out: the profile, steps, reads, then city changes on their way', async () => {
    const t = setup(start);
    t.city(place(1));
    t.walk(500);
    const done = jest.fn();
    void t.sync.sendAll().then(done);
    expect(t.calls.map((c) => c.call)).toEqual(['place', 'profile']);
    await t.calls[1].answer();
    await t.sent[0].answer();
    await t.calls[2].answer();
    expect(t.calls[2].call).toBe('read');
    expect(done).not.toHaveBeenCalled();
    await t.calls[0].answer();
    expect(done).toHaveBeenCalled();
    expect(t.sync.hasUnsent()).toBe(false);
  });

  it.each([
    [0, 1],
    [1, 0],
  ])('is waited for before the account changes, if it’s on its way (%d first)', async (first, last) => {
    const t = setup();
    t.sync.changed({ kind: 'profile', values: { goal: 9000 } });
    t.city(place(1));
    const done = jest.fn();
    void t.sync.quiet().then(done);
    await t.calls[first].answer();
    expect(done).not.toHaveBeenCalled();
    await t.calls[last].answer();
    expect(done).toHaveBeenCalled();
  });

  it('is forgotten with the progress', () => {
    const t = setup({ ...start, cloud: 'connecting', pendingCity: [place(1)] });
    t.sync.forgetProgress();
    expect(t.state()).toMatchObject({ pendingCity: [], profilePending: false, notificationsReadPending: [] });
    expect(t.sync.hasUnsent()).toBe(false);
  });

  it('is forgotten with the account, city changes on their way too', async () => {
    const t = setup({ ...start, cloud: 'offline', pendingCity: [place(1)] });
    t.city(place(2));
    t.change({ cloud: 'online', pendingCity: [] });
    t.city(place(3));
    t.sync.forget();
    expect(t.state()).toMatchObject({ pendingCity: [], profilePending: false, notificationsReadPending: [] });
    expect(t.sync.hasUnsent()).toBe(false);
    // Nothing of it ends up on top of the new account's city, or holds that one up.
    await t.sync.settled();
    void t.sync.getLatest();
    await t.asked[0].answer(answer(1));
    expect(t.state()).toMatchObject({ balance: 1, city: [] });
    // The new account hears about its own offline changes.
    t.change({ cloud: 'offline' });
    t.city(place(4));
    expect(t.onCityNews).toHaveBeenCalledTimes(2);
  });
});
