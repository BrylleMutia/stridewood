import { adoptStreak, toStreakInfo } from '../logic/streakRewards';
import { BackendError } from './backend';
import * as G from './gameLogic';
import { mergeServerNotices, type Notice } from './notifications';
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

/** Something the player did that the server doesn't have yet; it's in the store already. */
export type Change = { kind: 'steps'; days: readonly string[] };

/**
 * City changes an answer may not have yet. The store fills it, and answers taken over empty it.
 * #361 moves it into this module.
 */
export interface Unsent {
  /** City changes sent to the server, until an answer surely includes them. */
  sentCity: { op: G.CityOp; confirmed: Confirmed }[];
  /** The order city changes were made in; ones queued before this start aren't in it (they're the oldest). */
  cityOrder: WeakMap<G.CityOp, number>;
}

export const nothingUnsent = (): Unsent => ({ sentCity: [], cityOrder: new WeakMap() });

/** City changes in the order they were made. */
export const inOrder = (ops: readonly G.CityOp[], { cityOrder }: Unsent): G.CityOp[] => {
  const madeAt = (op: G.CityOp) => cityOrder.get(op) ?? 0;
  return [...ops].sort((a, b) => madeAt(a) - madeAt(b));
};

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
  };
  unsent: Unsent;
  /**
   * Hears how the downloads ended that nobody waits for (live updates, a purchase's own check),
   * and when steps couldn't be sent because the phone is offline.
   */
  onResult: (result: SyncResult) => void;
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

/** Is a change missing from (or not surely in) the answer to a request made at `asked`? */
const maybeMissing = (confirmed: Confirmed, asked: number) => confirmed === null || confirmed > asked;

/** The server's profile is truth, except while a local change is still waiting to be sent. */
const keepLocalProfile = (cur: SyncState, next: SyncState): SyncState =>
  cur.profilePending ? { ...next, goal: cur.goal, displayName: cur.displayName, avatarId: cur.avatarId } : next;

/**
 * Decides when an answer with the server's state is taken over (#360): the only way one
 * gets into the store. Also keeps track of the steps the server doesn't have yet, and
 * sends them (#381). It reports how that went; what the player sees of it is up to the
 * store.
 */
export function createSync({ store, server, unsent, onResult }: Deps) {
  /**
   * Counts up with every state request and every change the server confirms, so an answer
   * and a change can be put in order: a change confirmed after the request may be missing
   * from its answer (#359).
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
  /** Purchases in progress: an answer taken over then could count what they bought twice. */
  let buying = 0;
  /** Bumped by every local change a request made earlier wouldn't include. */
  let localGen = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** Days whose steps were raised on this phone, until an answer surely includes them. */
  let stepDays = new Map<string, Confirmed>();
  let stepTimer: ReturnType<typeof setTimeout> | null = null;
  /** Bumped when the phone's account changes, so a late answer about steps can't reach the new one. */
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
    unsent.sentCity = unsent.sentCity.filter((c) => maybeMissing(c.confirmed, asked));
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
    const ops = inOrder([...cur.pendingCity, ...unsent.sentCity.map((c) => c.op)], unsent);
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
   */
  const purchase = async <T>(run: (check: () => Promise<boolean>) => Promise<T>): Promise<T> => {
    buying++;
    try {
      return await run(async () => {
        const { result, taken } = await load(true);
        onResult(result);
        if (!taken && held) takeOver(held, true);
        return taken;
      });
    } finally {
      buying--;
      const answer = held;
      if (buying === 0 && answer) {
        held = null;
        // Bought: out of date, so it's fetched again. Not bought: it will do until the next one.
        if (takeOver(answer)) getLatestSoon();
      }
    }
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
   * One day's total to the server; whatever it credits joins the haul. A day the server
   * refuses is skipped, not a failure: behind UTC, the oldest one is too old for it every
   * evening (#364).
   */
  const sendDay = async (day: string, steps: number) => {
    const sentBy = account;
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
    // An answer with the state that was asked for earlier can't replace this balance.
    balanceAt = clock;
    store.set((cur) => ({
      balance: res.balance,
      haul: G.addToHaul(cur.haul, res.credited, res.wood),
      ...adoptStreak(cur, toStreakInfo(res.streak)),
    }));
  };

  /** Sends these days, oldest first; what fails stays unsent. */
  const sendDays = async (days: readonly string[]) => {
    for (const day of days) {
      try {
        await sendDay(day, stepsOn(day));
      } catch (e) {
        if (!(e instanceof BackendError && e.reason === 'offline')) continue;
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

  /** Batches steps that come in quickly into one server call. */
  const sendStepsSoon = () => {
    cancelStepTimer();
    stepTimer = setTimeout(() => {
      stepTimer = null;
      void sendStepsNow();
    }, STEP_SEND_DELAY);
  };

  /** Sends what is unsent without waiting for the timer: a purchase may need the Wood of the latest steps. */
  const sendSteps = async () => {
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
    for (const d of days) await sendDay(d.key, d.steps);
  };

  /** Keeps a change until the server has it, and sends it. Offline, the next connect does. */
  const changed = ({ days }: Change) => {
    for (const day of days) stepDays.set(day, null);
    const { cloud, dateKey } = store.get();
    if (days.includes(dateKey)) sendStepsSoon();
    else if (cloud === 'online') void sendDays(days);
  };

  /** Is there anything the server doesn't have yet? City changes and the profile: see the store (#361). */
  const hasUnsent = () => stepTimer !== null || unsentDays().length > 0;

  /** The account's progress was reset: no earlier answer and no earlier steps count any more. */
  const forgetProgress = () => {
    ignoreEarlier();
    stepDays = new Map();
  };

  /** The phone's account changed: nothing of the old one gets in or out any more. */
  const forget = () => {
    forgetProgress();
    account++;
    held = null;
    refetches = 0;
  };

  /** Before the account changes: cancels what is planned, a download or sending steps. */
  const quiet = () => {
    pause();
    cancelStepTimer();
  };

  return {
    getLatest,
    getLatestSoon,
    pause,
    purchase,
    ignoreEarlier,
    forget,
    forgetProgress,
    quiet,
    changed,
    hasUnsent,
    sendSteps,
    sendStepsSoon,
    sendRecentSteps,
    /** A number for a change made or confirmed now, in order with the answers (see `clock`). */
    now: () => ++clock,
  };
}
