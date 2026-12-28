import { adoptStreak, toStreakInfo } from '../logic/streakRewards';
import { BackendError } from './backend';
import * as G from './gameLogic';
import { markRead, mergeServerNotices, type Notice } from './notifications';
import { applyServerState, type ServerState } from './serverState';
import type { CloudStatus } from './useGameStore';

/** How a download ended. `failed`: any other error, such as a gateway's error page. Sending only reports `offline`. */
export type SyncResult = 'online' | 'offline' | 'account_gone' | 'failed';

/** The part of the store that server answers go into. */
export interface SyncState extends G.GameData {
  cloud: CloudStatus;
  haul: G.Haul;
  pendingCity: G.CityOp[];
  profilePending: boolean;
  cityTiles: Record<string, G.Placed[]>;
  notifications: Notice[];
  notificationsReadPending: string[];
}

/** When a change was confirmed (see `clock`); null while the server hasn't. */
type Confirmed = number | null;

/** The profile fields a player can change; the server gets all three at once. */
type ProfileValues = Pick<G.GameData, 'goal' | 'displayName' | 'avatarId'>;

/**
 * Something the player did that the server doesn't have yet. Steps and buildings are in the
 * store already; profile values and read notifications are put there with the change.
 */
export type Change =
  | { kind: 'steps'; days: readonly string[] }
  | { kind: 'city'; op: G.CityOp }
  | { kind: 'profile'; values: Partial<ProfileValues> }
  | { kind: 'read'; id: string };

/**
 * What the player should hear about their city changes. `saved_on_phone`: offline, so they are
 * sent later (once per offline stretch). `refused`: the server's city counts instead.
 */
export type CityNews = 'saved_on_phone' | 'refused';

/** What the server says about one day's steps. */
export interface StepAnswer {
  credited: number;
  wood: number;
  balance: number;
  streak?: unknown;
}

interface Deps {
  store: {
    get: () => SyncState;
    set: (update: (cur: SyncState) => Partial<SyncState>) => void;
  };
  server: {
    fetchState: (cityId: string | null) => Promise<ServerState>;
    syncSteps: (day: string, steps: number) => Promise<StepAnswer>;
    placeItem: (cityId: string | null, itemId: string, x: number, y: number) => Promise<unknown>;
    removeItem: (cityId: string | null, x: number, y: number) => Promise<unknown>;
    moveItem: (cityId: string | null, fx: number, fy: number, tx: number, ty: number) => Promise<unknown>;
    updateProfile: (profile: ProfileValues & { day: string }) => Promise<unknown>;
    markNotificationsRead: (ids: string[]) => Promise<unknown>;
  };
  /**
   * Hears how the downloads ended that nobody waits for (live updates, a purchase's own check),
   * and when something couldn't be sent because the phone is offline.
   */
  onResult: (result: SyncResult) => void;
  onCityNews: (news: CityNews) => void;
}

/** The server's whole state, with when it was asked for and the `localGen` of that moment. */
interface Answer {
  server: ServerState;
  asked: number;
  gen: number;
}

const REFRESH_DELAY = 400;
const STEP_SEND_DELAY = 1200;
/** Today and the week before it: the server takes no older ones. */
const RECENT_DAYS = 8;
const MAX_REFETCHES = 2;

const isOffline = (e: unknown) => e instanceof BackendError && e.reason === 'offline';

/** Is a change missing from (or not surely in) the answer to a request made at `asked`? */
const maybeMissing = (confirmed: Confirmed, asked: number) => confirmed === null || confirmed > asked;

/** The server's profile is truth, except while a local change is still waiting to be sent. */
const keepLocalProfile = (cur: SyncState, next: SyncState): SyncState =>
  cur.profilePending ? { ...next, goal: cur.goal, displayName: cur.displayName, avatarId: cur.avatarId } : next;

