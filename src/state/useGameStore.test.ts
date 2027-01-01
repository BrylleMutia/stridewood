// Offline city changes: they must survive until the server has them.
// (jest.mock calls are hoisted above these imports.)

import * as api from './backend';
import { toCache, type CachedData } from './cache';
import { dayKey, initialData } from './gameLogic';
import type { ServerState } from './serverState';
import { askPermission, permissionStatus, pushSupported, pushToken, stopTokenUpdates } from '../lib/notify';
import { DEFAULT_NOTIFY } from '../logic/reminders';
import { setReminderSync } from './reminderSync';
import { setStepResync } from './stepResync';
import { useToastStore } from '../components/ui/toast';
import { useGameStore } from './useGameStore';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// The phone's notification permission; the module itself never loads in tests.
// Push is off by default (like Expo Go); the push tests switch it on.
jest.mock('../lib/notify', () => ({
  askPermission: jest.fn(async () => 'granted'),
  permissionStatus: jest.fn(async () => 'granted'),
  pushSupported: jest.fn(() => false),
  pushToken: jest.fn(async () => null),
  stopTokenUpdates: jest.fn(async () => {}),
}));

// A tiny fake game server: just enough of the backend module for the city queue.
jest.mock('./backend', () => {
  class BackendError extends Error {
    reason: string;
    constructor(reason: string) {
      super(reason);
      this.reason = reason;
    }
  }
  return {
    BackendError,
    ensureSession: jest.fn(),
    getAccountEmail: jest.fn(async () => null),
    verifySignInCode: jest.fn(),
    signOutDevice: jest.fn(async () => {}),
    syncSteps: jest.fn(),
    fetchState: jest.fn(),
    placeItem: jest.fn(),
    removeItem: jest.fn(),
    moveItem: jest.fn(),
    createCity: jest.fn(),
    renameCity: jest.fn(),
    deleteCity: jest.fn(),
    clearCity: jest.fn(),
    expandCity: jest.fn(),
    recycleCards: jest.fn(),
    fetchCity: jest.fn(),
    buyPack: jest.fn(),
    updateProfile: jest.fn(),
    resetProgress: jest.fn(),
    deleteAccount: jest.fn(),
    deleteGuest: jest.fn(async () => {}),
    markNotificationsRead: jest.fn(),
    registerPushToken: jest.fn(async () => null),
    unregisterPushToken: jest.fn(async () => true),
    subscribePlayer: jest.fn(async () => () => {}),
  };
});


const mocked = api as jest.Mocked<typeof api>;
const offline = () => new (api.BackendError as unknown as new (r: string) => Error)('offline');
const flush = () => new Promise((r) => setTimeout(r, 0));
/** A sign-in with no guest to delete. */
const SIGNED_IN = { email: 'bry@example.com', replacedGuest: null };

let serverCity: ServerState['city'];

beforeEach(() => {
  // The live channel lives in module state: close one left open by a previous test.
  useGameStore.getState().pauseLive();
  jest.clearAllMocks();
  serverCity = [];
  mocked.ensureSession.mockResolvedValue('user-1');
  mocked.syncSteps.mockResolvedValue({ day: '', steps: 0, credited: 0, wood: 0, balance: 3000 });
  mocked.placeItem.mockImplementation(async (_city, item_id, x, y) => {
    if (serverCity.some((t) => t.x === x && t.y === y)) {
      throw new (api.BackendError as unknown as new (r: string) => Error)('tile_occupied');
    }
    serverCity.push({ x, y, item_id });
    return { city_id: 'city-1', x, y, item_id };
  });
  mocked.fetchState.mockImplementation(async () => ({
    profile: null,
    steps: {},
    inventory: { bakery: { count: 1, foil: 0 }, 'lamp-post': { count: 1, foil: 0 } },
    city: [...serverCity],
  }));
  useGameStore.setState({
    ...initialData(),
    collection: { bakery: { count: 1, foil: 0 }, 'lamp-post': { count: 1, foil: 0 } },
    city: [],
    pendingCity: [],
    cloud: 'offline',
    onboarded: true,
    haul: { steps: 0, wood: 0 },
    woodDue: false,
    popup: null,
    cityTiles: {},
    notifications: [],
    notificationsReadPending: [],
    pushNews: true,
    pushSent: null,
    accountId: null,
  });
});

it('queues a placement made offline and uploads it on reconnect', async () => {
  expect(useGameStore.getState().placeItem('bakery', 2, 3)).toBe(true);
  expect(mocked.placeItem).not.toHaveBeenCalled();
  expect(useGameStore.getState().pendingCity).toEqual([{ cityId: null, op: 'place', itemId: 'bakery', x: 2, y: 3 }]);

  await useGameStore.getState().connect();

  expect(mocked.placeItem).toHaveBeenCalledWith(null, 'bakery', 2, 3);
  const s = useGameStore.getState();
  expect(s.cloud).toBe('online');
  expect(s.pendingCity).toEqual([]);
  expect(s.city).toEqual([{ itemId: 'bakery', x: 2, y: 3 }]);
});

it('queues a placement whose request is cut off by a lost connection', async () => {
  useGameStore.setState({ cloud: 'online' });
  mocked.placeItem.mockRejectedValueOnce(offline());

  useGameStore.getState().placeItem('lamp-post', 0, 0);
  await flush();

  const s = useGameStore.getState();
  expect(s.cloud).toBe('offline');
  expect(s.city).toEqual([{ itemId: 'lamp-post', x: 0, y: 0 }]);
  expect(s.pendingCity).toEqual([{ cityId: null, op: 'place', itemId: 'lamp-post', x: 0, y: 0 }]);
});

it('keeps queued changes when the reconnect attempt is still offline', async () => {
  useGameStore.getState().placeItem('bakery', 1, 1);
  mocked.ensureSession.mockRejectedValueOnce(offline());

  await useGameStore.getState().connect();

  const s = useGameStore.getState();
  expect(s.cloud).toBe('offline');
  expect(s.pendingCity).toHaveLength(1);
  expect(s.city).toEqual([{ itemId: 'bakery', x: 1, y: 1 }]);
});

it('drops a queued change the server rejects and adopts the server city', async () => {
  // Another device already built on 4,4 while this phone was offline.
  serverCity = [{ x: 4, y: 4, item_id: 'lamp-post' }];
  useGameStore.getState().placeItem('bakery', 4, 4);

  await useGameStore.getState().connect();

  const s = useGameStore.getState();
  expect(s.pendingCity).toEqual([]);
  expect(s.city).toEqual([{ itemId: 'lamp-post', x: 4, y: 4 }]);
});

it('replays placements and removals in order', async () => {
  const store = useGameStore.getState();
  store.placeItem('bakery', 1, 1);
  store.removeAt(1, 1);
  store.placeItem('bakery', 2, 2);
  mocked.removeItem.mockImplementation(async (_city, x, y) => {
    serverCity = serverCity.filter((t) => !(t.x === x && t.y === y));
    return { x, y, item_id: 'bakery' };
  });

  await useGameStore.getState().connect();

  expect(mocked.placeItem.mock.calls).toEqual([
    [null, 'bakery', 1, 1],
    [null, 'bakery', 2, 2],
  ]);
  expect(mocked.removeItem).toHaveBeenCalledWith(null, 1, 1);
  expect(useGameStore.getState().city).toEqual([{ itemId: 'bakery', x: 2, y: 2 }]);
});

describe('moving objects', () => {
  const moveOnServer = async (_city: string | null, fx: number, fy: number, tx: number, ty: number) => {
    const from = serverCity.find((t) => t.x === fx && t.y === fy);
    if (!from) throw new (api.BackendError as unknown as new (r: string) => Error)('tile_empty');
    const to = serverCity.find((t) => t.x === tx && t.y === ty);
    serverCity = serverCity.map((t) =>
      t === from ? { ...t, x: tx, y: ty } : t === to ? { ...t, x: fx, y: fy } : t,
    );
    return { swapped: !!to };
  };

  beforeEach(() => {
    serverCity = [
      { x: 1, y: 1, item_id: 'flower-kiosk' },
      { x: 2, y: 2, item_id: 'lamp-post' },
    ];
    useGameStore.setState({
      city: [
        { itemId: 'flower-kiosk', x: 1, y: 1 },
        { itemId: 'lamp-post', x: 2, y: 2 },
      ],
    });
    mocked.moveItem.mockImplementation(moveOnServer);
  });

  it('moves at once and sends the move to the server', async () => {
    useGameStore.setState({ cloud: 'online' });
    expect(useGameStore.getState().moveItem(1, 1, 2, 2)).toBe(true);
    expect(useGameStore.getState().city).toEqual([
      { itemId: 'flower-kiosk', x: 2, y: 2 },
      { itemId: 'lamp-post', x: 1, y: 1 },
    ]);
    await flush();
    expect(mocked.moveItem).toHaveBeenCalledWith(null, 1, 1, 2, 2);
    expect(useGameStore.getState().pendingCity).toEqual([]);
  });

  it('queues a move made offline and replays it on reconnect', async () => {
    useGameStore.getState().moveItem(1, 1, 5, 5);
    expect(mocked.moveItem).not.toHaveBeenCalled();
    expect(useGameStore.getState().pendingCity).toEqual([{ cityId: null, op: 'move', fx: 1, fy: 1, tx: 5, ty: 5 }]);

    await useGameStore.getState().connect();

    expect(mocked.moveItem).toHaveBeenCalledWith(null, 1, 1, 5, 5);
    expect(useGameStore.getState().pendingCity).toEqual([]);
    expect(useGameStore.getState().city).toEqual(
      expect.arrayContaining([{ itemId: 'flower-kiosk', x: 5, y: 5 }]),
    );
    useGameStore.getState().pauseLive();
  });

  it('refuses a move to the same lot without calling the server', () => {
    useGameStore.setState({ cloud: 'online' });
    expect(useGameStore.getState().moveItem(1, 1, 1, 1)).toBe(false);
    expect(mocked.moveItem).not.toHaveBeenCalled();
  });
});

describe('live sync', () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let nudge: () => void;
  const stop = jest.fn();

  beforeEach(() => {
    mocked.subscribePlayer.mockImplementation(async (_user, onChange) => {
      nudge = onChange;
      return stop;
    });
  });
  afterEach(() => useGameStore.getState().pauseLive());

  it('subscribes on connect and picks up a change from another device', async () => {
    await useGameStore.getState().connect();
    await flush();
    expect(mocked.subscribePlayer).toHaveBeenCalledWith('user-1', expect.any(Function));

    serverCity = [{ x: 6, y: 6, item_id: 'lamp-post' }];
    nudge();
    nudge(); // several nudges per action collapse into one fetch
    await wait(500);

    expect(mocked.fetchState).toHaveBeenCalledTimes(2); // connect + one live refresh
    expect(useGameStore.getState().city).toEqual([{ itemId: 'lamp-post', x: 6, y: 6 }]);
  });

  it('keeps an own placement that the server has not answered yet', async () => {
    await useGameStore.getState().connect();
    await flush();
    let answer!: () => void;
    mocked.placeItem.mockImplementationOnce(
      (_city, item_id, x, y) => new Promise((r) => (answer = () => r({ city_id: 'city-1', x, y, item_id }))),
    );

    useGameStore.getState().placeItem('bakery', 3, 3);
    nudge();
    await wait(500);
    expect(useGameStore.getState().city).toEqual([{ itemId: 'bakery', x: 3, y: 3 }]);
    answer();
  });

  it('closes the channel when paused', async () => {
    await useGameStore.getState().connect();
    await flush();
    useGameStore.getState().pauseLive();
    expect(stop).toHaveBeenCalled();
  });
});

describe('sync notices (toasts)', () => {
  const toasts = () => useToastStore.getState().toasts;

  // A successful connect resets the once-per-offline-stretch flag.
  beforeEach(async () => {
    useGameStore.setState({ cloud: 'offline' });
    await useGameStore.getState().connect();
    useGameStore.getState().pauseLive();
    useToastStore.setState({ toasts: [] });
  });

  it('says once that offline changes are saved, then that they synced', async () => {
    useGameStore.setState({ cloud: 'offline' });
    useGameStore.getState().placeItem('bakery', 1, 1);
    useGameStore.getState().placeItem('lamp-post', 2, 2);
    expect(toasts().map((t) => [t.id, t.type])).toEqual([['city-offline', 'info']]);

    await useGameStore.getState().connect();

    expect(toasts()[0]).toMatchObject({ type: 'success', title: 'Back online', description: '2 city changes synced.' });
    expect(toasts().find((t) => t.id === 'city-offline')?.closing).toBe(true);
  });

  it('stays quiet about changes made while still connecting', async () => {
    useGameStore.setState({ cloud: 'connecting' });
    useGameStore.getState().placeItem('bakery', 1, 1);
    await useGameStore.getState().connect();
    expect(toasts()).toEqual([]);
  });

  it('warns when the server rejects a change', async () => {
    serverCity = [{ x: 4, y: 4, item_id: 'lamp-post' }];
    useGameStore.getState().placeItem('bakery', 4, 4);
    await flush();
    expect(toasts()[0]).toMatchObject({ id: 'city-rejected', type: 'warning' });
  });
});

describe('step goal', () => {
  const serverGoal = (step_goal: number) =>
    mocked.fetchState.mockImplementation(async () => ({
      profile: { display_name: null, step_goal, balance: 3000, lifetime_steps: 0, packs_opened: 0 },
      steps: {},
      inventory: {},
      city: [],
    }) as unknown as ServerState);

  beforeEach(() => useGameStore.setState({ profilePending: false }));

  it('keeps a goal set offline through the next connect and sends it', async () => {
    serverGoal(8000);
    useGameStore.getState().setGoal(10000);
    expect(mocked.updateProfile).not.toHaveBeenCalled();
    expect(useGameStore.getState().profilePending).toBe(true);

    await useGameStore.getState().connect();
    await flush();

    expect(useGameStore.getState().goal).toBe(10000);
    // With today's local day, so the server's row for today follows the new goal (daily_step_goal).
    expect(mocked.updateProfile).toHaveBeenCalledWith(expect.objectContaining({ goal: 10000, day: dayKey() }));
    expect(useGameStore.getState().profilePending).toBe(false);
  });

  it('takes the server goal when nothing is pending', async () => {
    serverGoal(12000);
    await useGameStore.getState().connect();
    expect(useGameStore.getState().goal).toBe(12000);
  });

  it('stays pending when the request is cut off', async () => {
    serverGoal(8000);
    await useGameStore.getState().connect();
    mocked.updateProfile.mockRejectedValueOnce(offline());
    useGameStore.getState().setGoal(9000);
    await flush();
    expect(useGameStore.getState()).toMatchObject({ goal: 9000, profilePending: true, cloud: 'offline' });
  });
});

