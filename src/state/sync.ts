import { BackendError } from './backend';
import * as G from './gameLogic';
import { mergeServerNotices, type Notice } from './notifications';
import { applyServerState, type ServerState } from './serverState';
import type { CloudStatus } from './useGameStore';

/** How a download ended. `failed`: any other error, such as a gateway's error page. */
export type SyncResult = 'online' | 'offline' | 'account_gone' | 'failed';

/** The part of the store that server answers go into. */
export interface SyncState extends G.GameData {
  cloud: CloudStatus;
  pendingCity: G.CityOp[];
  profilePending: boolean;
  cityTiles: Record<string, G.Placed[]>;
  notifications: Notice[];
  notificationsReadPending: string[];
}

/** When a change was confirmed (see `clock`); null while the server hasn't. */
type Confirmed = number | null;

/**
 * Changes an answer may not have yet. The store fills it, and answers taken over empty it.
 * #361 moves it into this module.
 */
export interface Unsent {
  /** Days whose steps were raised on this phone, until an answer surely includes them. */
  stepDays: Map<string, Confirmed>;
  /** City changes sent to the server, until an answer surely includes them. */
  sentCity: { op: G.CityOp; confirmed: Confirmed }[];
  /** The order city changes were made in; ones queued before this start aren't in it (they're the oldest). */
  cityOrder: WeakMap<G.CityOp, number>;
}

export const nothingUnsent = (): Unsent => ({ stepDays: new Map(), sentCity: [], cityOrder: new WeakMap() });

/** City changes in the order they were made. */
export const inOrder = (ops: readonly G.CityOp[], { cityOrder }: Unsent): G.CityOp[] => {
  const madeAt = (op: G.CityOp) => cityOrder.get(op) ?? 0;
  return [...ops].sort((a, b) => madeAt(a) - madeAt(b));
};

interface Deps {
  store: {
    get: () => SyncState;
    set: (update: (cur: SyncState) => Partial<SyncState>) => void;
  };
  server: { fetchState: (cityId: string | null) => Promise<ServerState> };
  unsent: Unsent;
  /** Hears how the downloads ended that nobody waits for: live updates and a purchase's own check. */
  onResult: (result: SyncResult) => void;
}

/** The server's whole state, with when it was asked for and the `localGen` of that moment. */
interface Answer {
  server: ServerState;
  asked: number;
  gen: number;
}

const REFRESH_DELAY = 400;
const MAX_REFETCHES = 2;

/** Is a change missing from (or not surely in) the answer to a request made at `asked`? */
const maybeMissing = (confirmed: Confirmed, asked: number) => confirmed === null || confirmed > asked;

/** The server's profile is truth, except while a local change is still waiting to be sent. */
const keepLocalProfile = (cur: SyncState, next: SyncState): SyncState =>
  cur.profilePending ? { ...next, goal: cur.goal, displayName: cur.displayName, avatarId: cur.avatarId } : next;

/**
 * Decides when an answer with the server's state is taken over (#360): the only way one
 * gets into the store. It reports how a download ended; what the player sees of that is
 * up to the store.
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
    unsent.stepDays = new Map([...unsent.stepDays].filter(([, confirmed]) => maybeMissing(confirmed, asked)));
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
    const { stepDays, sentCity } = unsent;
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
    const ops = inOrder([...cur.pendingCity, ...sentCity.map((c) => c.op)], unsent);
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

  /** The phone's account changed: no answer for the old one gets in any more. */
  const forget = () => {
    ignoreEarlier();
    held = null;
    refetches = 0;
  };

  return {
    getLatest,
    getLatestSoon,
    pause,
    purchase,
    ignoreEarlier,
    forget,
    /** A number for a change made or confirmed now, in order with the answers (see `clock`). */
    now: () => ++clock,
    /** A step sync just brought the balance: an answer asked for earlier can't replace it. */
    balanceConfirmed: () => {
      balanceAt = clock;
    },
  };
}