/**
 * Decides when an answer with the server's state is taken over (#360): the only way one
 * gets into the store. Also keeps track of everything the server doesn't have yet, and
 * sends it (#361): steps, city changes, the profile and read notifications. It reports how
 * that went; what the player sees of it is up to the store.
 *
 * `pendingCity`, `profilePending` and `notificationsReadPending` are saved with the store,
 * so they survive closing the app. Only this module changes them.
 */
export function createSync({ store, server, onResult, onCityNews }: Deps) {
  /**
   * Counts up with every state request, every change the server confirms, every purchase that
   * ends and every step sync that is sent or answered, so they can be put in order: what came
   * after the request may be missing from its answer (#359).
   */
  let clock = 0;
  /** `asked` of the answer in the store: an older one that comes in later is dropped. */
  let takenAt = 0;
  /** The newest answer that came in during a purchase. */
  let held: Answer | null = null;
  /** How often the state was fetched again in a row because a local change made the answer out of date. */
  let refetches = 0;
  /** When a step sync last brought the balance. */
  let balanceAt = 0;
  /** When one last brought the streak: an older server sends none. */
  let streakAt = 0;
  /** Purchases in progress: an answer taken over then could count what they bought twice. */
  let buying = 0;
  /** When a purchase last ended. */
  let boughtAt = 0;
  /** Bumped by every local change a request made earlier wouldn't include. */
  let localGen = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** Days whose steps were raised on this phone, until an answer surely includes them. */
  let stepDays = new Map<string, Confirmed>();
  let stepTimer: ReturnType<typeof setTimeout> | null = null;
  /** The step sync on its way (one at a time, see sendDay); it never fails. */
  let sendingDay: Promise<void> | null = null;
  /** City changes sent to the server, until an answer surely includes them. */
  let sentCity: { op: G.CityOp; confirmed: Confirmed }[] = [];
  /** The order city changes were made in; ones queued before this start aren't in it (they're the oldest). */
  let cityOrder = new WeakMap<G.CityOp, number>();
  /** City changes on their way that didn't have to queue. */
  const cityCalls = new Set<Promise<void>>();
  /** The queue on its way while online (one sender at a time, see sendCityQueue). */
  let sendingCity: Promise<void> | null = null;
  /** The player was told that city changes are saved on the phone: once per offline stretch. */
  let toldSaved = false;
  /** The profile save on its way (one at a time, see sendProfile). */
  let savingProfile: Promise<void> | null = null;
  /** Bumped when the phone's account changes, so a late answer for the old one can't reach the new one. */
  let account = 0;

  /**
   * False when the answer didn't get into the store: it's out of date (fetched again), or a
   * purchase is out (held back until that ends). `ownCheck`: that purchase itself asks
   * whether it went through, so only another one holds it back.
   */
  const takeOver = (answer: Answer, ownCheck = false): boolean => {
    const { asked, gen } = answer;
    if (gen !== localGen) {
      fetchAgain();
      return false;
    }
    if (buying > (ownCheck ? 1 : 0)) {
      held = answer;
      return false;
    }
    refetches = 0;
    if (asked < takenAt) return true;
    takenAt = asked;
    held = null;
    // Every later answer has these. The rest stays on top of this one.
    sentCity = sentCity.filter((c) => maybeMissing(c.confirmed, asked));
    stepDays = new Map([...stepDays].filter(([, confirmed]) => maybeMissing(confirmed, asked)));
    store.set((cur) => adopt(cur, answer));
    return true;
  };

  /** Limited, so purchases in a row can't keep it going: after that the next update brings the state. */
  const fetchAgain = () => {
    if (refetches >= MAX_REFETCHES) {
      refetches = 0;
      return;
    }
    refetches++;
    getLatestSoon();
  };

  /** The server's state with this phone's own steps and city changes that it may not have yet on top. */
  const adopt = (cur: SyncState, { server, asked }: Answer): Partial<SyncState> => {
    const today = G.dayKey();
    const local = G.rollDay(cur, today);
    let next = keepLocalProfile(cur, applyServerState(local, server, today, stepDays.has(today)));
    const pastDays = [...stepDays.keys()].map((key) => ({ key, steps: local.history[key] ?? 0 }));
    next = G.raisePastDays(next, pastDays).next;
    if (balanceAt > asked) next = { ...next, balance: cur.balance };
    // Together: an older streak lacks the new reward, which would then count as not shown (#391).
    if (streakAt > asked) next = { ...next, streakInfo: cur.streakInfo, streakSeen: cur.streakSeen };
    // An answer about another city than the one on screen, which still exists: the server answers
    // with the first city when the one asked for is gone, and two answers can overtake each other
    // there. Take everything but the city, and fetch that one again.
    const otherCity =
      !!server.city_id &&
      !!cur.activeCityId &&
      server.city_id !== cur.activeCityId &&
      (server.cities ?? []).some((c) => c.id === cur.activeCityId);
    if (otherCity) {
      next = { ...next, city: cur.city, activeCityId: cur.activeCityId, placedElsewhere: cur.placedElsewhere };
      getLatestSoon();
    }
    const active = G.activeCityOf(next);
    // Cached tiles only for cities that still exist and aren't the one on screen.
    const cityTiles =
      next.cities.length === 0
        ? cur.cityTiles
        : Object.fromEntries(
            Object.entries(cur.cityTiles).filter(([id]) => id !== active && next.cities.some((c) => c.id === id)),
          );
    // Older servers don't send notifications: keep the cached ones.
    const notifications = server.notifications
      ? mergeServerNotices(server.notifications, cur.notificationsReadPending, new Date().toISOString())
      : cur.notifications;
    const ops = inOrder([...cur.pendingCity, ...sentCity.map((c) => c.op)]);
    return { ...G.reapplyCityOps(next, ops, cur.city), cityTiles, notifications };
  };

  /** `taken`: the answer is in the store, not held back or out of date. */
  const load = async (ownCheck = false): Promise<{ result: SyncResult; taken: boolean }> => {
    const asked = ++clock;
    const gen = localGen;
    try {
      const state = await server.fetchState(G.activeCityOf(store.get()));
      return { result: 'online', taken: takeOver({ server: state, asked, gen }, ownCheck) };
    } catch (e) {
      const reason = e instanceof BackendError ? e.reason : 'unknown';
      const result = reason === 'offline' ? 'offline' : reason === 'profile_missing' ? 'account_gone' : 'failed';
      return { result, taken: false };
    }
  };

  /**
   * Downloads the server's state and takes it over, now or once the purchase that is out
   * has ended. `online`: the server answered, also when its answer has to wait.
   */
  const getLatest = async (): Promise<SyncResult> => (await load()).result;

  /**
   * For live updates: one action on another device sends several (profile + tiles), and our
   * own changes echo back too, so this waits a moment and downloads once.
   */
  const getLatestSoon = () => {
    pause();
    timer = setTimeout(() => {
      timer = null;
      if (store.get().cloud !== 'online') return;
      if (buying > 0) getLatestSoon();
      else void getLatest().then(onResult);
    }, REFRESH_DELAY);
  };

  /** Cancels a download that `getLatestSoon` planned. */
  const pause = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  /**
   * Runs a purchase: a server answer that comes in before it ends may or may not have
   * what it bought, so it's held back and the state is fetched afterwards.
   *
   * `run` gets `check`, for a purchase that failed without a clear refusal: it takes over
   * what the server says now, or else what it said during the purchase. True when the
   * server could be asked now.
   *
   * When the account changes meanwhile, the purchase no longer counts here (#387): it holds
   * nothing back for the new account, and its end and its check do nothing.
   */
  const purchase = async <T>(run: (check: () => Promise<boolean>) => Promise<T>): Promise<T> => {
    const buyer = account;
    buying++;
    try {
      return await run(async () => {
        const { result, taken } = await load(true);
        if (buyer !== account) return false;
        onResult(result);
        if (!taken && held) takeOver(held, true);
        return taken;
      });
    } finally {
      if (buyer === account) purchaseEnded();
    }
  };

  const purchaseEnded = () => {
    buying--;
    boughtAt = ++clock;
    const answer = held;
    if (buying > 0 || !answer) return;
    held = null;
    // Bought: out of date, so it's fetched again. Not bought: it will do until the next one.
    if (takeOver(answer)) getLatestSoon();
  };

  /** Something changed that an answer asked for earlier can't include: such an answer is fetched again. */
  const ignoreEarlier = () => {
    localGen++;
  };

  /** Days with steps the server hasn't confirmed, oldest first. */
  const unsentDays = () => [...stepDays].filter(([, confirmed]) => confirmed === null).map(([day]) => day).sort();

  const stepsOn = (day: string) => {
    const s = store.get();
    return day === s.dateKey ? s.stepsToday : (s.history[day] ?? 0);
  };

  /**
   * One day's newest total to the server. One request at a time: with two on their way, the
   * older answer could come last and put its Wood back (#390).
   */
  const sendDay = async (day: string) => {
    const sentBy = account;
    while (sendingDay) await sendingDay;
    if (sentBy !== account) return;
    const sent = postDay(day, stepsOn(day));
    const ended = sent.catch(() => {});
    sendingDay = ended;
    try {
      await sent;
    } finally {
      // Another account doesn't wait for this one, and may have its own on the way.
      if (sendingDay === ended) sendingDay = null;
    }
  };

  /**
   * Whatever the server credits joins the haul. A day it refuses is skipped, not a failure:
   * behind UTC, the oldest one is too old for it every evening (#364).
   */
  const postDay = async (day: string, steps: number) => {
    const sentBy = account;
    const sentAt = ++clock;
    // The server has this number now, or never will. From here on its own counts, also when it's
    // lower (its daily limit). More steps counted meanwhile keep the day unsent.
    const settle = () => {
      if (sentBy === account && stepsOn(day) <= steps) stepDays.set(day, ++clock);
    };
    let res: StepAnswer;
    try {
      res = await server.syncSteps(day, steps);
    } catch (e) {
      if (!(e instanceof BackendError && e.reason === 'day_out_of_range')) throw e;
      // Today is only refused while the phone's date is wrong: its steps stay, unsent.
      if (day < store.get().dateKey) settle();
      else if (sentBy === account) stepDays.set(day, null);
      return;
    }
    // Signed in or out meanwhile: this is the old account's Wood.
    if (sentBy !== account) return;
    settle();
    const haul = (cur: SyncState) => G.addToHaul(cur.haul, res.credited, res.wood);
    // The server may have handled a purchase before or after this: only a new answer says how
    // much Wood there is now (#390). The streak waits for it too, so a reward comes with its Wood.
    if (buying > 0 || boughtAt > sentAt) {
      store.set((cur) => ({ haul: haul(cur) }));
      getLatestSoon();
      return;
    }
    const streak = toStreakInfo(res.streak);
    // An answer with the state that was asked for earlier can't replace this balance and streak,
    // also when the day stays unsent (#386, #391).
    balanceAt = ++clock;
    if (streak) streakAt = clock;
    store.set((cur) => ({
      balance: res.balance,
      haul: haul(cur),
      ...adoptStreak(cur, streak),
    }));
  };

  /** Sends these days, oldest first; what fails stays unsent. */
  const sendDays = async (days: readonly string[]) => {
    for (const day of days) {
      try {
        await sendDay(day);
      } catch (e) {
        if (!isOffline(e)) continue;
        onResult('offline');
        return;
      }
    }
  };

  const cancelStepTimer = () => {
    if (stepTimer) clearTimeout(stepTimer);
    stepTimer = null;
  };

  /** Today always goes along: a lowered goal can complete a streak without a new step. */
  const sendStepsNow = async () => {
    const { cloud, dateKey } = store.get();
    if (cloud === 'online') await sendDays([...unsentDays().filter((day) => day !== dateKey), dateKey]);
  };

  /** Batches steps that come in quickly into one server call, after the one on its way. */
  const sendStepsSoon = () => {
    cancelStepTimer();
    stepTimer = setTimeout(() => {
      stepTimer = null;
      if (sendingDay) sendStepsSoon();
      else void sendStepsNow();
    }, STEP_SEND_DELAY);
  };

  /**
   * Waits for the step sync on its way, then sends what is still unsent without waiting for the
   * timer: a purchase may need the Wood of the latest steps.
   */
  const sendSteps = async () => {
    while (sendingDay) await sendingDay;
    if (!stepTimer && unsentDays().length === 0) return;
    cancelStepTimer();
    await sendStepsNow();
  };

  /**
   * While connecting: every recent day with steps, also those from before this start. The server
   * keeps the highest total of a day, so sending one again is harmless. Throws when one fails.
   */
  const sendRecentSteps = async () => {
    const days = G.recentDays(store.get(), new Date(), RECENT_DAYS).filter((d) => d.steps > 0);
    for (const d of days) await sendDay(d.key);
  };

  /** City changes in the order they were made. */
  const inOrder = (ops: readonly G.CityOp[]): G.CityOp[] => {
    const madeAt = (op: G.CityOp) => cityOrder.get(op) ?? 0;
    return [...ops].sort((a, b) => madeAt(a) - madeAt(b));
  };

  const tellSaved = () => {
    const { cloud } = store.get();
    // Online or still connecting, the queue goes up in a moment: nothing to tell.
    if (toldSaved || cloud === 'connecting' || cloud === 'online') return;
    toldSaved = true;
    onCityNews('saved_on_phone');
  };

  const queueCityOp = (op: G.CityOp) => {
    store.set((cur) => ({ pendingCity: inOrder([...cur.pendingCity, op]) }));
    tellSaved();
  };

  /** The server call for one city change. */
  const callCityOp = (op: G.CityOp): Promise<unknown> =>
    op.op === 'place'
      ? server.placeItem(op.cityId, op.itemId, op.x, op.y)
      : op.op === 'remove'
        ? server.removeItem(op.cityId, op.x, op.y)
        : server.moveItem(op.cityId, op.fx, op.fy, op.tx, op.ty);

  /** The server refused a city change: its city counts. */
  const cityRefused = () => {
    onCityNews('refused');
    void getLatest().then(onResult);
  };

  /** Sends one city change; queues it if the connection fails, reloads the city if it's refused. */
  const sendCityOp = (op: G.CityOp) => {
    cityOrder.set(op, ++clock);
    // Behind older changes it waits its turn: it may move a building the server doesn't have yet.
    if (store.get().cloud !== 'online' || store.get().pendingCity.length > 0) {
      queueCityOp(op);
      if (store.get().cloud === 'online') void sendCityQueue();
      return;
    }
    const call = callCityOp(op);
    // Until an answer surely has it, answers get it on top so it doesn't flicker away.
    sentCity = [...sentCity, { op, confirmed: null }];
    const confirm = () => {
      const confirmed = ++clock;
      sentCity = sentCity.map((c) => (c.op === op ? { op, confirmed } : c));
    };
    const done = call.then(confirm, (e) => {
      sentCity = sentCity.filter((c) => c.op !== op);
      if (isOffline(e)) {
        onResult('offline');
        queueCityOp(op);
      } else {
        cityRefused();
      }
    });
    cityCalls.add(done);
    void done.finally(() => cityCalls.delete(done));
  };

  /**
   * Sends queued city changes in order, as long as `goOn`. A change the server refuses
   * (tile taken, item no longer owned) is dropped: the server's city counts. Stops at the
   * first network failure and keeps the rest queued. True when one was refused.
   */
  const replayCityQueue = async (goOn = () => true): Promise<boolean> => {
    // Made before these, and still on their way.
    if (store.get().pendingCity.length > 0) await Promise.all(cityCalls);
    let refused = false;
    while (store.get().pendingCity.length > 0 && goOn()) {
      const op = store.get().pendingCity[0];
      let saved = true;
      try {
        await callCityOp(op);
      } catch (e) {
        if (isOffline(e)) throw e;
        saved = false;
      }
      // Its city was cleared or deleted meanwhile, or the account changed.
      if (!store.get().pendingCity.includes(op)) continue;
      if (saved) sentCity = [...sentCity, { op, confirmed: ++clock }];
      else refused = true;
      store.set((cur) => ({ pendingCity: cur.pendingCity.filter((o) => o !== op) }));
    }
    return refused;
  };

  /**
   * Sends the queue while online: changes made while connecting, and those that joined
   * behind them (#365). Stops when the app isn't online any more: the next connect sends the rest.
   */
  const sendCityQueue = (): Promise<void> => {
    sendingCity ??= (async () => {
      try {
        // Unlike while connecting, no download follows that would put the city right.
        if (await replayCityQueue(() => store.get().cloud === 'online')) cityRefused();
      } catch {
        // Connecting again already: that finds out by itself.
        if (store.get().cloud !== 'online') return;
        onResult('offline');
        tellSaved();
      } finally {
        sendingCity = null;
      }
    })();
    return sendingCity;
  };

  /** Waits until no city change is on its way: each is saved, refused, or queued while offline. */
  const settled = async () => {
    await Promise.all(cityCalls);
    await sendingCity;
  };

  /**
   * Sends a changed name, goal or avatar; pending until the server has those exact values.
   * One request at a time: the server keeps whichever arrives last, so with two on their way
   * an older goal could win (#333). A change made meanwhile goes out once the answer is in.
   */
  const sendProfile = (): Promise<void> => {
    savingProfile ??= (async () => {
      try {
        do {
          await saveProfile();
          // Not online any more: the next connect sends what's left.
        } while (store.get().profilePending && store.get().cloud === 'online');
      } finally {
        savingProfile = null;
      }
    })();
    return savingProfile;
  };

  const saveProfile = async () => {
    const sentBy = account;
    const { goal, displayName, avatarId } = store.get();
    // Changed again while the request was out: the newer values are still pending.
    const settle = () => {
      const now = store.get();
      if (now.goal === goal && now.displayName === displayName && now.avatarId === avatarId) {
        store.set(() => ({ profilePending: false }));
      }
    };
    try {
      // Today's local day, taken when it goes out: a goal changed offline yesterday applies from today.
      await server.updateProfile({ displayName, goal, avatarId, day: G.dayKey() });
      if (sentBy !== account) return;
      // A download that began before this may still hold the old values.
      ignoreEarlier();
      settle();
      // A lowered goal can complete a streak, and the server only pays on a step sync.
      if (store.get().stepsToday >= goal) sendStepsSoon();
    } catch (e) {
      if (isOffline(e)) onResult('offline');
      // Refused for another reason: stop retrying, the server's profile wins.
      else if (sentBy === account) settle();
    }
  };

  /**
   * Sends the notifications read on this phone. Confirmed ids leave the queue (reads made
   * meanwhile stay); offline keeps them for the next connect; any other refusal drops them
   * (the server's read state wins).
   */
  const sendReads = async () => {
    const ids = store.get().notificationsReadPending;
    if (ids.length === 0) return;
    const drop = () =>
      store.set((cur) => ({ notificationsReadPending: cur.notificationsReadPending.filter((i) => !ids.includes(i)) }));
    try {
      await server.markNotificationsRead(ids);
      drop();
    } catch (e) {
      if (isOffline(e)) onResult('offline');
      else drop();
    }
  };

  /** Keeps a change until the server has it, and sends it. Offline, the next connect does. */
  const changed = (change: Change) => {
    const { cloud, dateKey } = store.get();
    switch (change.kind) {
      case 'steps':
        for (const day of change.days) stepDays.set(day, null);
        if (change.days.includes(dateKey)) sendStepsSoon();
        else if (cloud === 'online') void sendDays(change.days);
        return;
      case 'city':
        sendCityOp(change.op);
        return;
      case 'profile':
        // In one update, so an answer can't put the old values back.
        store.set(() => ({ ...change.values, profilePending: true }));
        if (cloud === 'online') void sendProfile();
        return;
      case 'read':
        store.set((cur) => ({
          notifications: markRead(cur.notifications, [change.id], new Date().toISOString()),
          notificationsReadPending: [...cur.notificationsReadPending, change.id],
        }));
        if (cloud === 'online') void sendReads();
    }
  };

  /** Is there anything the server doesn't have yet? */
  const hasUnsent = () => {
    const { pendingCity, profilePending, notificationsReadPending } = store.get();
    return (
      pendingCity.length > 0 ||
      sentCity.some((c) => c.confirmed === null) ||
      profilePending ||
      notificationsReadPending.length > 0 ||
      stepTimer !== null ||
      unsentDays().length > 0
    );
  };

  /**
   * While connecting, before the download, so the answer includes it: steps and city changes.
   * Throws when the server can't be reached. Returns how many city changes went up that the
   * player was told were saved on the phone.
   */
  const sendBeforeDownload = async (): Promise<number> => {
    await sendRecentSteps();
    // One still on its way from before this connect: never sent twice.
    await sendingCity;
    const waiting = toldSaved ? store.get().pendingCity.length : 0;
    await replayCityQueue();
    // Same for a profile save still on its way.
    await savingProfile;
    return waiting;
  };

  /** Once online: what changed while connecting, and what can wait until then (profile, reads). */
  const sendAfterDownload = () => {
    void sendSteps();
    void sendCityQueue();
    if (store.get().profilePending) void sendProfile();
    void sendReads();
    toldSaved = false;
  };

  /** Sends everything now and waits for it. What couldn't go is still unsent (`hasUnsent`). */
  const sendAll = async () => {
    if (store.get().profilePending) await sendProfile();
    await sendSteps();
    await sendReads();
    await settled();
  };

  /** This city was emptied: no change made for it before counts any more, sent or queued. */
  const cityCleared = (id: string) => {
    ignoreEarlier();
    // A null cityId is the first city, as in applyCityOps.
    const elsewhere = (o: G.CityOp) => (o.cityId ?? store.get().cities[0]?.id ?? null) !== id;
    sentCity = sentCity.filter((c) => elsewhere(c.op));
    store.set((cur) => ({ pendingCity: cur.pendingCity.filter(elsewhere) }));
  };

  /** This city is gone: its queued changes have nowhere to go. */
  const cityDeleted = (id: string) => {
    ignoreEarlier();
    store.set((cur) => ({ pendingCity: cur.pendingCity.filter((o) => o.cityId !== id) }));
  };

  /** The account's progress was reset: no earlier answer and nothing unsent counts any more. */
  const forgetProgress = () => {
    ignoreEarlier();
    stepDays = new Map();
    // The reads too: a reset makes the welcome unread again, and an old read must not undo that.
    store.set(() => ({ pendingCity: [], profilePending: false, notificationsReadPending: [] }));
  };

  /** The phone's account changed: nothing of the old one gets in or out any more. */
  const forget = () => {
    forgetProgress();
    account++;
    buying = 0;
    sendingDay = null;
    held = null;
    refetches = 0;
    sentCity = [];
    cityOrder = new WeakMap();
    cityCalls.clear();
    toldSaved = false;
  };

  /**
   * Before the account changes: waits for what is on its way and cancels what is planned, a
   * download or sending steps.
   */
  const quiet = async () => {
    await savingProfile;
    await settled();
    pause();
    cancelStepTimer();
  };

  return {
    getLatest,
    getLatestSoon,
    pause,
    purchase,
    ignoreEarlier,
    changed,
    hasUnsent,
    settled,
    sendSteps,
    sendBeforeDownload,
    sendAfterDownload,
    sendAll,
    cityCleared,
    cityDeleted,
    forgetProgress,
    forget,
    quiet,
  };
}