describe('quick profile changes (#333)', () => {
  type Sent = Parameters<typeof api.updateProfile>[0];
  /** Requests on their way: the server keeps a request's values when it arrives, then answers. */
  let out: { sent: Sent; arrive: () => void; fail: (e: Error) => void }[];
  let server: { goal: number; displayName: string; avatarId: string };
  const refused = () => new (api.BackendError as unknown as new (r: string) => Error)('unknown');
  const serverState = () =>
    ({
      profile: {
        display_name: server.displayName,
        step_goal: server.goal,
        avatar_id: server.avatarId,
        balance: 3000,
        lifetime_steps: 0,
        packs_opened: 0,
      },
      steps: {},
      inventory: {},
      city: [],
    }) as unknown as ServerState;

  /** Lets every request arrive, the newest first: the worst order there is. */
  const arriveNewestFirst = async () => {
    while (out.length > 0) {
      out.pop()!.arrive();
      await flush();
    }
  };

  beforeEach(async () => {
    out = [];
    server = { goal: 8000, displayName: 'Walker', avatarId: 'sprout' };
    mocked.fetchState.mockImplementation(async () => serverState());
    mocked.updateProfile.mockImplementation(
      (sent) =>
        new Promise((resolve, reject) => {
          out.push({
            sent,
            arrive: () => {
              server = { goal: sent.goal, displayName: sent.displayName, avatarId: sent.avatarId };
              resolve({ display_name: sent.displayName, step_goal: sent.goal, avatar_id: sent.avatarId });
            },
            fail: reject,
          });
        }),
    );
    useGameStore.setState({ profilePending: false });
    await useGameStore.getState().connect();
  });

  afterEach(async () => {
    // A request left out would hold back the next test's.
    await arriveNewestFirst();
    mocked.updateProfile.mockReset();
  });

  it('ends on the last of ten quick taps, on the phone and on the server', async () => {
    for (let i = 1; i <= 10; i++) useGameStore.getState().setGoal(8000 - i * 500);
    await arriveNewestFirst();

    expect(server.goal).toBe(3000);
    expect(useGameStore.getState()).toMatchObject({ goal: 3000, profilePending: false });
    // The first tap, then the newest number: the ones between never go out.
    expect(mocked.updateProfile.mock.calls.map(([sent]) => sent.goal)).toEqual([7500, 3000]);

    await useGameStore.getState().connect();
    expect(useGameStore.getState().goal).toBe(3000);
  });

  it('counts every step of the goal, however fast they come (#345)', async () => {
    // Nothing is drawn in between, as when taps come faster than the screen updates.
    const { changeGoal } = useGameStore.getState();
    for (let i = 0; i < 10; i++) changeGoal(-500);
    expect(useGameStore.getState().goal).toBe(3000);
    await arriveNewestFirst();

    expect(server.goal).toBe(3000);
    expect(useGameStore.getState()).toMatchObject({ goal: 3000, profilePending: false });
  });

  it('adds up quick steps in both directions', async () => {
    const { changeGoal } = useGameStore.getState();
    for (const by of [500, 500, -500, 500]) changeGoal(by);
    await arriveNewestFirst();

    expect(server.goal).toBe(9000);
    expect(useGameStore.getState().goal).toBe(9000);
  });

  it.each([
    ['lowest', 2000, -500, 1000],
    ['highest', 29000, 500, 30000],
  ])('stops quick steps at the %s goal', async (_, start, by, end) => {
    useGameStore.setState({ goal: start });
    const { changeGoal } = useGameStore.getState();
    for (let i = 0; i < 5; i++) changeGoal(by);
    await arriveNewestFirst();

    expect(server.goal).toBe(end);
    expect(useGameStore.getState().goal).toBe(end);
  });

  it('ends on the last name and portrait', async () => {
    useGameStore.getState().setDisplayName('Bry');
    useGameStore.getState().setAvatar('curly');
    useGameStore.getState().setDisplayName('Brylle');
    useGameStore.getState().setAvatar('bun');
    await arriveNewestFirst();

    expect(server).toEqual({ goal: 8000, displayName: 'Brylle', avatarId: 'bun' });
    expect(useGameStore.getState()).toMatchObject({ displayName: 'Brylle', avatarId: 'bun', profilePending: false });
  });

  it('ignores a download that began before the goal was saved', async () => {
    let answer!: (s: ServerState) => void;
    const before = serverState();
    mocked.fetchState.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    // A refused city change downloads the state again.
    mocked.placeItem.mockRejectedValueOnce(refused());
    useGameStore.setState({ collection: { bakery: { count: 1, foil: 0 } } });
    useGameStore.getState().placeItem('bakery', 2, 3);
    await flush();

    useGameStore.getState().setGoal(5000);
    await arriveNewestFirst();
    answer(before);
    await flush();

    expect(useGameStore.getState().goal).toBe(5000);
  });

  it('ignores the download of a connect that began before the goal was saved', async () => {
    useGameStore.getState().setGoal(5000);
    let answer: ((s: ServerState) => void) | undefined;
    mocked.fetchState.mockImplementationOnce(() => {
      const before = serverState();
      return new Promise((r) => (answer = () => r(before)));
    });
    const connected = useGameStore.getState().connect();
    await flush();
    await arriveNewestFirst();
    await flush();
    answer?.(serverState());
    await connected;

    expect(useGameStore.getState()).toMatchObject({ goal: 5000, profilePending: false });
  });

  it('keeps the newest goal for the next connect when the connection drops', async () => {
    useGameStore.getState().setGoal(7000);
    useGameStore.getState().setGoal(6000);
    out.pop()!.fail(offline());
    await flush();
    expect(out).toHaveLength(0);
    expect(useGameStore.getState()).toMatchObject({ goal: 6000, profilePending: true, cloud: 'offline' });

    await useGameStore.getState().connect();
    await arriveNewestFirst();
    expect(server.goal).toBe(6000);
    expect(useGameStore.getState()).toMatchObject({ goal: 6000, profilePending: false });
  });

  it('still sends a newer goal when the one before is refused', async () => {
    useGameStore.getState().setGoal(7000);
    useGameStore.getState().setGoal(6000);
    out.shift()!.fail(refused());
    await flush();
    await arriveNewestFirst();
    expect(server.goal).toBe(6000);
    expect(useGameStore.getState()).toMatchObject({ goal: 6000, profilePending: false });
  });

  it('stops after a refusal when nothing newer was picked', async () => {
    useGameStore.getState().setGoal(7000);
    out.pop()!.fail(refused());
    await flush();
    expect(out).toHaveLength(0);
    expect(useGameStore.getState().profilePending).toBe(false);
  });

  it('saves the guest’s goal before signing in to an account', async () => {
    mocked.verifySignInCode.mockResolvedValue(SIGNED_IN);
    useGameStore.getState().setGoal(7000);
    useGameStore.getState().setGoal(6000);
    const signedIn = useGameStore.getState().signIn('bry@example.com', '123456');
    await flush();
    expect(mocked.verifySignInCode).not.toHaveBeenCalled();

    await arriveNewestFirst();
    await signedIn;
    const lastSave = Math.max(...mocked.updateProfile.mock.invocationCallOrder);
    expect(lastSave).toBeLessThan(mocked.verifySignInCode.mock.invocationCallOrder[0]);
  });

  it('doesn’t count the old account’s late answer for a new guest', async () => {
    useGameStore.getState().setGoal(7000);
    // The login ended: the same phone is a new guest now, who picks the same goal.
    mocked.ensureSession.mockResolvedValue('user-2');
    const late = out.pop()!;
    const connected = useGameStore.getState().connect();
    await flush();
    useGameStore.setState({ goal: 7000, profilePending: true });
    late.arrive();
    await connected;
    await flush();
    await flush();
    expect(out.map((o) => o.sent.goal)).toEqual([7000]);
  });
});

const WELCOME = {
  id: '00000000-0000-4000-8000-000000000001',
  kind: 'welcome',
  title: 'Welcome to Stridewood!',
  body: 'Walk, collect, build.',
  createdAt: '2026-11-25T04:00:00Z',
  readAt: null as string | null,
  link: null as string | null,
};
const serverWelcome = (readAt: string | null = null) => ({
  id: WELCOME.id,
  kind: WELCOME.kind,
  title: WELCOME.title,
  body: WELCOME.body,
  created_at: WELCOME.createdAt,
  read_at: readAt,
});

describe('notifications', () => {
  let serverRead: string | null;
  beforeEach(() => {
    serverRead = null;
    mocked.fetchState.mockImplementation(async () => ({
      profile: null,
      steps: {},
      inventory: {},
      city: [],
      notifications: [serverWelcome(serverRead)],
    }));
    mocked.markNotificationsRead.mockImplementation(async (ids) => {
      if (ids.includes(WELCOME.id) && !serverRead) serverRead = '2026-11-25T06:00:00Z';
      return ids.length;
    });
  });
  afterEach(() => useGameStore.getState().pauseLive());

  it('loads them from the server on connect', async () => {
    await useGameStore.getState().connect();
    expect(useGameStore.getState().notifications).toEqual([WELCOME]);
  });

  it('marks one read at once and sends it when online', async () => {
    await useGameStore.getState().connect();
    useGameStore.getState().markNotificationRead(WELCOME.id);
    expect(useGameStore.getState().notifications[0].readAt).not.toBeNull();
    await flush();
    expect(mocked.markNotificationsRead).toHaveBeenCalledWith([WELCOME.id]);
    expect(useGameStore.getState().notificationsReadPending).toEqual([]);
  });

  it('queues a read made offline, keeps it read through connect and sends it', async () => {
    useGameStore.setState({ notifications: [WELCOME] });
    useGameStore.getState().markNotificationRead(WELCOME.id);
    expect(mocked.markNotificationsRead).not.toHaveBeenCalled();
    expect(useGameStore.getState().notificationsReadPending).toEqual([WELCOME.id]);

    // The server still says unread when the state downloads: the local read wins.
    mocked.markNotificationsRead.mockImplementationOnce(async () => {
      expect(useGameStore.getState().notifications[0].readAt).not.toBeNull();
      return 1;
    });
    await useGameStore.getState().connect();
    await flush();
    expect(mocked.markNotificationsRead).toHaveBeenCalledWith([WELCOME.id]);
    expect(useGameStore.getState().notificationsReadPending).toEqual([]);
    expect(useGameStore.getState().notifications[0].readAt).not.toBeNull();
  });

  it('stays queued when the request is cut off', async () => {
    await useGameStore.getState().connect();
    mocked.markNotificationsRead.mockRejectedValueOnce(offline());
    useGameStore.getState().markNotificationRead(WELCOME.id);
    await flush();
    expect(useGameStore.getState()).toMatchObject({ cloud: 'offline', notificationsReadPending: [WELCOME.id] });
  });

  it('ignores unknown and already-read ids', async () => {
    await useGameStore.getState().connect();
    useGameStore.getState().markNotificationRead('00000000-0000-4000-8000-000000000999');
    useGameStore.getState().markNotificationRead(WELCOME.id);
    useGameStore.getState().markNotificationRead(WELCOME.id);
    await flush();
    expect(mocked.markNotificationsRead).toHaveBeenCalledTimes(1);
  });

  it('keeps the cached list when an older server sends none', async () => {
    useGameStore.setState({ notifications: [WELCOME] });
    mocked.fetchState.mockResolvedValueOnce({ profile: null, steps: {}, inventory: {}, city: [] });
    await useGameStore.getState().connect();
    expect(useGameStore.getState().notifications).toEqual([WELCOME]);
  });
});

describe('sign in to an existing account', () => {
  const accountState = () =>
    mocked.fetchState.mockImplementation(async () => ({
      profile: { display_name: 'Bry', step_goal: 12000, balance: 4200, lifetime_steps: 9000, packs_opened: 3 },
      steps: {},
      inventory: { 'lamp-post': { count: 1, foil: 0 } },
      city: [{ x: 5, y: 5, item_id: 'lamp-post' }],
    }) as unknown as ServerState);

  beforeEach(() => {
    // A guest with progress and unsent local changes on this phone.
    useGameStore.setState({
      cloud: 'online',
      onboarded: false,
      hapticsOn: false,
      stepsToday: 700,
      displayName: 'Guest',
      profilePending: true,
      pendingCity: [{ cityId: null, op: 'place', itemId: 'bakery', x: 1, y: 1 }],
      notifications: [{ ...WELCOME, readAt: '2026-11-25T05:00:00Z' }],
      notificationsReadPending: [WELCOME.id],
    });
  });

  it("replaces the guest's local data with the account's and sends nothing from the guest", async () => {
    mocked.verifySignInCode.mockResolvedValue(SIGNED_IN);
    mocked.getAccountEmail.mockResolvedValueOnce('bry@example.com'); // the new session's email
    accountState();
    useGameStore.getState().addSteps(5); // debounced step sync, cancelled by the switch

    await useGameStore.getState().signIn('bry@example.com', '123456');
    await new Promise((r) => setTimeout(r, 1500)); // past the step-sync debounce

    expect(mocked.verifySignInCode).toHaveBeenCalledWith('bry@example.com', '123456');
    expect(mocked.syncSteps).not.toHaveBeenCalled();
    expect(mocked.placeItem).not.toHaveBeenCalled();
    expect(mocked.updateProfile).not.toHaveBeenCalled();
    expect(mocked.markNotificationsRead).not.toHaveBeenCalled();
    expect(useGameStore.getState()).toMatchObject({
      notifications: [],
      notificationsReadPending: [],
      cloud: 'online',
      accountEmail: 'bry@example.com',
      displayName: 'Bry',
      goal: 12000,
      packsOpened: 3,
      stepsToday: 0,
      pendingCity: [],
      profilePending: false,
      city: [{ itemId: 'lamp-post', x: 5, y: 5 }],
      // Device settings and the onboarding flag aren't account data.
      hapticsOn: false,
      onboarded: false,
    });
    useGameStore.getState().pauseLive();
  });

  it('keeps the guest untouched when the code is refused', async () => {
    mocked.verifySignInCode.mockRejectedValue(
      new (api.BackendError as unknown as new (r: string) => Error)('code_invalid'),
    );
    // The guest reconnects afterwards; keep it offline so the guest's data stays as set.
    mocked.ensureSession.mockRejectedValueOnce(offline());

    await expect(useGameStore.getState().signIn('bry@example.com', '000000')).rejects.toMatchObject({
      reason: 'code_invalid',
    });

    expect(useGameStore.getState()).toMatchObject({ displayName: 'Guest', stepsToday: 700 });
    expect(useGameStore.getState().pendingCity).toHaveLength(1);
    expect(mocked.deleteGuest).not.toHaveBeenCalled();
    useGameStore.getState().pauseLive();
  });

  describe('the replaced guest (#266)', () => {
    const signIn = () => useGameStore.getState().signIn('bry@example.com', '123456');

    beforeEach(() => {
      mocked.verifySignInCode.mockResolvedValue({ email: 'bry@example.com', replacedGuest: 'guest-token' });
      mocked.getAccountEmail.mockResolvedValueOnce('bry@example.com');
      accountState();
    });
    afterEach(() => useGameStore.getState().pauseLive());

    it("is deleted with its own token, once the account's city is loaded", async () => {
      await signIn();

      expect(mocked.deleteGuest).toHaveBeenCalledTimes(1);
      expect(mocked.deleteGuest).toHaveBeenCalledWith('guest-token');
      expect(mocked.deleteGuest.mock.invocationCallOrder[0]).toBeGreaterThan(
        mocked.fetchState.mock.invocationCallOrder[0],
      );
      expect(mocked.deleteAccount).not.toHaveBeenCalled();
    });

    it('is left alone when there was none to replace', async () => {
      mocked.verifySignInCode.mockResolvedValue(SIGNED_IN);
      await signIn();
      expect(mocked.deleteGuest).not.toHaveBeenCalled();
    });

    it.each([
      ['fails', () => Promise.reject(offline())],
      ['never answers', () => new Promise<void>(() => {})],
    ])('never holds up or undoes the sign-in when deleting it %s', async (_name, result) => {
      mocked.deleteGuest.mockImplementationOnce(result);

      await signIn();
      await flush();

      expect(useGameStore.getState()).toMatchObject({
        cloud: 'online',
        accountEmail: 'bry@example.com',
        displayName: 'Bry',
        city: [{ itemId: 'lamp-post', x: 5, y: 5 }],
      });
      expect(mocked.signOutDevice).not.toHaveBeenCalled();
    });

    it('waits for a connect that began as the guest', async () => {
      let answer = () => {};
      mocked.verifySignInCode.mockImplementation(async () => {
        // Back from the mail app: a connect starts while the code is being checked.
        mocked.ensureSession.mockImplementationOnce(
          () => new Promise((resolve) => (answer = () => resolve('guest-1'))),
        );
        void useGameStore.getState().connect();
        return { email: 'bry@example.com', replacedGuest: 'guest-token' };
      });

      const signingIn = signIn();
      await flush();
      expect(mocked.deleteGuest).not.toHaveBeenCalled();

      answer();
      await signingIn;
      expect(mocked.deleteGuest).toHaveBeenCalledTimes(1);
    });
  });
});

describe('a purchase still running when the account changes (#387)', () => {
  const store = () => useGameStore.getState();
  const CITY = { id: 'city-1', name: null, position: 0, lots: 0 };
  /** The server's state for one account; the guest has a bakery, the other one a lamp post. */
  const stateOf = (balance: number, item: string, city: string) =>
    mocked.fetchState.mockImplementation(
      async () =>
        ({
          profile: { balance, packs_opened: 3, avatar_id: 'timber' },
          steps: {},
          inventory: { [item]: { count: 4, foil: 0 } },
          city: [],
          cities: [{ ...CITY, id: city }],
          city_id: city,
        }) as unknown as ServerState,
    );
  const cards = [{ position: 1, item_id: 'bakery', rarity: 'uncommon', foil: false, foil_wood: 0 }];
  const PURCHASES = {
    pack: {
      call: mocked.buyPack,
      run: () => store().buyPack('cozy-downtown'),
      answer: { opening_id: 'o-1', set_id: 'cozy-downtown', balance: 1, cards },
    },
    land: {
      call: mocked.expandCity,
      run: () => store().expandCity('north'),
      // The other account's city too, as if the ids were the same.
      answer: { id: 'city-2', min_x: 0, min_y: -5, width: 16, height: 21, expansions: 1, price: 500, balance: 1 },
    },
    city: {
      call: mocked.createCity,
      run: () => store().createCity(null),
      answer: { city: { ...CITY, id: 'city-9', position: 1 }, price: 1000, balance: 1 },
    },
    recycling: {
      call: mocked.recycleCards,
      run: () => store().recycleCards([{ itemId: 'bakery', cards: 1 }]),
      answer: { wood: 5, balance: 1, inventory: { 'lamp-post': 1, bakery: 1 } },
    },
  };
  const LEAVE = {
    'signing in': () => store().signIn('bry@example.com', '123456'),
    'signing out': async () => {
      useGameStore.setState({ accountEmail: 'old@example.com' });
      await expect(store().signOut()).resolves.toBe('ok');
    },
    'a login that ended': () => store().connect(),
  };
  const names = Object.keys(PURCHASES) as (keyof typeof PURCHASES)[];
  const ways = Object.keys(LEAVE) as (keyof typeof LEAVE)[];

  /** Changes the account, and waits until the new one is loaded. */
  const leave = async (way: keyof typeof LEAVE) => {
    mocked.ensureSession.mockResolvedValue('user-2');
    stateOf(5000, 'lamp-post', 'city-2');
    await LEAVE[way]();
    await flush();
    await flush();
  };
  /** Holds one server call back until it's answered. */
  const hold = (call: unknown) => {
    let end = { answer: (_: unknown) => {}, fail: (_: string) => {} };
    (call as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          end = {
            answer: resolve,
            fail: (reason) => reject(new (api.BackendError as unknown as new (r: string) => Error)(reason)),
          };
        }),
    );
    return { answer: (a: unknown) => end.answer(a), fail: (reason: string) => end.fail(reason) };
  };
  const OWN = { cloud: 'online', balance: 5000, packsOpened: 3, pendingPack: null, activeCityId: 'city-2' };
  /** Only the new account's own data shows. */
  const expectOwn = () => {
    expect(store()).toMatchObject(OWN);
    expect(store().collection).toEqual({ 'lamp-post': { count: 4, foil: 0 } });
    expect(store().cities).toMatchObject([{ id: 'city-2', expansions: 0 }]);
    expect(store().pity).toEqual({});
  };

  beforeEach(async () => {
    mocked.verifySignInCode.mockResolvedValue(SIGNED_IN);
    for (const { call } of Object.values(PURCHASES)) (call as jest.Mock).mockReset();
    stateOf(3000, 'bakery', 'city-1');
    useGameStore.setState({ pendingPack: null, accountEmail: null });
    await store().connect();
    useToastStore.setState({ toasts: [] });
  });
  afterEach(() => {
    store().pauseLive();
    useGameStore.setState({ accountEmail: null });
  });

  it.each(ways.flatMap((way) => names.map((name) => [name, way] as const)))(
    'changes nothing (%s, %s)',
    async (name, way) => {
      const { call, run, answer } = PURCHASES[name];
      const server = hold(call);
      const bought = run();
      await flush();
      expect(call).toHaveBeenCalledTimes(1);
      await leave(way);
      // Shown at once, without waiting for the old purchase.
      expectOwn();
      const downloads = mocked.fetchState.mock.calls.length;
      server.answer(answer);
      await expect(bought).resolves.toEqual({ ok: false, reason: 'account_changed' });
      expectOwn();
      // Not downloaded again because of it.
      await new Promise((r) => setTimeout(r, 450));
      expect(mocked.fetchState).toHaveBeenCalledTimes(downloads);
    },
  );

  it.each(names.flatMap((name) => ['offline', 'unknown', 'insufficient_wood'].map((reason) => [name, reason] as const)))(
    'changes nothing when it fails (%s, %s)',
    async (name, reason) => {
      const { call, run } = PURCHASES[name];
      const server = hold(call);
      const bought = run();
      await flush();
      await leave('signing in');
      const downloads = mocked.fetchState.mock.calls.length;
      server.fail(reason);
      await expect(bought).resolves.toEqual({ ok: false, reason: 'account_changed' });
      expectOwn();
      expect(mocked.fetchState).toHaveBeenCalledTimes(downloads);
    },
  );

  it.each(names)('changes nothing when the account changes while a lost answer is checked (%s)', async (name) => {
    const { call, run } = PURCHASES[name];
    (call as jest.Mock).mockRejectedValueOnce(offline());
    const check = hold(mocked.fetchState);
    const bought = run();
    await flush();
    await leave('signing in');
    check.fail('offline');
    await expect(bought).resolves.toEqual({ ok: false, reason: 'account_changed' });
    expectOwn();
  });

  it.each(names)('is never sent for the new account (%s)', async (name) => {
    const { call, run } = PURCHASES[name];
    // It waits for the latest steps, which may bring the Wood it needs.
    const steps = hold(mocked.syncSteps);
    store().addSteps(500);
    const bought = run();
    await flush();
    await leave('signing in');
    steps.answer({ day: '', steps: 500, credited: 500, wood: 50, balance: 3050 });
    await expect(bought).resolves.toEqual({ ok: false, reason: 'account_changed' });
    expect(call).not.toHaveBeenCalled();
    expectOwn();
  });

  it.each(names)('doesn’t blame the connection when connecting finds the login gone (%s)', async (name) => {
    useGameStore.setState({ cloud: 'offline' });
    mocked.ensureSession.mockResolvedValue('user-2');
    stateOf(5000, 'lamp-post', 'city-2');
    await expect(PURCHASES[name].run()).resolves.toEqual({ ok: false, reason: 'account_changed' });
    expect(PURCHASES[name].call).not.toHaveBeenCalled();
  });

  it('doesn’t get in the way of the new account’s own purchase', async () => {
    const old = hold(mocked.buyPack);
    const oldBought = store().buyPack('cozy-downtown');
    await flush();
    await leave('signing in');
    const own = hold(mocked.buyPack);
    const bought = store().buyPack('cozy-downtown');
    await flush();
    old.answer(PURCHASES.pack.answer);
    await oldBought;
    await expect(store().buyPack('cozy-downtown')).resolves.toEqual({ ok: false, reason: 'already_buying' });
    // An answer that may already have the new purchase still waits for it.
    stateOf(4700, 'bakery', 'city-2');
    await store().connect();
    expect(store()).toMatchObject({ balance: 5000, packsOpened: 3 });
    own.answer({ ...PURCHASES.pack.answer, balance: 4700 });
    await expect(bought).resolves.toEqual({ ok: true });
    expect(store()).toMatchObject({ balance: 4700, packsOpened: 4, pendingPack: { setId: 'cozy-downtown' } });
  });
});

describe('sign out', () => {
  beforeEach(() => {
    // An email player, in sync, with progress and device settings on this phone.
    useGameStore.setState({
      cloud: 'online',
      accountEmail: 'bry@example.com',
      onboarded: true,
      stepTrackingRequested: true,
      cityHintSeen: true,
      hapticsOn: false,
      displayName: 'Bry',
      stepsToday: 700,
      packsOpened: 3,
      city: [{ itemId: 'lamp-post', x: 5, y: 5 }],
      pity: { 'neon-harbor': { sinceLegendary: 9, sinceEpic: 1 } },
      profilePending: false,
    });
  });
  afterEach(() => useGameStore.getState().pauseLive());

  it('signs this phone out, clears the account data and starts over as a new guest', async () => {
    mocked.ensureSession.mockResolvedValue('guest-2');

    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');
    await flush();
    await flush();

    expect(mocked.signOutDevice).toHaveBeenCalledTimes(1);
    // The new guest is signed in only after the account's session is gone.
    expect(mocked.signOutDevice.mock.invocationCallOrder[0]).toBeLessThan(
      mocked.ensureSession.mock.invocationCallOrder[0],
    );
    expect(useGameStore.getState()).toMatchObject({
      accountEmail: null,
      // Back to the intro slides and the steps permission step.
      onboarded: false,
      stepTrackingRequested: false,
      cityHintSeen: false,
      displayName: initialData().displayName,
      stepsToday: 0,
      packsOpened: 0,
      city: [],
      cloud: 'online',
      // Device settings aren't account data.
      hapticsOn: false,
    });
    // The new guest's meter starts at zero (toMatchObject would accept any object for {}).
    expect(useGameStore.getState().pity).toEqual({});
  });

  it('sends a queued profile change before signing out', async () => {
    useGameStore.setState({ profilePending: true });

    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');

    expect(mocked.updateProfile).toHaveBeenCalledWith(expect.objectContaining({ displayName: 'Bry' }));
    expect(mocked.updateProfile.mock.invocationCallOrder[0]).toBeLessThan(
      mocked.signOutDevice.mock.invocationCallOrder[0],
    );
  });

  it('does nothing for a guest (no email to sign back in with)', async () => {
    useGameStore.setState({ accountEmail: null });

    await expect(useGameStore.getState().signOut()).resolves.toBe('guest');

    expect(mocked.signOutDevice).not.toHaveBeenCalled();
    expect(useGameStore.getState()).toMatchObject({ onboarded: true, displayName: 'Bry', stepsToday: 700 });
  });

  it('refuses while offline, also when everything was sent', async () => {
    useGameStore.setState({ cloud: 'offline' });
    mocked.ensureSession.mockRejectedValue(offline());
    await expect(useGameStore.getState().signOut()).resolves.toBe('unsynced');
    expect(mocked.signOutDevice).not.toHaveBeenCalled();
  });

  it('refuses while changes on this phone cannot reach the server', async () => {
    useGameStore.setState({
      cloud: 'offline',
      pendingCity: [{ cityId: null, op: 'place', itemId: 'bakery', x: 1, y: 1 }],
    });
    mocked.ensureSession.mockRejectedValue(offline());

    await expect(useGameStore.getState().signOut()).resolves.toBe('unsynced');

    expect(mocked.signOutDevice).not.toHaveBeenCalled();
    expect(useGameStore.getState()).toMatchObject({ accountEmail: 'bry@example.com', onboarded: true });
    expect(useGameStore.getState().pendingCity).toHaveLength(1);
  });
});

// Clearing is written by hand for every saved value outside `initialData()`, so a forgotten one
// would show an old player's data to the next (#405).
describe('what is left of an old player’s saved values', () => {
  const store = () => useGameStore.getState();
  const CITY = '11111111-1111-4111-8111-111111111111';
  const OTHER_CITY = '22222222-2222-4222-8222-222222222222';
  const DAY = '2026-11-30';

  // A new saved value goes in one of these two, with a value a new player doesn't have.
  /** Belongs to the player: gone once someone else plays on this phone. */
  const ACCOUNT = {
    dateKey: DAY,
    stepsToday: 700,
    history: { '2026-11-29': 5000 },
    historyGoals: { '2026-11-29': 4000 },
    lifetimeSteps: 9000,
    streakInfo: { days: 5, lastDay: DAY, rewards: [{ days: 5, day: DAY, wood: 50 }] },
    streakSeen: [`${DAY}:5`],
    streakShownDay: DAY,
    balance: 4200,
    goal: 12000,
    displayName: 'Bry',
    avatarId: 'curly',
    collection: { bakery: { count: 2, foil: 1 } },
    city: [{ itemId: 'bakery', x: 1, y: 1 }],
    cities: [{ id: CITY, name: 'Old town', position: 0, lots: 2, bounds: { x: 0, y: 0, w: 16, h: 21 }, expansions: 1 }],
    activeCityId: CITY,
    placedElsewhere: { bakery: 1 },
    cityTiles: { [OTHER_CITY]: [{ itemId: 'bakery', x: 2, y: 2 }] },
    packsOpened: 3,
    pity: { 'neon-harbor': { sinceLegendary: 9, sinceEpic: 1 } },
    pendingCity: [{ cityId: CITY, op: 'place', itemId: 'lamp-post', x: 5, y: 5 }],
    profilePending: true,
    haul: { steps: 700, wood: 70 },
    notifications: [WELCOME],
    notificationsReadPending: [WELCOME.id],
    goalCelebratedDay: DAY,
    packReadyNotified: true,
    pushSent: { token: 'ExponentPushToken[old]', news: false },
    allTimeStats: {
      daysWalked: 40,
      bestDay: { day: DAY, steps: 15000 },
      longestStreak: 12,
      months: [{ month: '2026-11', steps: 90000 }],
      pulls: { common: 9, uncommon: 4, rare: 1, epic: 1, legendary: 0 },
      foils: 2,
      packsBySet: { 'neon-harbor': 3 },
      woodSpentOnPacks: 1500,
    },
    accountId: 'user-1',
  } satisfies Partial<CachedData>;
  /** Belongs to the phone: stays, whoever plays. */
  const PHONE = {
    hapticsOn: false,
    soundOn: false,
    forceLegendary: true,
    forceFoil: true,
    notify: { ...DEFAULT_NOTIFY, enabled: true, walk: false },
    notifyAsked: true,
    pushNews: false,
    onboarded: true,
    cityHintSeen: true,
  } satisfies Partial<CachedData>;

  const OLD = { ...ACCOUNT, ...PHONE };
  const fresh = (): CachedData => ({ ...toCache(useGameStore.getInitialState()), ...initialData() });
  const pick = (from: CachedData, keys: (keyof CachedData)[]) => Object.fromEntries(keys.map((k) => [k, from[k]]));

  beforeEach(() => {
    useGameStore.setState({ ...OLD, cloud: 'online', accountEmail: null });
    // Nothing is downloaded afterwards: the server's answer would hide a value that wasn't cleared.
    mocked.ensureSession.mockRejectedValue(offline());
    mocked.fetchState.mockRejectedValue(offline());
  });
  afterEach(() => {
    store().pauseLive();
    useGameStore.setState({ ...fresh(), accountEmail: null });
  });

  it('knows every saved value, and gives each one something to clear', () => {
    expect(Object.keys(OLD).sort()).toEqual(Object.keys(toCache(store())).sort());
    const same = Object.entries(fresh()).filter(([k, v]) => JSON.stringify(v) === JSON.stringify(OLD[k as keyof CachedData]));
    expect(same).toEqual([]);
  });

  it('signing in leaves only the phone’s', async () => {
    mocked.verifySignInCode.mockResolvedValue(SIGNED_IN);
    await store().signIn('bry@example.com', '123456');
    expect(toCache(store())).toEqual({ ...fresh(), ...PHONE });
  });

  it('signing out leaves only the phone’s, and starts with the intro and the City hint again', async () => {
    // Signing out is refused while something is unsent, so nothing is.
    const sent = { pendingCity: [], profilePending: false, notificationsReadPending: [] };
    useGameStore.setState({ ...sent, accountEmail: 'bry@example.com' });
    await expect(store().signOut()).resolves.toBe('ok');
    await flush();
    expect(toCache(store())).toEqual({ ...fresh(), ...PHONE, onboarded: false, cityHintSeen: false });
  });

  it('a reset also keeps who the player is and what the server keeps', async () => {
    mocked.resetProgress.mockResolvedValue(undefined as never);
    await expect(store().reset()).resolves.toBe('done');
    const kept = pick(OLD, ['displayName', 'avatarId', 'notifications', 'pushSent', 'accountId']);
    expect(toCache(store())).toEqual({ ...fresh(), ...PHONE, ...kept });
  });
});

describe('delete account', () => {
  const backendError = (reason: string) => new (api.BackendError as unknown as new (r: string) => Error)(reason);
  const kept = { onboarded: true, displayName: 'Bry', stepsToday: 700, packsOpened: 3 };

  beforeEach(() => {
    mocked.deleteAccount.mockReset();
    mocked.deleteAccount.mockResolvedValue(undefined);
    useGameStore.setState({
      cloud: 'online',
      accountEmail: null,
      stepTrackingRequested: true,
      hapticsOn: false,
      displayName: 'Bry',
      stepsToday: 700,
      packsOpened: 3,
      city: [{ itemId: 'lamp-post', x: 5, y: 5 }],
      pendingCity: [{ cityId: null, op: 'place', itemId: 'bakery', x: 1, y: 1 }],
      profilePending: true,
    });
  });
  afterEach(() => useGameStore.getState().pauseLive());

  /** The phone forgot the account and a new guest got nothing of it. */
  const expectStartedOver = () => {
    expect(useGameStore.getState()).toMatchObject({
      accountEmail: null,
      onboarded: false,
      stepTrackingRequested: false,
      displayName: initialData().displayName,
      stepsToday: 0,
      packsOpened: 0,
      city: [],
      pendingCity: [],
      profilePending: false,
      hapticsOn: false, // a device setting, not account data
    });
    expect(mocked.syncSteps).not.toHaveBeenCalled();
    expect(mocked.placeItem).not.toHaveBeenCalled();
    expect(mocked.updateProfile).not.toHaveBeenCalled();
  };

  it.each([null, 'bry@example.com'])('deletes the account and starts over as a new guest (email: %s)', async (email) => {
    useGameStore.setState({ accountEmail: email });
    mocked.ensureSession.mockResolvedValue('guest-2');

    await expect(useGameStore.getState().deleteAccount()).resolves.toBe('ok');
    await flush();

    // The old session goes only after the server confirmed, and before the new guest signs in.
    const order = [mocked.deleteAccount, mocked.signOutDevice, mocked.ensureSession].map(
      (f) => (f as jest.Mock).mock.invocationCallOrder[0],
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expectStartedOver();
    expect(useGameStore.getState().cloud).toBe('online');
  });

  it('changes nothing while offline', async () => {
    useGameStore.setState({ cloud: 'offline' });
    mocked.ensureSession.mockRejectedValue(offline());

    await expect(useGameStore.getState().deleteAccount()).resolves.toBe('offline');

    expect(mocked.deleteAccount).not.toHaveBeenCalled();
    expect(mocked.signOutDevice).not.toHaveBeenCalled();
    expect(useGameStore.getState()).toMatchObject(kept);
    expect(useGameStore.getState().pendingCity).toHaveLength(1);
  });

  it.each(['not_authenticated', 'unknown', 'offline'])('keeps everything when it failed (%s) and the account is still there', async (reason) => {
    mocked.deleteAccount.mockRejectedValue(backendError(reason));

    await expect(useGameStore.getState().deleteAccount()).resolves.toBe('failed');

    expect(mocked.signOutDevice).not.toHaveBeenCalled();
    expect(useGameStore.getState()).toMatchObject(kept);
    await flush();
    await flush();
    // Syncing again.
    expect(useGameStore.getState().cloud).toBe('online');
  });

  it('finishes when only the answer was lost', async () => {
    mocked.deleteAccount.mockRejectedValue(offline());
    mocked.fetchState.mockRejectedValueOnce(backendError('profile_missing'));

    await expect(useGameStore.getState().deleteAccount()).resolves.toBe('ok');
    await flush();

    expect(mocked.signOutDevice).toHaveBeenCalledTimes(1);
    expectStartedOver();
  });

  it("keeps everything and says so when the server can't be asked", async () => {
    mocked.deleteAccount.mockRejectedValue(offline());
    mocked.fetchState.mockRejectedValue(offline());

    await expect(useGameStore.getState().deleteAccount()).resolves.toBe('unconfirmed');

    expect(mocked.signOutDevice).not.toHaveBeenCalled();
    expect(useGameStore.getState()).toMatchObject(kept);
  });

  it('makes a connect during the request wait, so no guest is signed in halfway', async () => {
    let answer = () => {};
    mocked.deleteAccount.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));

    const deleting = useGameStore.getState().deleteAccount();
    await flush();
    const foreground = useGameStore.getState().connect();
    await flush();
    expect(mocked.ensureSession).not.toHaveBeenCalled();

    answer();
    await Promise.all([deleting, foreground]);
    await flush();
    expect(mocked.signOutDevice).toHaveBeenCalledTimes(1);
    expect(mocked.ensureSession).toHaveBeenCalledTimes(1);
  });

  it('starts over when connecting finds the account deleted elsewhere', async () => {
    useGameStore.setState({ stepsToday: 0, pendingCity: [], profilePending: false });
    mocked.fetchState.mockRejectedValueOnce(backendError('profile_missing'));

    await useGameStore.getState().connect();
    await flush();

    expect(mocked.signOutDevice).toHaveBeenCalledTimes(1);
    expect(mocked.ensureSession).toHaveBeenCalledTimes(2);
    expectStartedOver();
    expect(useGameStore.getState().cloud).toBe('online');
  });

  it("doesn't delete the new guest when connecting first finds the account already gone", async () => {
    useGameStore.setState({ cloud: 'offline', stepsToday: 0, pendingCity: [] });
    mocked.fetchState.mockRejectedValueOnce(backendError('profile_missing'));

    await expect(useGameStore.getState().deleteAccount()).resolves.toBe('ok');

    expect(mocked.deleteAccount).not.toHaveBeenCalled();
  });

  it('never creates guests in a loop when new accounts have no profile either', async () => {
    mocked.fetchState.mockRejectedValue(backendError('profile_missing'));

    await useGameStore.getState().connect();
    for (let i = 0; i < 5; i++) await flush();

    expect(mocked.ensureSession).toHaveBeenCalledTimes(2);
    expect(useGameStore.getState().cloud).toBe('offline');
  });
});

describe('a login that ended (#216)', () => {
  const progress = { onboarded: true, displayName: 'Bry', stepsToday: 700, packsOpened: 3 };

  beforeEach(() => {
    mocked.deleteAccount.mockReset();
    useToastStore.setState({ toasts: [] });
    useGameStore.setState({
      ...progress,
      accountId: 'user-1',
      accountEmail: 'bry@example.com',
      hapticsOn: false,
      history: { [dayKey(new Date(Date.now() - 86_400_000))]: 4000 },
      city: [{ itemId: 'lamp-post', x: 5, y: 5 }],
      pendingCity: [{ cityId: null, op: 'place', itemId: 'bakery', x: 1, y: 1 }],
      profilePending: true,
      notificationsReadPending: ['n-1'],
    });
  });
  afterEach(() => useGameStore.getState().pauseLive());

  const expectNothingSent = () => {
    expect(mocked.syncSteps).not.toHaveBeenCalled();
    expect(mocked.placeItem).not.toHaveBeenCalled();
    expect(mocked.updateProfile).not.toHaveBeenCalled();
    expect(mocked.markNotificationsRead).not.toHaveBeenCalled();
  };

  it("starts over, and sends the new guest nothing of the old account's", async () => {
    mocked.ensureSession.mockResolvedValue('guest-2');

    await useGameStore.getState().connect();
    await flush();

    expectNothingSent();
    expect(useGameStore.getState()).toMatchObject({
      accountId: 'guest-2',
      accountEmail: null,
      onboarded: false,
      displayName: initialData().displayName,
      stepsToday: 0,
      packsOpened: 0,
      city: [],
      pendingCity: [],
      profilePending: false,
      notificationsReadPending: [],
      hapticsOn: false, // a device setting, not account data
      cloud: 'online',
    });
    expect(useGameStore.getState().history).toEqual({});
    // The new guest stays signed in: signing out would only make another one.
    expect(mocked.signOutDevice).not.toHaveBeenCalled();
    expect(mocked.ensureSession).toHaveBeenCalledTimes(2);
    // A guest has no email, so the message can't tell everyone to sign in with it (#267).
    expect(useToastStore.getState().toasts).toContainEqual(
      expect.objectContaining({ id: 'signed-out', description: expect.stringMatching(/^If you saved your city to an email/) }),
    );
  });

  it("keeps everything while the server can't be asked", async () => {
    mocked.ensureSession.mockRejectedValue(offline());

    await useGameStore.getState().connect();

    expectNothingSent();
    expect(useGameStore.getState()).toMatchObject({ ...progress, accountId: 'user-1', cloud: 'offline' });
    expect(useGameStore.getState().pendingCity).toHaveLength(1);
  });

  it('syncs as before when it is still the same account', async () => {
    await useGameStore.getState().connect();

    expect(mocked.syncSteps).toHaveBeenCalledWith(dayKey(), 700);
    expect(mocked.placeItem).toHaveBeenCalledTimes(1);
    expect(useGameStore.getState()).toMatchObject({ onboarded: true, accountId: 'user-1', cloud: 'online' });
  });

  it('takes the login it finds on a first launch or after an update, keeping the progress', async () => {
    useGameStore.setState({ accountId: null });

    await useGameStore.getState().connect();

    expect(mocked.syncSteps).toHaveBeenCalledWith(dayKey(), 700);
    expect(useGameStore.getState()).toMatchObject({ onboarded: true, accountId: 'user-1' });
  });

  it('belongs to the next guest after a normal sign-out', async () => {
    useGameStore.setState({ cloud: 'online', pendingCity: [], profilePending: false, notificationsReadPending: [] });
    mocked.ensureSession.mockResolvedValue('guest-2');

    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');
    await flush();
    await flush();

    expect(useGameStore.getState()).toMatchObject({ accountId: 'guest-2', cloud: 'online' });
    expect(useToastStore.getState().toasts.map((t) => t.id)).not.toContain('signed-out');
  });

  it("doesn't sign the new guest out when signing out finds the login gone", async () => {
    mocked.ensureSession.mockResolvedValue('guest-2');

    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');
    await flush();

    expect(mocked.signOutDevice).not.toHaveBeenCalled();
    expectNothingSent();
  });

  it("doesn't call the account deleted when deleting finds the login gone", async () => {
    mocked.ensureSession.mockResolvedValue('guest-2');

    await expect(useGameStore.getState().deleteAccount()).resolves.toBe('failed');

    expect(mocked.deleteAccount).not.toHaveBeenCalled();
  });
});

describe('pull to refresh', () => {
  afterEach(() => {
    setStepResync(null);
    useGameStore.getState().pauseLive();
  });

  it("re-reads the phone's steps, then syncs them and the server state", async () => {
    // The phone reports more steps than the app had: the sync must include them.
    const resync = jest.fn(async () => useGameStore.getState().raiseStepsToday(900));
    setStepResync(resync);
    serverCity = [{ x: 4, y: 4, item_id: 'bakery' }];

    await expect(useGameStore.getState().refreshAll()).resolves.toBe(true);

    expect(resync).toHaveBeenCalledTimes(1);
    expect(resync.mock.invocationCallOrder[0]).toBeLessThan(mocked.ensureSession.mock.invocationCallOrder[0]);
    expect(mocked.syncSteps).toHaveBeenCalledWith(expect.any(String), 900);
    expect(useGameStore.getState().city).toEqual([{ itemId: 'bakery', x: 4, y: 4 }]);
  });

  it('reports false when the server cannot be reached', async () => {
    mocked.ensureSession.mockRejectedValueOnce(offline());

    await expect(useGameStore.getState().refreshAll()).resolves.toBe(false);
    expect(useGameStore.getState().cloud).toBe('offline');
  });

  it('still syncs when the step read hangs', async () => {
    jest.useFakeTimers();
    try {
      setStepResync(() => new Promise<void>(() => {})); // never answers
      const done = useGameStore.getState().refreshAll();
      await jest.advanceTimersByTimeAsync(3000);
      await expect(done).resolves.toBe(true);
      expect(mocked.fetchState).toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('onboarding', () => {
  it('finishes, and can be replayed for testing', () => {
    useGameStore.setState({ onboarded: false });
    useGameStore.getState().requestStepTracking();
    useGameStore.getState().completeOnboarding();
    expect(useGameStore.getState()).toMatchObject({ onboarded: true, stepTrackingRequested: true });
    useGameStore.getState().replayOnboarding();
    expect(useGameStore.getState()).toMatchObject({ onboarded: false, stepTrackingRequested: false });
  });
});

describe('display name', () => {
  const serverProfile = (display_name: string) =>
    mocked.fetchState.mockImplementation(async () => ({
      profile: { display_name, step_goal: 8000, balance: 3000, lifetime_steps: 0, packs_opened: 0 },
      steps: {},
      inventory: {},
      city: [],
    }) as unknown as ServerState);

  beforeEach(() => useGameStore.setState({ profilePending: false, displayName: 'Walker' }));

  it('rejects unusable names without changing anything', () => {
    expect(useGameStore.getState().setDisplayName('   ')).toBe(false);
    expect(useGameStore.getState()).toMatchObject({ displayName: 'Walker', profilePending: false });
  });

  it('keeps a name set before the first connect and sends it with the goal', async () => {
    serverProfile('Walker');
    expect(useGameStore.getState().setDisplayName('  Bry ')).toBe(true);
    await useGameStore.getState().connect();
    await flush();
    expect(useGameStore.getState().displayName).toBe('Bry');
    expect(mocked.updateProfile).toHaveBeenCalledWith(expect.objectContaining({ displayName: 'Bry' }));
    expect(useGameStore.getState().profilePending).toBe(false);
  });

  it('takes the name from the server when nothing is pending', async () => {
    serverProfile('From Other Phone');
    await useGameStore.getState().connect();
    expect(useGameStore.getState().displayName).toBe('From Other Phone');
  });
});

describe('avatar', () => {
  const serverAvatar = (avatar_id: string | undefined) =>
    mocked.fetchState.mockImplementation(async () => ({
      profile: { display_name: 'Walker', step_goal: 8000, avatar_id, balance: 3000, lifetime_steps: 0, packs_opened: 0 },
      steps: {},
      inventory: {},
      city: [],
    }) as unknown as ServerState);

  beforeEach(() => useGameStore.setState({ profilePending: false, avatarId: 'sprout' }));

  it('ignores an unknown portrait', () => {
    useGameStore.getState().setAvatar('dragon' as never);
    expect(useGameStore.getState()).toMatchObject({ avatarId: 'sprout', profilePending: false });
  });

  it('keeps a portrait picked offline through connect and sends it', async () => {
    serverAvatar('sprout');
    useGameStore.getState().setAvatar('curly');
    await useGameStore.getState().connect();
    await flush();
    expect(useGameStore.getState().avatarId).toBe('curly');
    expect(mocked.updateProfile).toHaveBeenCalledWith(expect.objectContaining({ avatarId: 'curly' }));
    expect(useGameStore.getState().profilePending).toBe(false);
  });

  it('takes the server portrait, falling back to the default for unknown or missing ids', async () => {
    serverAvatar('bun');
    await useGameStore.getState().connect();
    expect(useGameStore.getState().avatarId).toBe('bun');
    serverAvatar('from-a-newer-app');
    await useGameStore.getState().connect();
    expect(useGameStore.getState().avatarId).toBe('sprout');
    serverAvatar(undefined);
    await useGameStore.getState().connect();
    expect(useGameStore.getState().avatarId).toBe('sprout');
  });
});

describe('streak rewards', () => {
  const today = dayKey();
  const reward = { days: 5, day: today, wood: 50 };
  const paid = { days: 5, last_day: today, rewards: [reward] };
  const answer = { day: today, steps: 9000, credited: 0, wood: 0, balance: 350 };

  it('takes the streak from a step sync; its Wood stays out of the haul', async () => {
    useGameStore.setState({ stepsToday: 9000 });
    mocked.syncSteps.mockResolvedValue({ ...answer, streak: paid });
    await useGameStore.getState().connect();
    const s = useGameStore.getState();
    expect(s.streakInfo).toEqual({ days: 5, lastDay: today, rewards: [reward] });
    expect(s.haul.wood).toBe(0);
    // Paid on this phone, so its card still has to show it.
    expect(s.streakSeen).toEqual([]);
  });

  it('counts rewards as shown when the account is new to this phone', async () => {
    mocked.fetchState.mockResolvedValue({ ...(await mocked.fetchState(null)), streak: paid });
    await useGameStore.getState().connect();
    expect(useGameStore.getState()).toMatchObject({ streakInfo: { days: 5 }, streakSeen: [`${today}:5`] });
  });

  it('sends today’s steps again after a lowered goal, which may complete a streak', async () => {
    await useGameStore.getState().connect();
    mocked.syncSteps.mockClear();
    jest.useFakeTimers();
    try {
      useGameStore.setState({ stepsToday: 4000 });
      useGameStore.getState().setGoal(3000);
      await jest.advanceTimersByTimeAsync(5000);
      expect(mocked.syncSteps).toHaveBeenCalledWith(today, 4000);
      expect(mocked.updateProfile.mock.invocationCallOrder[0]).toBeLessThan(mocked.syncSteps.mock.invocationCallOrder[0]);
      // Still short of the goal: nothing to pay.
      mocked.syncSteps.mockClear();
      useGameStore.getState().setGoal(8000);
      await jest.advanceTimersByTimeAsync(5000);
      expect(mocked.syncSteps).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('reward popups', () => {
  const store = () => useGameStore.getState();
  const walked = (steps: number, wood: number, balance: number) => {
    useGameStore.setState({ stepsToday: steps });
    mocked.syncSteps.mockResolvedValue({ day: '', steps, credited: steps, wood, balance });
  };
  /** The popup that is open now, after `RewardPopups` had its turn. */
  const open = () => {
    store().openNextPopup(true);
    return store().popup;
  };
  const GOAL = { kind: 'goal', day: '2026-12-01', steps: 6000 } as const;

  it('makes Wood due on connect once 500+ steps were credited, with what the server rolled', async () => {
    walked(620, 58, 458);
    await store().connect();
    expect(store().balance).toBe(458);
    expect(open()).toEqual({ kind: 'wood', haul: { steps: 620, wood: 58 } });
  });

  it('knows Wood is due in the very update that ends connecting', async () => {
    walked(620, 58, 458);
    const seen: boolean[] = [];
    const stop = useGameStore.subscribe((s, before) => {
      if (s.cloud === 'online' && before.cloud !== 'online') seen.push(s.woodDue);
    });
    await store().connect();
    stop();
    expect(seen).toEqual([true]);
  });

  it('keeps adding up below 500 and stays closed', async () => {
    walked(300, 31, 431);
    await store().connect();
    expect(open()).toBeNull();
    expect(store().haul).toEqual({ steps: 300, wood: 31 });
    useGameStore.setState({ stepsToday: 560 });
    mocked.syncSteps.mockResolvedValue({ day: '', steps: 560, credited: 260, wood: 25, balance: 456 });
    await store().connect();
    expect(open()).toEqual({ kind: 'wood', haul: { steps: 560, wood: 56 } });
  });

  it('waits for the first open after onboarding', async () => {
    useGameStore.setState({ onboarded: false });
    walked(900, 90, 490);
    await store().connect();
    expect(open()).toBeNull();
    expect(store().haul).toEqual({ steps: 900, wood: 90 });
  });

  it('closes only the popup that is named, so a second close can’t reach the next one', () => {
    useGameStore.setState({ popup: GOAL, stepsToday: initialData().goal });
    store().closePopup(GOAL);
    expect(store()).toMatchObject({ popup: null, goalCelebratedDay: '2026-12-01' });
    const next = open();
    expect(next).toMatchObject({ kind: 'goal', day: dayKey() });
    store().closePopup(GOAL);
    store().markPopupSeen(GOAL);
    expect(store().popup).toBe(next);
  });

  it('counts the streak card as shown once its Wood is flying, while it stays open', () => {
    const rewards = [{ days: 5, day: '2026-12-01', wood: 50 }];
    useGameStore.setState({ streakInfo: { days: 5, lastDay: '2026-12-01', rewards }, streakSeen: [] });
    const popup = open()!;
    expect(popup.kind).toBe('streak');
    store().markPopupSeen(popup);
    expect(store()).toMatchObject({ popup, streakSeen: ['2026-12-01:5'] });
    store().closePopup(popup);
    expect(store()).toMatchObject({ popup: null, streakSeen: ['2026-12-01:5'] });
  });

  it('opens the account’s goal card after signing in, also when the guest had one today (#405)', async () => {
    const today = dayKey();
    useGameStore.setState({ cloud: 'online', goalCelebratedDay: today, streakShownDay: today });
    mocked.verifySignInCode.mockResolvedValue(SIGNED_IN);
    await store().signIn('bry@example.com', '123456');
    expect(open()).toBeNull();

    store().raiseStepsToday(store().goal);
    expect(open()).toEqual({ kind: 'goal', day: today, steps: store().goal });
    store().pauseLive();
  });

  it('never saves an open popup on the phone', () => {
    useGameStore.setState({ popup: GOAL, woodDue: true });
    const saved = useGameStore.persist.getOptions().partialize!(store());
    expect(saved).not.toHaveProperty('popup');
    expect(saved).not.toHaveProperty('woodDue');
  });

  it.each<[string, () => Promise<unknown>]>([
    ['signing in', () => (mocked.verifySignInCode.mockResolvedValue(SIGNED_IN), store().signIn('bry@example.com', '123456'))],
    ['signing out', () => (useGameStore.setState({ accountEmail: 'bry@example.com' }), store().signOut())],
    ['deleting the account', () => (mocked.deleteAccount.mockResolvedValue(undefined as never), store().deleteAccount())],
    ['a login that ended', () => (useGameStore.setState({ accountId: 'user-0' }), store().connect())],
    ['a reset', () => (mocked.resetProgress.mockResolvedValue(undefined as never), store().reset())],
  ])('is cleared by %s', async (_, leave) => {
    useGameStore.setState({ popup: GOAL, woodDue: true, cloud: 'online', haul: { steps: 700, wood: 70 } });
    await leave();
    await flush();
    expect(store()).toMatchObject({ popup: null, woodDue: false, haul: { steps: 0, wood: 0 } });
    store().pauseLive();
    useGameStore.setState({ accountEmail: null });
  });
});

describe('cities', () => {
  const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  let tiles: Record<string, ServerState['city']>;
  let list: { id: string; name: string | null; position: number; lots: number; min_x?: number; min_y?: number; width?: number; height?: number; expansions?: number }[];

  /** The fake server's answer for one city (the first when unknown), with pool counts across all. */
  const stateFor = (cityId: string | null): ServerState => {
    const id = cityId && tiles[cityId] ? cityId : list[0].id;
    const placed: Record<string, number> = {};
    for (const t of Object.values(tiles).flat()) placed[t.item_id] = (placed[t.item_id] ?? 0) + 1;
    return {
      profile: null,
      steps: {},
      inventory: { bakery: { count: 1, foil: 0 }, 'lamp-post': { count: 1, foil: 0 } },
      city: [...tiles[id]],
      cities: list.map((c) => ({ ...c, lots: tiles[c.id].length })),
      city_id: id,
      placed,
    };
  };

  beforeEach(() => {
    tiles = { [A]: [{ x: 1, y: 1, item_id: 'bakery' }], [B]: [] };
    list = [
      { id: A, name: null, position: 0, lots: 1 },
      { id: B, name: 'Harbor Side', position: 1, lots: 0 },
    ];
    mocked.fetchState.mockImplementation(async (cityId) => stateFor(cityId ?? null));
    mocked.placeItem.mockImplementation(async (cityId, item_id, x, y) => {
      tiles[cityId ?? A].push({ x, y, item_id });
      return { city_id: cityId ?? A, x, y, item_id };
    });
    mocked.createCity.mockImplementation(async (name) => {
      tiles[C] = [];
      const city = { id: C, name, position: 2, lots: 0 };
      list.push(city);
      return { city, price: 2000, balance: 1000 };
    });
    mocked.deleteCity.mockImplementation(async (id) => {
      delete tiles[id];
      list = list.filter((c) => c.id !== id);
      return { id };
    });
    mocked.clearCity.mockImplementation(async (id) => {
      const removed = tiles[id].length;
      tiles[id] = [];
      return { id, removed };
    });
  });

  it('switches at once from the cache, then loads the city from the server', async () => {
    await useGameStore.getState().connect();
    expect(useGameStore.getState()).toMatchObject({ activeCityId: A, city: [{ itemId: 'bakery', x: 1, y: 1 }] });

    useGameStore.getState().switchCity(B);
    // On screen right away (nothing cached yet for B), and the bakery stays taken: it stands in A.
    expect(useGameStore.getState()).toMatchObject({ activeCityId: B, city: [], placedElsewhere: { bakery: 1 } });
    await flush();
    expect(mocked.fetchState).toHaveBeenLastCalledWith(B);

    expect(useGameStore.getState().placeItem('bakery', 0, 0)).toBe(false);
    expect(useGameStore.getState().placeItem('lamp-post', 4, 4)).toBe(true);
    await flush();
    expect(mocked.placeItem).toHaveBeenLastCalledWith(B, 'lamp-post', 4, 4);

    // Back to A: its tiles come from this phone's cache, before any server answer.
    useGameStore.getState().switchCity(A);
    expect(useGameStore.getState()).toMatchObject({
      activeCityId: A,
      city: [{ itemId: 'bakery', x: 1, y: 1 }],
      placedElsewhere: { 'lamp-post': 1 },
      cityTiles: { [B]: [{ itemId: 'lamp-post', x: 4, y: 4 }] },
    });
  });

  it('never lets a late answer for the old city undo a switch', async () => {
    await useGameStore.getState().connect();
    let answer!: (s: ServerState) => void;
    mocked.fetchState.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    useGameStore.getState().switchCity(B); // its refresh hangs
    useGameStore.getState().switchCity(A);
    answer(stateFor(B));
    await flush();
    expect(useGameStore.getState()).toMatchObject({ activeCityId: A, city: [{ itemId: 'bakery', x: 1, y: 1 }] });
  });

  it('buys a new city on the server and switches to it', async () => {
    await useGameStore.getState().connect();
    await expect(useGameStore.getState().createCity('Old Town')).resolves.toEqual({ ok: true });
    expect(mocked.createCity).toHaveBeenCalledWith('Old Town');
    const s = useGameStore.getState();
    expect(s.balance).toBe(1000);
    expect(s.activeCityId).toBe(C);
    expect(s.city).toEqual([]);
    expect(s.cities.map((c) => c.id)).toEqual([A, B, C]);
  });

  it('buys land for the active city and waits for the server before changing anything', async () => {
    mocked.expandCity.mockImplementation(async (cityId, side) => {
      expect(side).toBe('north');
      Object.assign(list.find((c) => c.id === (cityId ?? A))!, { min_x: 0, min_y: -5, width: 16, height: 21, expansions: 1 });
      return { id: cityId ?? A, min_x: 0, min_y: -5, width: 16, height: 21, expansions: 1, price: 500, balance: 700 };
    });
    await useGameStore.getState().connect();
    const before = useGameStore.getState().balance;
    const done = useGameStore.getState().expandCity('north');
    // Nothing optimistic: the lawn and the balance wait for the answer.
    expect(useGameStore.getState().balance).toBe(before);
    await expect(done).resolves.toEqual({ ok: true });
    expect(mocked.expandCity).toHaveBeenCalledWith(A, 'north');
    const s = useGameStore.getState();
    expect(s.balance).toBe(700);
    expect(s.cities[0]).toMatchObject({ bounds: { x: 0, y: -5, w: 16, h: 21 }, expansions: 1 });
    // The new strip takes buildings at once.
    expect(s.placeItem('lamp-post', 3, -4)).toBe(true);
  });

  it('refreshes when the land was bought elsewhere first, and never needs a local refund', async () => {
    await useGameStore.getState().connect();
    const before = useGameStore.getState().balance;
    const calls = mocked.fetchState.mock.calls.length;
    mocked.expandCity.mockRejectedValueOnce(new (api.BackendError as unknown as new (r: string) => Error)('max_size'));
    await expect(useGameStore.getState().expandCity('east')).resolves.toEqual({ ok: false, reason: 'max_size' });
    await flush();
    expect(mocked.fetchState.mock.calls.length).toBeGreaterThan(calls);
    expect(useGameStore.getState().balance).toBe(before);
  });

  it('needs a connection to buy land', async () => {
    mocked.ensureSession.mockRejectedValue(offline());
    await expect(useGameStore.getState().expandCity('south')).resolves.toEqual({ ok: false, reason: 'offline' });
    expect(mocked.expandCity).not.toHaveBeenCalled();
  });

  it('needs a connection to buy a city', async () => {
    mocked.ensureSession.mockRejectedValue(offline());
    await expect(useGameStore.getState().createCity(null)).resolves.toEqual({ ok: false, reason: 'offline' });
    expect(mocked.createCity).not.toHaveBeenCalled();
  });

  describe('a purchase whose answer is lost', () => {
    const failed = (r: string) => new (api.BackendError as unknown as new (r: string) => Error)(r);
    let balance: number;
    /** What the server does when it completes the purchase. */
    const buys = {
      land: () => {
        Object.assign(list[0], { min_x: 0, min_y: -5, width: 16, height: 21, expansions: (list[0].expansions ?? 0) + 1 });
        balance -= 500;
      },
      city: () => {
        tiles[C] = [];
        list.push({ id: C, name: null, position: 2, lots: 0 });
        balance -= 2000;
      },
    };
    const purchases = [
      ['land', mocked.expandCity, () => useGameStore.getState().expandCity('north')],
      ['city', mocked.createCity, () => useGameStore.getState().createCity(null)],
    ] as const;

    beforeEach(async () => {
      balance = 3000;
      mocked.fetchState.mockImplementation(
        async (cityId) =>
          ({ ...stateFor(cityId ?? null), profile: { balance, avatar_id: 'timber' } }) as unknown as ServerState,
      );
      await useGameStore.getState().connect();
    });

    describe.each(purchases)('%s', (what, call, buy) => {
      it.each(['offline', 'unknown'])('is a late success when the server did charge it (%s)', async (reason) => {
        call.mockImplementationOnce(async () => {
          buys[what]();
          throw failed(reason);
        });
        await expect(buy()).resolves.toEqual({ ok: true, late: true });
        const s = useGameStore.getState();
        expect(s).toMatchObject({ balance, cloud: 'online', activeCityId: what === 'city' ? C : A });
        if (what === 'land') expect(s.cities[0]).toMatchObject({ bounds: { x: 0, y: -5, w: 16, h: 21 }, expansions: 1 });
        else expect(s.cities.map((c) => c.id)).toEqual([A, B, C]);
      });

      it.each(['offline', 'unknown'])('is unknown (Wood not spent) when the server says nothing was bought (%s)', async (reason) => {
        call.mockRejectedValueOnce(failed(reason));
        await expect(buy()).resolves.toEqual({ ok: false, reason: 'unknown' });
        expect(useGameStore.getState()).toMatchObject({ balance: 3000, cloud: 'online', activeCityId: A });
      });

      it.each(['offline', 'unknown'])('is unconfirmed when the server cannot be asked (%s)', async (reason) => {
        call.mockRejectedValueOnce(failed(reason));
        mocked.fetchState.mockRejectedValue(failed(reason));
        await expect(buy()).resolves.toEqual({ ok: false, reason: 'unconfirmed' });
        expect(useGameStore.getState().cloud).toBe(reason === 'offline' ? 'offline' : 'online');
      });

      it('still knows it went through when a refresh brought it in before the failure', async () => {
        call.mockImplementationOnce(async () => {
          buys[what]();
          await useGameStore.getState().connect();
          mocked.fetchState.mockRejectedValue(failed('offline'));
          throw failed('offline');
        });
        await expect(buy()).resolves.toEqual({ ok: true, late: true });
        expect(useGameStore.getState().balance).toBe(balance);
      });

      it('passes a clear refusal on', async () => {
        call.mockRejectedValueOnce(failed('insufficient_wood'));
        await expect(buy()).resolves.toEqual({ ok: false, reason: 'insufficient_wood' });
      });
    });
  });

  it('returns a deleted city’s buildings to the pool', async () => {
    tiles[B] = [{ x: 2, y: 2, item_id: 'lamp-post' }];
    await useGameStore.getState().connect();
    expect(useGameStore.getState().placedElsewhere).toEqual({ 'lamp-post': 1 });

    await expect(useGameStore.getState().deleteCity(B)).resolves.toEqual({ ok: true });
    const s = useGameStore.getState();
    expect(s.cities.map((c) => c.id)).toEqual([A]);
    expect(s.placedElsewhere).toEqual({});
    expect(s.placeItem('lamp-post', 3, 3)).toBe(true);
  });

  it('switches to the first city when the one on screen is deleted', async () => {
    await useGameStore.getState().connect();
    useGameStore.getState().switchCity(B);
    await flush();
    await useGameStore.getState().deleteCity(B);
    expect(useGameStore.getState()).toMatchObject({ activeCityId: A, city: [{ itemId: 'bakery', x: 1, y: 1 }] });
  });

  it('clears the city on screen in one go and drops its queued changes', async () => {
    await useGameStore.getState().connect();
    // Queued for A before the clear (not yet replayed); the clear makes it moot.
    useGameStore.setState({ pendingCity: [{ cityId: null, op: 'remove', x: 1, y: 1 }] });
    await expect(useGameStore.getState().clearCity(A)).resolves.toEqual({ ok: true });
    expect(mocked.clearCity).toHaveBeenCalledWith(A);
    const s = useGameStore.getState();
    expect(s.city).toEqual([]);
    expect(s.pendingCity).toEqual([]);
    expect(s.cities.find((c) => c.id === A)?.lots).toBe(0);
    expect(s.placeItem('bakery', 5, 5)).toBe(true);
  });

  it('clears another city and returns its buildings to the pool', async () => {
    tiles[B] = [{ x: 2, y: 2, item_id: 'lamp-post' }];
    await useGameStore.getState().connect();
    await useGameStore.getState().loadCityTiles(B);
    expect(useGameStore.getState().placedElsewhere).toEqual({ 'lamp-post': 1 });

    await expect(useGameStore.getState().clearCity(B)).resolves.toEqual({ ok: true });
    const s = useGameStore.getState();
    expect(s.city).toEqual([{ itemId: 'bakery', x: 1, y: 1 }]); // A untouched
    expect(s.cityTiles[B]).toEqual([]);
    expect(s.placedElsewhere).toEqual({});
    expect(s.placeItem('lamp-post', 3, 3)).toBe(true);
  });

  it('needs a connection to clear a city', async () => {
    mocked.ensureSession.mockRejectedValue(offline());
    await expect(useGameStore.getState().clearCity(A)).resolves.toEqual({ ok: false, reason: 'offline' });
    expect(mocked.clearCity).not.toHaveBeenCalled();
  });

  it('keeps the last city', async () => {
    list = [list[0]];
    delete tiles[B];
    await useGameStore.getState().connect();
    await expect(useGameStore.getState().deleteCity(A)).resolves.toEqual({ ok: false, reason: 'last_city' });
    expect(mocked.deleteCity).not.toHaveBeenCalled();
  });

  it('replays a change made offline in another city to that city', async () => {
    await useGameStore.getState().connect();
    useGameStore.getState().switchCity(B);
    await flush();
    useGameStore.setState({ cloud: 'offline' });
    useGameStore.getState().placeItem('lamp-post', 6, 6);
    useGameStore.getState().switchCity(A);
    expect(useGameStore.getState().pendingCity).toEqual([{ cityId: B, op: 'place', itemId: 'lamp-post', x: 6, y: 6 }]);

    await useGameStore.getState().connect();
    expect(mocked.placeItem).toHaveBeenLastCalledWith(B, 'lamp-post', 6, 6);
    expect(tiles[B]).toEqual([{ x: 6, y: 6, item_id: 'lamp-post' }]);
    expect(useGameStore.getState()).toMatchObject({ activeCityId: A, pendingCity: [], placedElsewhere: { 'lamp-post': 1 } });
  });
});

describe('recycling spare cards', () => {
  const failed = (r: string) => new (api.BackendError as unknown as new (r: string) => Error)(r);
  const PICKS = [
    { itemId: 'bakery', cards: 2 },
    { itemId: 'cobblestone-street', cards: 1 },
  ] as const;
  const recycle = () => useGameStore.getState().recycleCards(PICKS);
  let balance: number;
  let bakeries: number;
  let streets: number;
  const recycled = () => {
    balance += 12;
    bakeries -= 2;
    streets -= 4;
    return { wood: 12, balance, inventory: { bakery: bakeries, 'cobblestone-street': streets } };
  };

  beforeEach(async () => {
    [balance, bakeries, streets] = [3000, 4, 12];
    mocked.fetchState.mockImplementation(
      async () =>
        ({
          profile: { balance, avatar_id: 'timber' },
          steps: {},
          inventory: { bakery: { count: bakeries, foil: 1 }, 'cobblestone-street': { count: streets, foil: 0 } },
          city: [...serverCity],
        }) as unknown as ServerState,
    );
    mocked.recycleCards.mockReset();
    mocked.recycleCards.mockImplementation(async () => recycled());
    await useGameStore.getState().connect();
  });

  it('waits for the server, then takes over its balance and counts', async () => {
    const done = recycle();
    expect(useGameStore.getState()).toMatchObject({ balance: 3000, collection: { bakery: { count: 4 } } });
    await expect(done).resolves.toEqual({ ok: true });
    expect(mocked.recycleCards).toHaveBeenCalledWith([
      { item_id: 'bakery', cards: 2, have: 4 },
      { item_id: 'cobblestone-street', cards: 1, have: 12 },
    ]);
    const s = useGameStore.getState();
    expect(s.balance).toBe(3012);
    expect(s.collection).toEqual({ bakery: { count: 2, foil: 1 }, 'cobblestone-street': { count: 8, foil: 0 } });
  });

  it('waits for a building that is still being placed', async () => {
    let answer = () => {};
    mocked.placeItem.mockImplementationOnce(
      (_city, item_id, x, y) =>
        new Promise((resolve) => {
          answer = () => {
            serverCity.push({ x, y, item_id });
            resolve({ city_id: 'city-1', x, y, item_id });
          };
        }),
    );
    useGameStore.getState().placeItem('bakery', 2, 2);
    const done = recycle();
    await flush();
    expect(mocked.recycleCards).not.toHaveBeenCalled();
    answer();
    await expect(done).resolves.toEqual({ ok: true });
    expect(useGameStore.getState().city).toEqual([{ itemId: 'bakery', x: 2, y: 2 }]);
  });

  it('waits for a building placed while it was connecting', async () => {
    useGameStore.setState({ cloud: 'offline' });
    let answer = () => {};
    mocked.placeItem.mockImplementationOnce(
      (_city, item_id, x, y) =>
        new Promise((resolve) => {
          answer = () => resolve({ city_id: 'city-1', x, y, item_id });
        }),
    );
    // Placed at the last moment: after the queue went up, before the state is in.
    const load = mocked.fetchState.getMockImplementation()!;
    mocked.fetchState.mockImplementationOnce(async (...args) => {
      useGameStore.getState().placeItem('bakery', 2, 2);
      return load(...args);
    });
    const done = recycle();
    await flush();
    await flush();
    const calls = [mocked.placeItem.mock.calls.length, mocked.recycleCards.mock.calls.length];
    // Before the check: left open, it would hold up every later connect.
    answer();
    await expect(done).resolves.toEqual({ ok: true });
    expect(calls).toEqual([1, 0]);
  });

  it('replays a building whose request was cut off before it recycles', async () => {
    mocked.placeItem.mockRejectedValueOnce(offline());
    useGameStore.getState().placeItem('bakery', 2, 2);
    await expect(recycle()).resolves.toEqual({ ok: true });
    expect(mocked.placeItem).toHaveBeenCalledTimes(2);
    expect(mocked.placeItem.mock.invocationCallOrder[1]).toBeLessThan(mocked.recycleCards.mock.invocationCallOrder[0]);
    expect(useGameStore.getState().pendingCity).toEqual([]);
  });

  it('needs a connection', async () => {
    useGameStore.setState({ cloud: 'offline' });
    mocked.ensureSession.mockRejectedValueOnce(offline());
    await expect(recycle()).resolves.toEqual({ ok: false, reason: 'offline' });
    expect(mocked.recycleCards).not.toHaveBeenCalled();
  });

  it('passes a refusal on and refreshes the cards', async () => {
    mocked.recycleCards.mockImplementationOnce(async () => {
      bakeries = 3; // changed on another phone
      throw failed('stale_inventory');
    });
    await expect(recycle()).resolves.toEqual({ ok: false, reason: 'stale_inventory' });
    await flush();
    expect(useGameStore.getState().collection.bakery?.count).toBe(3);
  });

  describe.each(['offline', 'unknown'])('when the answer is lost (%s)', (reason) => {
    it('is a late success when the server did recycle, and is never sent again', async () => {
      mocked.recycleCards.mockImplementationOnce(async () => {
        recycled();
        throw failed(reason);
      });
      await expect(recycle()).resolves.toEqual({ ok: true, late: true });
      expect(useGameStore.getState()).toMatchObject({ balance: 3012, collection: { bakery: { count: 2 } } });
      expect(mocked.recycleCards).toHaveBeenCalledTimes(1);
    });

    it('says nothing was recycled when the server says so', async () => {
      mocked.recycleCards.mockRejectedValueOnce(failed(reason));
      await expect(recycle()).resolves.toEqual({ ok: false, reason: 'unknown' });
      expect(useGameStore.getState().collection.bakery?.count).toBe(4);
    });

    it('does not take new cards from another phone for a recycle', async () => {
      mocked.recycleCards.mockImplementationOnce(async () => {
        bakeries += 1;
        streets += 4;
        throw failed(reason);
      });
      await expect(recycle()).resolves.toEqual({ ok: false, reason: 'unknown' });
    });

    it('is unconfirmed when the server cannot be asked', async () => {
      mocked.recycleCards.mockRejectedValueOnce(failed(reason));
      mocked.fetchState.mockRejectedValue(failed(reason));
      await expect(recycle()).resolves.toEqual({ ok: false, reason: 'unconfirmed' });
    });
  });
});

describe('reminders', () => {
  const reschedule = jest.fn(async () => {});
  beforeEach(() => {
    setReminderSync(reschedule);
    useGameStore.setState({ notify: DEFAULT_NOTIFY, notifyAsked: false, packReadyNotified: false });
  });
  afterEach(() => setReminderSync(null));

  it('plans the reminders again after every connect', async () => {
    await useGameStore.getState().connect();
    expect(useGameStore.getState().cloud).toBe('online');
    expect(reschedule).toHaveBeenCalledTimes(1);
  });

  it('turns reminders on only once the phone allows them', async () => {
    jest.mocked(askPermission).mockResolvedValueOnce('denied');
    useGameStore.setState({ notify: { ...DEFAULT_NOTIFY, walk: false } });
    await expect(useGameStore.getState().enableReminders()).resolves.toBe('denied');
    // A phone where notifications can't run says so, rather than "denied".
    jest.mocked(askPermission).mockResolvedValueOnce('unavailable');
    await expect(useGameStore.getState().enableReminders()).resolves.toBe('unavailable');
    expect(useGameStore.getState()).toMatchObject({ notifyAsked: true, notify: { enabled: false } });
    expect(reschedule).not.toHaveBeenCalled();

    await expect(useGameStore.getState().enableReminders()).resolves.toBe('on');
    // Every kind comes on with the switch.
    expect(useGameStore.getState().notify).toMatchObject({ enabled: true, walk: true, packReady: true, expiring: true });
    expect(reschedule).toHaveBeenCalledTimes(1);
  });

  it('remembers a "not now" without scheduling anything', () => {
    useGameStore.getState().declineReminders();
    expect(useGameStore.getState()).toMatchObject({ notifyAsked: true, notify: DEFAULT_NOTIFY });
    expect(reschedule).not.toHaveBeenCalled();
  });

  it('merges a settings change and plans again', () => {
    useGameStore.getState().setNotify({ time: { h: 9, m: 0 }, preset: 'morning' });
    expect(useGameStore.getState().notify).toEqual({ ...DEFAULT_NOTIFY, time: { h: 9, m: 0 }, preset: 'morning' });
    expect(reschedule).toHaveBeenCalledTimes(1);
  });

  it('ends the pack-ready stretch with a purchase', async () => {
    useGameStore.setState({ cloud: 'online', balance: 300, packReadyNotified: true });
    mocked.buyPack.mockResolvedValue({
      opening_id: 'o-1',
      set_id: 'cozy-downtown',
      balance: 0,
      cards: [{ position: 0, item_id: 'lamp-post', rarity: 'common', foil: false }],
    });
    await expect(useGameStore.getState().buyPack('cozy-downtown')).resolves.toEqual({ ok: true });
    expect(useGameStore.getState().packReadyNotified).toBe(false);
    expect(reschedule).toHaveBeenCalled();
  });

  it('forgets the stretch on sign-out but keeps the settings (they belong to the phone)', async () => {
    const notify = { ...DEFAULT_NOTIFY, enabled: true };
    useGameStore.setState({
      cloud: 'online',
      accountEmail: 'bry@example.com',
      profilePending: false,
      notify,
      notifyAsked: true,
      packReadyNotified: true,
    });
    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');
    expect(useGameStore.getState()).toMatchObject({ notify, notifyAsked: true, packReadyNotified: false });
    useGameStore.getState().pauseLive();
  });
});

describe('push token', () => {
  const TOKEN = 'ExponentPushToken[phone-1]';

  beforeEach(() => {
    jest.mocked(pushSupported).mockReturnValue(true);
    jest.mocked(pushToken).mockResolvedValue(TOKEN);
    jest.mocked(permissionStatus).mockResolvedValue('granted');
  });
  afterEach(() => {
    useGameStore.getState().pauseLive();
    jest.mocked(pushSupported).mockReturnValue(false);
    jest.mocked(pushToken).mockResolvedValue(null);
    jest.mocked(permissionStatus).mockResolvedValue('granted');
  });

  it('registers on connect with news on, and only once', async () => {
    await useGameStore.getState().connect();
    await flush();

    expect(mocked.registerPushToken).toHaveBeenCalledTimes(1);
    expect(mocked.registerPushToken).toHaveBeenCalledWith(TOKEN, expect.any(String), true);
    expect(useGameStore.getState().pushSent).toEqual({ token: TOKEN, news: true });

    await useGameStore.getState().connect();
    await flush();
    expect(mocked.registerPushToken).toHaveBeenCalledTimes(1);
  });

  it('registers as soon as it has a session, before the steps go up', async () => {
    useGameStore.setState({ stepsToday: 1200 });

    await useGameStore.getState().connect();
    await flush();

    // It starts first (checking the permission); the two then run side by side.
    expect(mocked.syncSteps).toHaveBeenCalled();
    expect(jest.mocked(permissionStatus).mock.invocationCallOrder[0]).toBeLessThan(
      mocked.syncSteps.mock.invocationCallOrder[0],
    );
    expect(mocked.registerPushToken).toHaveBeenCalledTimes(1);
  });

  it('registers even when the state download fails', async () => {
    mocked.fetchState.mockRejectedValueOnce(offline());

    await useGameStore.getState().connect();
    await flush();

    expect(useGameStore.getState().cloud).toBe('offline');
    expect(mocked.registerPushToken).toHaveBeenCalledTimes(1);
    expect(useGameStore.getState().pushSent).toEqual({ token: TOKEN, news: true });
  });

  it('registers even when the step sync fails', async () => {
    useGameStore.setState({ stepsToday: 1200 });
    mocked.syncSteps.mockRejectedValueOnce(new Error('boom'));

    await useGameStore.getState().connect();
    await flush();

    expect(mocked.fetchState).not.toHaveBeenCalled();
    expect(mocked.registerPushToken).toHaveBeenCalledTimes(1);
    expect(useGameStore.getState().pushSent).toEqual({ token: TOKEN, news: true });
  });

  it.each(['denied', 'undetermined'] as const)('asks Expo for nothing while notifications are %s', async (status) => {
    jest.mocked(permissionStatus).mockResolvedValue(status);

    await useGameStore.getState().connect();
    await flush();

    expect(pushToken).not.toHaveBeenCalled();
    expect(mocked.registerPushToken).not.toHaveBeenCalled();
    expect(mocked.unregisterPushToken).not.toHaveBeenCalled();
    expect(useGameStore.getState().pushSent).toBeNull();
  });

  // `news: false` is what builds before #268 registered for players who refused.
  it.each([true, false])('removes a registered token (news %s) once notifications are not allowed', async (news) => {
    useGameStore.setState({ pushSent: { token: TOKEN, news } });
    jest.mocked(permissionStatus).mockResolvedValue('denied');

    await useGameStore.getState().connect();
    await flush();

    expect(mocked.unregisterPushToken).toHaveBeenCalledTimes(1);
    expect(mocked.unregisterPushToken).toHaveBeenCalledWith(TOKEN);
    expect(stopTokenUpdates).toHaveBeenCalled();
    expect(pushToken).not.toHaveBeenCalled();
    expect(mocked.registerPushToken).not.toHaveBeenCalled();
    expect(useGameStore.getState()).toMatchObject({ pushSent: null, pushNews: true });

    await useGameStore.getState().connect();
    await flush();
    expect(mocked.unregisterPushToken).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['offline', () => offline()],
    ['refused by the server', () => new Error('boom')],
  ])('tries a removal again on the next connect when it was %s', async (_name, error) => {
    const sent = { token: TOKEN, news: true };
    useGameStore.setState({ pushSent: sent });
    jest.mocked(permissionStatus).mockResolvedValue('denied');
    mocked.unregisterPushToken.mockRejectedValueOnce(error());

    await useGameStore.getState().connect();
    await flush();
    expect(useGameStore.getState().pushSent).toEqual(sent);

    await useGameStore.getState().connect();
    await flush();
    expect(mocked.unregisterPushToken).toHaveBeenCalledTimes(2);
    expect(useGameStore.getState().pushSent).toBeNull();
  });

  it('registers once notifications are allowed later in the phone settings', async () => {
    jest.mocked(permissionStatus).mockResolvedValue('denied');
    await useGameStore.getState().connect();
    await flush();
    expect(mocked.registerPushToken).not.toHaveBeenCalled();

    jest.mocked(permissionStatus).mockResolvedValue('granted');
    await useGameStore.getState().connect();
    await flush();
    expect(mocked.registerPushToken).toHaveBeenCalledWith(TOKEN, expect.any(String), true);
    expect(useGameStore.getState().pushSent).toEqual({ token: TOKEN, news: true });
  });

  it('registers at once when notifications are allowed in the app', async () => {
    jest.mocked(permissionStatus).mockResolvedValue('undetermined');
    await useGameStore.getState().connect();
    await flush();
    expect(mocked.registerPushToken).not.toHaveBeenCalled();

    jest.mocked(permissionStatus).mockResolvedValue('granted');
    await expect(useGameStore.getState().enableReminders()).resolves.toBe('on');
    await flush();
    expect(mocked.registerPushToken).toHaveBeenCalledWith(TOKEN, expect.any(String), true);
  });

  it.each([null, { token: TOKEN, news: true }])('changes nothing when the permission check fails (%j)', async (sent) => {
    useGameStore.setState({ pushSent: sent });
    jest.mocked(permissionStatus).mockResolvedValue('unavailable');

    await useGameStore.getState().connect();
    await flush();

    expect(pushToken).not.toHaveBeenCalled();
    expect(stopTokenUpdates).not.toHaveBeenCalled();
    expect(mocked.registerPushToken).not.toHaveBeenCalled();
    expect(mocked.unregisterPushToken).not.toHaveBeenCalled();
    expect(useGameStore.getState().pushSent).toEqual(sent);
  });

  it('sends a switch change at once while online', async () => {
    useGameStore.setState({ cloud: 'online', pushSent: { token: TOKEN, news: true } });

    useGameStore.getState().setPushNews(false);
    await flush();

    expect(mocked.registerPushToken).toHaveBeenCalledWith(TOKEN, expect.any(String), false);
    expect(useGameStore.getState()).toMatchObject({ pushNews: false, pushSent: { token: TOKEN, news: false } });
  });

  it('queues a switch change made offline until the next connect', async () => {
    useGameStore.setState({ cloud: 'offline', pushSent: { token: TOKEN, news: true } });

    useGameStore.getState().setPushNews(false);
    await flush();
    expect(mocked.registerPushToken).not.toHaveBeenCalled();
    expect(useGameStore.getState().pushSent).toEqual({ token: TOKEN, news: true });

    await useGameStore.getState().connect();
    await flush();
    expect(mocked.registerPushToken).toHaveBeenCalledWith(TOKEN, expect.any(String), false);
  });

  it('stays pending when the registration is cut off', async () => {
    mocked.registerPushToken.mockRejectedValueOnce(offline());

    await useGameStore.getState().connect();
    await flush();
    expect(useGameStore.getState().pushSent).toBeNull();

    await useGameStore.getState().connect();
    await flush();
    expect(useGameStore.getState().pushSent).toEqual({ token: TOKEN, news: true });
  });

  it('does nothing in Expo Go', async () => {
    jest.mocked(pushSupported).mockReturnValue(false);
    jest.mocked(pushToken).mockResolvedValue(null);

    await useGameStore.getState().connect();
    useGameStore.getState().setPushNews(false);
    await flush();

    expect(pushToken).not.toHaveBeenCalled();
    expect(mocked.registerPushToken).not.toHaveBeenCalled();
  });

  it('unregisters before signing out, then the new guest registers the phone', async () => {
    useGameStore.setState({
      cloud: 'online',
      accountEmail: 'bry@example.com',
      profilePending: false,
      pushSent: { token: TOKEN, news: true },
    });
    mocked.ensureSession.mockResolvedValue('guest-2');

    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');
    await flush();
    await flush();

    expect(mocked.unregisterPushToken).toHaveBeenCalledWith(TOKEN);
    expect(mocked.unregisterPushToken.mock.invocationCallOrder[0]).toBeLessThan(
      mocked.signOutDevice.mock.invocationCallOrder[0],
    );
    // The new guest's first connect registers the token again (for the guest).
    expect(mocked.registerPushToken.mock.invocationCallOrder[0]).toBeGreaterThan(
      mocked.signOutDevice.mock.invocationCallOrder[0],
    );
    expect(useGameStore.getState().pushSent).toEqual({ token: TOKEN, news: true });
  });

  it('signs out even when the unregister fails', async () => {
    useGameStore.setState({ cloud: 'online', accountEmail: 'bry@example.com', pushSent: { token: TOKEN, news: true } });
    mocked.unregisterPushToken.mockRejectedValueOnce(new Error('boom'));

    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');
    expect(mocked.signOutDevice).toHaveBeenCalledTimes(1);
  });

  it('signs out without asking Expo for a token while notifications are refused', async () => {
    useGameStore.setState({ cloud: 'online', accountEmail: 'bry@example.com' });
    jest.mocked(permissionStatus).mockResolvedValue('denied');

    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');
    await flush();

    expect(pushToken).not.toHaveBeenCalled();
    expect(mocked.unregisterPushToken).not.toHaveBeenCalled();
    expect(mocked.registerPushToken).not.toHaveBeenCalled();
  });

  it('still finds the token at sign-out when its registration was never confirmed', async () => {
    useGameStore.setState({ cloud: 'online', accountEmail: 'bry@example.com' });

    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');

    expect(mocked.unregisterPushToken).toHaveBeenCalledWith(TOKEN);
  });

  it('removes a refused token as the guest, before signing in to another account', async () => {
    useGameStore.setState({ cloud: 'online', pushSent: { token: TOKEN, news: true } });
    jest.mocked(permissionStatus).mockResolvedValue('denied');
    mocked.verifySignInCode.mockResolvedValue(SIGNED_IN);
    mocked.getAccountEmail.mockResolvedValueOnce('bry@example.com');

    await useGameStore.getState().signIn('bry@example.com', '123456');
    await flush();

    expect(mocked.unregisterPushToken).toHaveBeenCalledTimes(1);
    expect(mocked.unregisterPushToken.mock.invocationCallOrder[0]).toBeLessThan(
      mocked.verifySignInCode.mock.invocationCallOrder[0],
    );
    expect(mocked.registerPushToken).not.toHaveBeenCalled();
    expect(useGameStore.getState()).toMatchObject({ accountEmail: 'bry@example.com', pushSent: null });
  });

  it('signs in even when removing a refused token fails', async () => {
    useGameStore.setState({ cloud: 'online', pushSent: { token: TOKEN, news: true } });
    jest.mocked(permissionStatus).mockResolvedValue('denied');
    mocked.unregisterPushToken.mockRejectedValueOnce(new Error('boom'));
    mocked.verifySignInCode.mockResolvedValue(SIGNED_IN);
    mocked.getAccountEmail.mockResolvedValueOnce('bry@example.com');

    await useGameStore.getState().signIn('bry@example.com', '123456');

    expect(useGameStore.getState().accountEmail).toBe('bry@example.com');
  });

  it('moves the token to the account on sign-in, keeping the news choice', async () => {
    useGameStore.setState({ cloud: 'online', pushNews: false, pushSent: { token: TOKEN, news: false } });
    mocked.verifySignInCode.mockResolvedValue(SIGNED_IN);

    await useGameStore.getState().signIn('bry@example.com', '123456');
    await flush();

    expect(mocked.registerPushToken).toHaveBeenCalledTimes(1);
    expect(mocked.registerPushToken.mock.invocationCallOrder[0]).toBeGreaterThan(
      mocked.verifySignInCode.mock.invocationCallOrder[0],
    );
    expect(mocked.registerPushToken).toHaveBeenCalledWith(TOKEN, expect.any(String), false);
    expect(useGameStore.getState()).toMatchObject({ pushNews: false, pushSent: { token: TOKEN, news: false } });
  });
});

describe('Legendary meter', () => {
  const cards = [
    { position: 0, item_id: 'lamp-post', rarity: 'common', foil: false },
    { position: 1, item_id: 'bakery', rarity: 'uncommon', foil: false },
  ];

  beforeEach(() => {
    useGameStore.setState({
      cloud: 'online',
      balance: 600,
      pity: { 'cozy-downtown': { sinceLegendary: 10, sinceEpic: 4 }, 'neon-harbor': { sinceLegendary: 3, sinceEpic: 3 } },
    });
  });
  afterEach(() => useGameStore.getState().pauseLive());

  it("adopts buy_pack's counts and hands the summary the meter's move", async () => {
    mocked.buyPack.mockResolvedValue({
      opening_id: 'o-1',
      set_id: 'cozy-downtown',
      balance: 300,
      cards,
      pity: { since_legendary: 11, since_epic: 0, guaranteed: 'epic' },
    });
    await expect(useGameStore.getState().buyPack('cozy-downtown')).resolves.toEqual({ ok: true });
    const s = useGameStore.getState();
    expect(s.pity).toEqual({
      'cozy-downtown': { sinceLegendary: 11, sinceEpic: 0 },
      // Other sets keep their own meter.
      'neon-harbor': { sinceLegendary: 3, sinceEpic: 3 },
    });
    expect(s.pendingPack?.news.pity).toEqual({
      before: { sinceLegendary: 10, sinceEpic: 4 },
      after: { sinceLegendary: 11, sinceEpic: 0 },
      guaranteed: 'epic',
    });
  });

  it('counts the pack from its cards when the answer has no meter', async () => {
    mocked.buyPack.mockResolvedValue({ opening_id: 'o-2', set_id: 'blossom-gardens', balance: 100, cards });
    await useGameStore.getState().buyPack('blossom-gardens');
    expect(useGameStore.getState().pity['blossom-gardens']).toEqual({ sinceLegendary: 1, sinceEpic: 1 });
    expect(useGameStore.getState().pendingPack?.news.pity.guaranteed).toBeNull();
  });

  it('starts over at zero after a reset', async () => {
    mocked.resetProgress.mockResolvedValue(undefined as never);
    await expect(useGameStore.getState().reset()).resolves.toBe('done');
    expect(useGameStore.getState().pity).toEqual({});
  });
});

describe('foil Wood and foil sets', () => {
  const cards = [
    { position: 0, item_id: 'lamp-post', rarity: 'common', foil: true, foil_wood: 10 },
    { position: 1, item_id: 'bakery', rarity: 'uncommon', foil: false, foil_wood: 0 },
  ];
  const answer = { opening_id: 'o-1', set_id: 'cozy-downtown', cards };

  beforeEach(() => useGameStore.setState({ cloud: 'online', balance: 600 }));
  afterEach(() => useGameStore.getState().pauseLive());

  it("takes the server's balance as it is and hands the summary what the foils paid", async () => {
    mocked.buyPack.mockResolvedValue({ ...answer, balance: 310, foil: { wood: 10, set_reward: null } });
    await expect(useGameStore.getState().buyPack('cozy-downtown')).resolves.toEqual({ ok: true });
    const s = useGameStore.getState();
    expect(s.balance).toBe(310);
    expect(s.pendingPack?.cards.map((c) => c.foilWood)).toEqual([10, 0]);
    expect(s.pendingPack?.news.foil).toEqual({ before: 0, after: 1, wood: 10, reward: null, newFoils: new Map([[0, 1]]) });
    expect(s.collection['golden-carousel']).toBeUndefined();
  });

  it('adds a granted building with the cards, ready to place at once', async () => {
    mocked.buyPack.mockResolvedValue({
      ...answer,
      balance: 1310,
      foil: { wood: 10, set_reward: { item_id: 'golden-carousel', wood: 1000 } },
    });
    await useGameStore.getState().buyPack('cozy-downtown');
    const s = useGameStore.getState();
    expect(s.balance).toBe(1310);
    expect(s.collection['golden-carousel']).toEqual({ count: 1, foil: 0 });
    expect(s.pendingPack?.news.foil.reward).toEqual({ itemId: 'golden-carousel', wood: 1000 });
    expect(s.placeItem('golden-carousel', 4, 4)).toBe(true);
    await flush();
    expect(mocked.placeItem).toHaveBeenCalledWith(null, 'golden-carousel', 4, 4);
  });

  it('opens the pack as usual when the answer has no foil data (an older server)', async () => {
    const plain = cards.map(({ foil_wood: _, ...c }) => c);
    mocked.buyPack.mockResolvedValue({ ...answer, balance: 300, cards: plain });
    await expect(useGameStore.getState().buyPack('cozy-downtown')).resolves.toEqual({ ok: true });
    const s = useGameStore.getState();
    expect(s.pendingPack?.cards.map((c) => c.foilWood)).toEqual([0, 0]);
    expect(s.pendingPack?.news.foil).toEqual({ before: 0, after: 1, wood: 0, reward: null, newFoils: new Map([[0, 1]]) });
  });
});

describe('reset is for guests only (#132)', () => {
  beforeEach(() => {
    mocked.resetProgress.mockReset();
    useGameStore.setState({ cloud: 'online', accountEmail: null, balance: 999 });
  });
  afterEach(() => {
    useGameStore.setState({ accountEmail: null });
    useGameStore.getState().pauseLive();
  });

  it('never asks the server to wipe an email account', async () => {
    useGameStore.setState({ accountEmail: 'player@example.test' });
    await expect(useGameStore.getState().reset()).resolves.toBe('not_guest');
    expect(mocked.resetProgress).not.toHaveBeenCalled();
    expect(useGameStore.getState().balance).toBe(999);
  });

  it("keeps everything when the server refuses (the phone thought it was a guest)", async () => {
    mocked.resetProgress.mockRejectedValue(new api.BackendError('not_guest'));
    await expect(useGameStore.getState().reset()).resolves.toBe('not_guest');
    expect(useGameStore.getState().balance).toBe(999);
  });

  it('says offline without calling the server', async () => {
    useGameStore.setState({ cloud: 'offline' });
    await expect(useGameStore.getState().reset()).resolves.toBe('offline');
    expect(mocked.resetProgress).not.toHaveBeenCalled();
  });
});

describe('a pack purchase whose answer is lost', () => {
  const failed = (r: string) => new (api.BackendError as unknown as new (r: string) => Error)(r);
  const reschedule = jest.fn(async () => {});
  /** The server's state with this many packs opened, one lamp post in each. */
  const serverHas = (packs_opened: number, balance: number) =>
    mocked.fetchState.mockResolvedValue({
      profile: { balance, packs_opened },
      steps: {},
      inventory: { 'lamp-post': { count: packs_opened, foil: 0 } },
      city: [],
    } as unknown as ServerState);
  const buy = () => useGameStore.getState().buyPack('cozy-downtown');

  beforeEach(() => {
    setReminderSync(reschedule);
    serverHas(2, 300);
    useGameStore.setState({
      cloud: 'online',
      balance: 300,
      packsOpened: 2,
      collection: { 'lamp-post': { count: 2, foil: 0 } },
      packReadyNotified: true,
    });
  });
  afterEach(() => setReminderSync(null));

  it.each(['offline', 'unknown'])('is delivered late when the server did charge it (%s)', async (reason) => {
    mocked.buyPack.mockImplementationOnce(async () => {
      serverHas(3, 0);
      throw failed(reason);
    });
    await expect(buy()).resolves.toEqual({ ok: false, reason: 'delivered_late' });
    expect(useGameStore.getState()).toMatchObject({
      balance: 0,
      packsOpened: 3,
      collection: { 'lamp-post': { count: 3 } },
      packReadyNotified: false,
      cloud: 'online',
    });
    expect(reschedule).toHaveBeenCalled();
  });

  it.each(['offline', 'unknown'])('is unknown (Wood not spent) when the server says nothing was bought (%s)', async (reason) => {
    mocked.buyPack.mockRejectedValueOnce(failed(reason));
    await expect(buy()).resolves.toEqual({ ok: false, reason: 'unknown' });
    expect(useGameStore.getState()).toMatchObject({ balance: 300, packsOpened: 2, packReadyNotified: true, cloud: 'online' });
  });

  it.each(['offline', 'unknown'])('is unconfirmed when the server cannot be asked (%s)', async (reason) => {
    mocked.buyPack.mockRejectedValueOnce(failed(reason));
    mocked.fetchState.mockRejectedValue(failed(reason));
    await expect(buy()).resolves.toEqual({ ok: false, reason: 'unconfirmed' });
    expect(useGameStore.getState().cloud).toBe(reason === 'offline' ? 'offline' : 'online');
  });

  it('stays offline when there was no connection to begin with', async () => {
    useGameStore.setState({ cloud: 'offline' });
    mocked.ensureSession.mockRejectedValue(offline());
    await expect(buy()).resolves.toEqual({ ok: false, reason: 'offline' });
    expect(mocked.buyPack).not.toHaveBeenCalled();
  });

  it.each(['insufficient_wood', 'set_not_available'])('passes a clear refusal on and refreshes (%s)', async (reason) => {
    serverHas(2, 120);
    mocked.buyPack.mockRejectedValueOnce(failed(reason));
    await expect(buy()).resolves.toEqual({ ok: false, reason });
    await flush();
    expect(useGameStore.getState()).toMatchObject({ balance: 120, cloud: 'online' });
  });
});

describe('quick taps on a buy button (#413)', () => {
  const cards = [{ position: 1, item_id: 'bakery', rarity: 'uncommon', foil: false, foil_wood: 0 }];
  const answer = { opening_id: 'o-1', set_id: 'cozy-downtown', balance: 700, cards };
  const buy = () => useGameStore.getState().buyPack('cozy-downtown');
  const failed = (reason: string) => new (api.BackendError as unknown as new (r: string) => Error)(reason);
  const IGNORED = { ok: false, reason: 'already_buying' };

  beforeEach(() => {
    mocked.buyPack.mockReset();
    mocked.buyPack.mockResolvedValue(answer);
    mocked.fetchState.mockResolvedValue({
      profile: { balance: 1000, packs_opened: 3, avatar_id: 'timber' },
      steps: {},
      inventory: {},
      city: [],
      cities: [],
    } as unknown as ServerState);
    useGameStore.setState({ cloud: 'online', balance: 1000, packsOpened: 3, collection: {}, pendingPack: null });
  });
  afterEach(() => useGameStore.getState().pauseLive());

  it('buys one pack', async () => {
    const taps = [buy(), buy(), buy()];
    await expect(Promise.all(taps)).resolves.toEqual([{ ok: true }, IGNORED, IGNORED]);
    expect(mocked.buyPack).toHaveBeenCalledTimes(1);
    expect(useGameStore.getState()).toMatchObject({ balance: 700, packsOpened: 4 });
  });

  it('buys again once the first pack is there', async () => {
    await buy();
    await expect(buy()).resolves.toEqual({ ok: true });
    expect(mocked.buyPack).toHaveBeenCalledTimes(2);
  });

  it.each(['insufficient_wood', 'offline', 'unknown'])('buys again after a purchase that failed (%s)', async (reason) => {
    mocked.buyPack.mockRejectedValueOnce(failed(reason));
    const [first, second] = await Promise.all([buy(), buy()]);
    expect(first.ok).toBe(false);
    expect(second).toEqual(IGNORED);
    useGameStore.setState({ cloud: 'online' });
    await expect(buy()).resolves.toEqual({ ok: true });
  });
});

describe('server answers that are out of date (#359)', () => {
  const HOME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const SECOND = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const state = () => useGameStore.getState();
  const tick = (ms = 0) => jest.advanceTimersByTimeAsync(ms);
  const daysAgo = (n: number) => {
    const now = new Date();
    return dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
  };

  let server: {
    steps: Record<string, number>;
    lifetime: number;
    balance: number;
    packs: number;
    bakeries: number;
    city: ServerState['city'];
    cities: { id: string; name: null; position: number; lots: number; expansions: number }[];
  };
  let nudge: () => void;

  /** What the server would answer right now. */
  const snapshot = () =>
    structuredClone({
      profile: {
        display_name: 'Walker',
        step_goal: 6000,
        avatar_id: 'timber',
        balance: server.balance,
        lifetime_steps: server.lifetime,
        packs_opened: server.packs,
      },
      steps: server.steps,
      inventory: { bakery: { count: server.bakeries, foil: 0 }, 'lamp-post': { count: 1, foil: 0 } },
      city: server.city,
      cities: server.cities,
      city_id: HOME,
      placed: {},
    }) as unknown as ServerState;

  /** Requests still out when a test ends (or fails), which would hang the next one. */
  let open: (() => void)[];

  /**
   * Holds back the answer of the next request. The server handles it when it's `asked`
   * (the answer is old by the time it arrives) or only when it's `answered`.
   */
  const hold = <T>(
    call: { mockImplementationOnce: (fn: () => Promise<T>) => unknown },
    handle: () => T,
    handled: 'asked' | 'answered' = 'asked',
  ) => {
    let answer = () => {};
    let lose = () => {};
    call.mockImplementationOnce(() => {
      const early = handled === 'asked' ? handle() : null;
      return new Promise<T>((resolve, reject) => {
        answer = () => resolve(early ?? handle());
        lose = () => reject(offline());
        open.push(lose);
      });
    });
    return {
      answer: async () => {
        answer();
        await tick();
      },
      lose: async () => {
        lose();
        await tick();
      },
    };
  };
  const holdState = (handled?: 'asked' | 'answered') => hold(mocked.fetchState as never, snapshot, handled);

  /** Asks for the state in each of the two ways the app does. */
  const ask = {
    connect: async () => {
      void state().connect();
      await tick();
    },
    refresh: async () => {
      nudge();
      await tick(400);
    },
  };

  const packBought = () => {
    server.packs += 1;
    server.bakeries += 1;
    server.balance -= 300;
    return {
      opening_id: 'o-1',
      set_id: 'cozy-downtown',
      balance: server.balance,
      cards: [{ position: 0, item_id: 'bakery', rarity: 'uncommon', foil: false }],
    };
  };

  beforeEach(async () => {
    jest.useFakeTimers();
    open = [];
    for (const call of [mocked.moveItem, mocked.expandCity, mocked.createCity, mocked.recycleCards]) call.mockReset();
    server = {
      steps: { [dayKey()]: 1000 },
      lifetime: 1000,
      balance: 3000,
      packs: 2,
      bakeries: 3,
      city: [],
      cities: [{ id: HOME, name: null, position: 0, lots: 0, expansions: 0 }],
    };
    mocked.subscribePlayer.mockImplementation(async (_user, onChange) => {
      nudge = onChange;
      return () => {};
    });
    mocked.fetchState.mockReset();
    mocked.fetchState.mockImplementation(async () => snapshot());
    mocked.syncSteps.mockImplementation(async (day, total) => {
      const had = server.steps[day] ?? 0;
      const steps = Math.max(had, Math.min(total, 60000));
      const wood = Math.floor((steps - had) / 10);
      server.steps[day] = steps;
      server.lifetime += steps - had;
      server.balance += wood;
      return { day, steps, credited: steps - had, wood, balance: server.balance };
    });
    mocked.placeItem.mockImplementation(async (_city, item_id, x, y) => {
      server.city.push({ x, y, item_id });
      return { city_id: HOME, x, y, item_id };
    });
    mocked.buyPack.mockReset();
    mocked.buyPack.mockImplementation(async () => packBought());
    await state().connect();
    await tick();
  });

  afterEach(async () => {
    open.forEach((lose) => lose());
    // Lets the step timer run out: it lives outside the store.
    await tick(5000);
    state().pauseLive();
    jest.useRealTimers();
  });

  describe('steps', () => {
    it.each(['connect', 'refresh'] as const)('keeps steps counted while the answer of a %s is on its way', async (how) => {
      const old = holdState();
      await ask[how]();
      state().addSteps(50);
      await old.answer();

      expect(state()).toMatchObject({ stepsToday: 1050, lifetimeSteps: 1050, cloud: 'online' });
      await tick(1200);
      expect(server.steps[dayKey()]).toBe(1050);
    });

    it('sends steps whose timer ran out while connecting', async () => {
      const old = holdState();
      await ask.connect();
      state().addSteps(50);
      await tick(3000);
      await old.answer();

      expect(state().stepsToday).toBe(1050);
      expect(server.steps[dayKey()]).toBe(1050);
    });

    it('keeps steps confirmed after the answer was requested, and their Wood', async () => {
      const old = holdState();
      await ask.refresh();
      state().addSteps(500);
      await tick(1200);
      expect(server.steps[dayKey()]).toBe(1500);
      await old.answer();

      expect(state()).toMatchObject({ stepsToday: 1500, lifetimeSteps: 1500, balance: 3050 });
    });

    it('keeps past days raised while connecting, and sends them once it is done', async () => {
      const old = holdState();
      await ask.connect();
      state().raisePastDays([
        { key: daysAgo(2), steps: 4000 },
        { key: daysAgo(1), steps: 3000 },
      ]);
      await old.answer();

      expect(state()).toMatchObject({
        history: { [daysAgo(2)]: 4000, [daysAgo(1)]: 3000 },
        lifetimeSteps: 8000,
      });
      expect(server.steps).toMatchObject({ [daysAgo(2)]: 4000, [daysAgo(1)]: 3000 });
    });

    it('keeps past days confirmed after the answer was requested', async () => {
      const old = holdState();
      await ask.refresh();
      state().raisePastDays([{ key: daysAgo(1), steps: 3000 }]);
      await tick();
      await old.answer();
      expect(state()).toMatchObject({ history: { [daysAgo(1)]: 3000 }, lifetimeSteps: 4000 });
    });

    it('takes the server’s number once it confirmed a day, and stops sending', async () => {
      state().addSteps(64000);
      await tick(1200);
      const sent = mocked.syncSteps.mock.calls.length;
      await ask.refresh();
      expect(state()).toMatchObject({ stepsToday: 60000, lifetimeSteps: 60000 });

      await ask.refresh();
      await tick(10000);
      expect(mocked.syncSteps.mock.calls.length).toBe(sent);
    });
  });

  it('sends a total read from the phone', async () => {
    state().raiseStepsToday(1700);
    await tick(1200);
    expect(server.steps[dayKey()]).toBe(1700);
  });

  it('refuses to sign out while steps can’t be sent', async () => {
    const failed = new (api.BackendError as unknown as new (r: string) => Error)('unknown');
    useGameStore.setState({ accountEmail: 'bry@example.com' });
    state().addSteps(50);
    mocked.syncSteps.mockRejectedValueOnce(failed);
    await expect(state().signOut()).resolves.toBe('unsynced');
    expect(mocked.signOutDevice).not.toHaveBeenCalled();
    expect(state().stepsToday).toBe(1050);
    useGameStore.setState({ accountEmail: null });
  });

  it('keeps an answer from before a reset out', async () => {
    const old = holdState();
    await ask.refresh();
    const fresh = holdState();
    void state().reset();
    await tick();
    await old.answer();
    expect(state().packsOpened).toBe(0);
    await fresh.answer();
  });

  it('sends a day again after a failure, but not one the server refuses', async () => {
    const failed = (reason: string) => new (api.BackendError as unknown as new (r: string) => Error)(reason);
    const sentDays = () => mocked.syncSteps.mock.calls.map(([day]) => day);
    mocked.syncSteps.mockRejectedValueOnce(failed('day_out_of_range')).mockRejectedValueOnce(failed('unknown'));
    state().raisePastDays([
      { key: daysAgo(3), steps: 2000 },
      { key: daysAgo(2), steps: 3000 },
    ]);
    await tick();
    mocked.syncSteps.mockClear();

    state().addSteps(10);
    await tick(1200);
    expect(sentDays()).toEqual([daysAgo(2), dayKey()]);
    expect(server.steps[daysAgo(2)]).toBe(3000);
  });

  describe('a day the server refuses (#364)', () => {
    const failed = (reason: string) => new (api.BackendError as unknown as new (r: string) => Error)(reason);
    /** The server fails these days with `reason`, and takes the others as usual. */
    const refuse = (days: string[], reason = 'day_out_of_range') => {
      const take = mocked.syncSteps.getMockImplementation()!;
      mocked.syncSteps.mockImplementation(async (day, steps) => {
        if (days.includes(day)) throw failed(reason);
        return take(day, steps);
      });
    };

    it('is skipped while connecting', async () => {
      // An evening behind UTC: the server is a day ahead, so the oldest day is too old for it.
      refuse([daysAgo(7)]);
      useGameStore.setState({ history: { [daysAgo(7)]: 4000, [daysAgo(1)]: 3000 }, stepsToday: 1200 });
      await ask.connect();

      expect(state()).toMatchObject({ cloud: 'online', stepsToday: 1200, history: { [daysAgo(1)]: 3000 } });
      expect(server.steps).toEqual({ [daysAgo(1)]: 3000, [dayKey()]: 1200 });
      await expect(state().buyPack('cozy-downtown')).resolves.toEqual({ ok: true });
    });

    it('still ends offline after any other error', async () => {
      refuse([daysAgo(7)], 'unknown');
      useGameStore.setState({ history: { [daysAgo(7)]: 4000 } });
      await ask.connect();
      expect(state()).toMatchObject({ cloud: 'offline', history: { [daysAgo(7)]: 4000 } });
    });

    it('keeps today’s steps when the phone’s date is wrong', async () => {
      refuse([dayKey()]);
      server.steps = {};
      state().addSteps(500);
      await tick(1200);
      await ask.connect();
      expect(state()).toMatchObject({ cloud: 'online', stepsToday: 1500 });
      await ask.refresh();
      expect(state().stepsToday).toBe(1500);
    });

    it('keeps today’s steps from before the app was opened when the phone’s date is wrong', async () => {
      refuse([dayKey()]);
      server.steps = {};
      // Loaded from the cache: nothing was counted since the app opened.
      useGameStore.setState({ stepsToday: 800 });
      await ask.connect();
      expect(state()).toMatchObject({ cloud: 'online', stepsToday: 800 });
    });
  });

  describe('buildings', () => {
    const placed = (item_id: string, x: number, y: number) => () => {
      server.city.push({ x, y, item_id });
      return { city_id: HOME, x, y, item_id };
    };

    it.each(['connect', 'refresh'] as const)('keeps a building that is still being sent during a %s', async (how) => {
      const sending = hold(mocked.placeItem as never, placed('bakery', 3, 3), 'answered');
      const old = holdState();
      state().placeItem('bakery', 3, 3);
      await ask[how]();
      await old.answer();
      expect(state().city).toEqual([{ itemId: 'bakery', x: 3, y: 3 }]);
      await sending.answer();
      expect(state().city).toEqual([{ itemId: 'bakery', x: 3, y: 3 }]);
    });

    it('keeps a building confirmed after the answer was requested', async () => {
      const old = holdState();
      await ask.refresh();
      state().placeItem('bakery', 3, 3);
      await tick();
      expect(server.city).toHaveLength(1);
      await old.answer();
      expect(state().city).toEqual([{ itemId: 'bakery', x: 3, y: 3 }]);
    });

    it('keeps a building sent from the offline queue after the answer was requested', async () => {
      const old = holdState();
      await ask.refresh();
      useGameStore.setState({ cloud: 'offline' });
      state().placeItem('bakery', 3, 3);
      const newer = holdState();
      await ask.connect();
      expect(state().pendingCity).toEqual([]);
      await old.answer();
      expect(state().city).toEqual([{ itemId: 'bakery', x: 3, y: 3 }]);
      await newer.answer();
      expect(state().city).toEqual([{ itemId: 'bakery', x: 3, y: 3 }]);
    });

    it('lets go of a building once a newer answer has its say', async () => {
      state().placeItem('bakery', 3, 3);
      await tick();
      server.city = []; // put away on another phone
      await ask.refresh();
      expect(state().city).toEqual([]);
    });

    it('does not swap two buildings back when the answer already has the swap', async () => {
      server.city = [
        { x: 1, y: 1, item_id: 'bakery' },
        { x: 5, y: 5, item_id: 'bookshop' },
      ];
      await ask.refresh();
      // The server swapped them, but its confirmation comes after the answer was requested.
      const swapping = hold(mocked.moveItem as never, () => {
        server.city = [
          { x: 5, y: 5, item_id: 'bakery' },
          { x: 1, y: 1, item_id: 'bookshop' },
        ];
        return { swapped: true };
      });
      state().moveItem(1, 1, 5, 5);
      const answer = holdState();
      await ask.refresh();
      await swapping.answer();
      await answer.answer();
      expect(state().city).toEqual(
        expect.arrayContaining([
          { itemId: 'bakery', x: 5, y: 5 },
          { itemId: 'bookshop', x: 1, y: 1 },
        ]),
      );
    });

    it('puts changes back in the order they were made', async () => {
      const sending = hold(mocked.placeItem as never, placed('bakery', 3, 3), 'answered');
      state().placeItem('bakery', 3, 3);
      const old = holdState();
      await ask.connect();
      // Queued: the phone is still connecting. It moves the building that is on its way.
      state().moveItem(3, 3, 7, 7);
      await old.answer();
      expect(state().city).toEqual([{ itemId: 'bakery', x: 7, y: 7 }]);
      await sending.answer();
    });

    it('drops an answer older than the one it already has', async () => {
      const old = holdState();
      await ask.refresh();
      server.city = [{ x: 6, y: 6, item_id: 'lamp-post' }];
      await ask.connect();
      expect(state().city).toHaveLength(1);
      await old.answer();
      expect(state().city).toEqual([{ itemId: 'lamp-post', x: 6, y: 6 }]);
    });
  });

  describe('city changes made while connecting (#365)', () => {
    const refused = (r: string) => new (api.BackendError as unknown as new (r: string) => Error)(r);
    const placed = (item_id: string, x: number, y: number) => () => {
      server.city.push({ x, y, item_id });
      return { city_id: HOME, x, y, item_id };
    };
    const sent = () => mocked.placeItem.mock.calls.map(([, item]) => item);

    /** Connects, and makes the changes while the state is on its way. */
    const whileConnecting = async (change: () => void) => {
      const old = holdState();
      await ask.connect();
      change();
      await old.answer();
    };

    beforeEach(() => {
      useToastStore.setState({ toasts: [] });
      mocked.placeItem.mockClear();
      mocked.moveItem.mockImplementation(async (_city, fx, fy, tx, ty) => {
        server.city = server.city.map((t) => (t.x === fx && t.y === fy ? { ...t, x: tx, y: ty } : t));
        return { swapped: false } as never;
      });
    });

    it('go up once connecting ends', async () => {
      await whileConnecting(() => {
        state().placeItem('bakery', 3, 3);
        expect(mocked.placeItem).not.toHaveBeenCalled();
      });
      expect(server.city).toEqual([{ item_id: 'bakery', x: 3, y: 3 }]);
      expect(state()).toMatchObject({ cloud: 'online', pendingCity: [], city: [{ itemId: 'bakery', x: 3, y: 3 }] });
    });

    it('go up before one made right after connecting, without an offline notice', async () => {
      const placing = hold(mocked.placeItem as never, placed('bakery', 3, 3), 'answered');
      await whileConnecting(() => state().placeItem('bakery', 3, 3));
      state().moveItem(3, 3, 7, 7);
      await tick();
      expect(mocked.moveItem).not.toHaveBeenCalled();
      expect(useToastStore.getState().toasts).toEqual([]);

      await placing.answer();
      expect(server.city).toEqual([{ item_id: 'bakery', x: 7, y: 7 }]);
      expect(state()).toMatchObject({ pendingCity: [], city: [{ itemId: 'bakery', x: 7, y: 7 }] });
    });

    it.each(['answer', 'lose'] as const)('go up after one sent before connecting (%s)', async (how) => {
      const placing = hold(mocked.placeItem as never, placed('bakery', 3, 3), 'answered');
      state().placeItem('bakery', 3, 3);
      await whileConnecting(() => state().moveItem(3, 3, 7, 7));
      expect(mocked.moveItem).not.toHaveBeenCalled();

      await placing[how]();
      if (how === 'lose') {
        expect(state().pendingCity.map((o) => o.op)).toEqual(['place', 'move']);
        await ask.connect();
      }
      expect(server.city).toEqual([{ item_id: 'bakery', x: 7, y: 7 }]);
      expect(state()).toMatchObject({ cloud: 'online', pendingCity: [] });
    });

    it('reload the city when the server refuses one', async () => {
      server.city = [{ item_id: 'bookshop', x: 3, y: 3 }];
      mocked.placeItem.mockRejectedValueOnce(refused('tile_occupied'));
      await whileConnecting(() => state().placeItem('lamp-post', 8, 8));
      expect(state()).toMatchObject({ pendingCity: [], city: [{ itemId: 'bookshop', x: 3, y: 3 }] });
      expect(useToastStore.getState().toasts.map((t) => t.id)).toEqual(['city-rejected']);
    });

    it('stay queued when the connection fails halfway, and none goes up twice', async () => {
      await whileConnecting(() => {
        mocked.placeItem.mockImplementationOnce(async (_city, item, x, y) => placed(item, x, y)());
        mocked.placeItem.mockRejectedValueOnce(offline());
        state().placeItem('bakery', 3, 3);
        state().placeItem('lamp-post', 8, 8);
      });
      expect(state()).toMatchObject({ cloud: 'offline', pendingCity: [{ itemId: 'lamp-post' }] });
      expect(state().city).toHaveLength(2);

      await ask.connect();
      expect(sent()).toEqual(['bakery', 'lamp-post', 'lamp-post']);
      expect(server.city).toHaveLength(2);
      expect(state()).toMatchObject({ cloud: 'online', pendingCity: [] });
    });

    it('go up once when the app connects again meanwhile', async () => {
      const placing = hold(mocked.placeItem as never, placed('bakery', 3, 3), 'answered');
      await whileConnecting(() => {
        state().placeItem('bakery', 3, 3);
        state().placeItem('lamp-post', 8, 8);
      });
      await ask.connect();
      expect(sent()).toEqual(['bakery']);
      await placing.answer();
      expect(sent()).toEqual(['bakery', 'lamp-post']);
      expect(state()).toMatchObject({ cloud: 'online', pendingCity: [] });
      expect(state().city).toHaveLength(2);
    });

    it('are dropped when their city is cleared, and only those', async () => {
      const placing = hold(mocked.placeItem as never, placed('bakery', 3, 3));
      await whileConnecting(() => {
        state().placeItem('bakery', 3, 3);
        const elsewhere = { cityId: SECOND, op: 'place', itemId: 'lamp-post', x: 1, y: 1 } as const;
        useGameStore.setState((s) => ({ pendingCity: [...s.pendingCity, elsewhere] }));
      });
      mocked.clearCity.mockImplementationOnce(async () => {
        server.city = [];
        return undefined as never;
      });
      // The other city's building isn't part of what this server answers for the first one.
      mocked.placeItem.mockResolvedValueOnce({ city_id: SECOND, x: 1, y: 1, item_id: 'lamp-post' });
      const reloaded = holdState();
      const clearing = state().clearCity(HOME);
      await tick();
      // Confirmed only after the clear: it must not come back on top of the reloaded city.
      await placing.answer();
      await reloaded.answer();
      await clearing;
      expect(mocked.placeItem).toHaveBeenLastCalledWith(SECOND, 'lamp-post', 1, 1);
      expect(state()).toMatchObject({ pendingCity: [], city: [] });
    });

    it('give no warning for one whose city was deleted meanwhile', async () => {
      server.cities.push({ id: SECOND, name: null, position: 1, lots: 0, expansions: 0 });
      let refuse = () => {};
      mocked.placeItem.mockImplementationOnce(
        () => new Promise((_, reject) => (refuse = () => reject(refused('city_not_found')))),
      );
      await whileConnecting(() =>
        useGameStore.setState({ pendingCity: [{ cityId: SECOND, op: 'place', itemId: 'lamp-post', x: 1, y: 1 }] }),
      );
      mocked.deleteCity.mockImplementationOnce(async () => {
        server.cities.pop();
        return undefined as never;
      });
      await state().deleteCity(SECOND);
      refuse();
      await tick();
      expect(state()).toMatchObject({ cloud: 'online', pendingCity: [] });
      expect(useToastStore.getState().toasts).toEqual([]);
    });

    it('go up before signing out right after', async () => {
      mocked.getAccountEmail.mockResolvedValue('bry@example.com');
      const placing = hold(mocked.placeItem as never, placed('bakery', 3, 3), 'answered');
      await whileConnecting(() => state().placeItem('bakery', 3, 3));
      const out = state().signOut();
      await tick();
      expect(mocked.signOutDevice).not.toHaveBeenCalled();
      mocked.getAccountEmail.mockResolvedValue(null);
      await placing.answer();
      await expect(out).resolves.toBe('ok');
      expect(server.city).toHaveLength(1);
    });

    it('keep the player signed in when they can’t go up', async () => {
      mocked.getAccountEmail.mockResolvedValue('bry@example.com');
      const placing = hold(mocked.placeItem as never, placed('bakery', 3, 3), 'answered');
      await whileConnecting(() => state().placeItem('bakery', 3, 3));
      const out = state().signOut();
      await tick();
      mocked.getAccountEmail.mockResolvedValue(null);
      await placing.lose();
      await expect(out).resolves.toBe('unsynced');
      expect(mocked.signOutDevice).not.toHaveBeenCalled();
      expect(state().pendingCity).toHaveLength(1);
    });

    it('go up before spare cards are recycled', async () => {
      const placing = hold(mocked.placeItem as never, placed('bakery', 3, 3), 'answered');
      await whileConnecting(() => state().placeItem('bakery', 3, 3));
      mocked.recycleCards.mockResolvedValueOnce({ wood: 5, balance: 3005, inventory: { bakery: 2 } });
      const recycled = state().recycleCards([{ itemId: 'bakery', cards: 1 }]);
      await tick();
      expect(mocked.recycleCards).not.toHaveBeenCalled();
      await placing.answer();
      await expect(recycled).resolves.toEqual({ ok: true });
    });

    it.each(['queued', 'sent directly'])('go up before another account signs in (%s)', async (how) => {
      const placing = hold(mocked.placeItem as never, placed('bakery', 3, 3), 'answered');
      if (how === 'queued') await whileConnecting(() => state().placeItem('bakery', 3, 3));
      else state().placeItem('bakery', 3, 3);
      mocked.verifySignInCode.mockResolvedValueOnce(SIGNED_IN);
      mocked.ensureSession.mockResolvedValue('user-2');
      const signingIn = state().signIn('bry@example.com', '123456');
      await tick();
      expect(mocked.verifySignInCode).not.toHaveBeenCalled();
      await placing.answer();
      await signingIn;
      expect(sent()).toEqual(['bakery']);
    });
  });

  describe('purchases', () => {
    it.each(['connect', 'refresh'] as const)('counts a pack once when a %s brings it in first', async (how) => {
      const buying = hold(mocked.buyPack as never, packBought);
      const early = holdState('answered');
      let bought: ReturnType<typeof buyPack>;
      const buyPack = () => state().buyPack('cozy-downtown');
      if (how === 'connect') {
        bought = buyPack();
        await tick();
        await ask.connect();
      } else {
        await ask.refresh();
        bought = buyPack();
        await tick();
      }
      await early.answer();
      expect(state()).toMatchObject({ cloud: 'online', packsOpened: 2 });
      await buying.answer();

      await expect(bought).resolves.toEqual({ ok: true });
      expect(state()).toMatchObject({ packsOpened: 3, collection: { bakery: { count: 4 } }, balance: 2700 });
    });

    it('knows a pack went through when a connect saw it before its answer was lost', async () => {
      const buying = hold(mocked.buyPack as never, packBought);
      const bought = state().buyPack('cozy-downtown');
      await tick();
      await ask.connect();
      await buying.lose();
      await expect(bought).resolves.toEqual({ ok: false, reason: 'delivered_late' });
      expect(state()).toMatchObject({ packsOpened: 3, collection: { bakery: { count: 4 } }, balance: 2700 });
    });

    it('uses the answer it held back when the server cannot be asked again', async () => {
      const buying = hold(mocked.buyPack as never, packBought);
      const bought = state().buyPack('cozy-downtown');
      await tick();
      await ask.connect();
      mocked.fetchState.mockRejectedValue(offline());
      await buying.lose();
      await expect(bought).resolves.toEqual({ ok: false, reason: 'delivered_late' });
      expect(state()).toMatchObject({ packsOpened: 3, balance: 2700 });
    });

    it('holds a purchase’s own check back too while another purchase is out', async () => {
      const buying = hold(mocked.buyPack as never, packBought);
      const bought = state().buyPack('cozy-downtown');
      await tick();
      mocked.recycleCards.mockRejectedValueOnce(offline());
      const recycled = state().recycleCards([{ itemId: 'bakery', cards: 1 }]);
      await tick();
      await expect(recycled).resolves.toEqual({ ok: false, reason: 'unconfirmed' });
      expect(state().packsOpened).toBe(2);
      await buying.answer();
      await expect(bought).resolves.toEqual({ ok: true });
      expect(state()).toMatchObject({ packsOpened: 3, collection: { bakery: { count: 4 } } });
    });

    const purchases = [
      [
        'pack',
        mocked.buyPack,
        packBought,
        () => state().buyPack('cozy-downtown'),
        () => state().packsOpened,
        [2, 3],
      ],
      [
        'land',
        mocked.expandCity,
        () => {
          server.balance -= 500;
          server.cities[0].expansions = 1;
          return { id: HOME, min_x: 0, min_y: -5, width: 16, height: 21, expansions: 1, price: 500, balance: server.balance };
        },
        () => state().expandCity('north'),
        () => state().cities[0].expansions,
        [0, 1],
      ],
      [
        'city',
        mocked.createCity,
        () => {
          const city = { id: SECOND, name: null, position: 1, lots: 0, expansions: 0 };
          server.balance -= 1000;
          server.cities.push(city);
          return { city, price: 1000, balance: server.balance };
        },
        () => state().createCity(null),
        () => state().cities.length,
        [1, 2],
      ],
      [
        'recycled cards',
        mocked.recycleCards,
        () => {
          server.balance += 5;
          server.bakeries -= 1;
          return { wood: 5, balance: server.balance, inventory: { bakery: server.bakeries } };
        },
        () => state().recycleCards([{ itemId: 'bakery', cards: 1 }]),
        () => state().collection.bakery?.count,
        [3, 2],
      ],
    ] as const;

    describe.each(purchases)('%s', (_name, call, handle, buy, shown, [before, after]) => {
      it('holds answers back until it ends, stays online, then fetches the state', async () => {
        const buying = hold(call as never, handle as () => unknown);
        const bought = buy();
        await tick();
        await ask.connect();
        expect(state().cloud).toBe('online');
        expect(shown()).toBe(before);

        const asked = mocked.fetchState.mock.calls.length;
        await buying.answer();
        await expect(bought).resolves.toEqual({ ok: true });
        expect(shown()).toBe(after);
        await tick(400);
        expect(mocked.fetchState.mock.calls.length).toBeGreaterThan(asked);
        expect(state().balance).toBe(server.balance);
      });

      it('never takes over an answer from before it', async () => {
        const old = holdState();
        await ask.refresh();
        const buying = hold(call as never, handle as () => unknown);
        const bought = buy();
        await tick();
        await buying.answer();
        await expect(bought).resolves.toEqual({ ok: true });
        await old.answer();
        expect(shown()).toBe(after);
        expect(state().balance).toBe(server.balance);
      });
    });

    it('never takes over a connect’s answer from before a pack', async () => {
      const buying = hold(mocked.buyPack as never, packBought, 'answered');
      const old = holdState();
      const bought = state().buyPack('cozy-downtown');
      await tick();
      await ask.connect();
      await buying.answer();
      await bought;
      await old.answer();
      expect(state()).toMatchObject({ cloud: 'online', packsOpened: 3 });
      await tick(400);
      expect(state()).toMatchObject({ packsOpened: 3, balance: 2700 });
    });

    it('fetches again at most twice when purchases keep making the answer out of date', async () => {
      const outdated = async () => {
        const old = snapshot();
        await state().buyPack('cozy-downtown');
        return old;
      };
      mocked.fetchState.mockImplementation(outdated);
      mocked.fetchState.mockClear();
      await ask.refresh();
      await tick(10000);
      expect(mocked.fetchState).toHaveBeenCalledTimes(3);
      expect(state().packsOpened).toBe(5);

      // The next update is taken over as usual.
      mocked.fetchState.mockImplementation(async () => snapshot());
      server.city = [{ x: 6, y: 6, item_id: 'lamp-post' }];
      await ask.refresh();
      expect(state()).toMatchObject({ packsOpened: 5, city: [{ itemId: 'lamp-post', x: 6, y: 6 }] });
    });
  });
});
