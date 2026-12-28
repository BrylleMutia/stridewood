import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { Platform } from 'react-native';
import { createJSONStorage, persist } from 'zustand/middleware';

import { tilesPerCard } from '../data/items';
import { toast } from '../components/ui/toast';
import { isAvatarId, type AvatarId } from '../data/avatars';
import { getListing } from '../data/sets';
import type { ItemId } from '../data/sets/types';
import { setHapticsEnabled } from '../lib/haptics';
import { askPermission, permissionStatus, pushSupported, pushToken, stopTokenUpdates } from '../lib/notify';
import { setSoundEnabled } from '../lib/sound';
import type { PackCard } from '../logic/openPack';
import { packPity, pityOf } from '../logic/pity';
import { pushPending, pushStep, type PushSent } from '../logic/push';
import { DEFAULT_NOTIFY, type NotifySettings } from '../logic/reminders';
import { nextPopup, popupSeen, skipPopups, woodDueOnOpen, type RewardPopup } from '../logic/rewardPopups';
import { adoptStreak, toStreakInfo } from '../logic/streakRewards';
import * as api from './backend';
import { BackendError, type BackendReason } from './backend';
import { CACHE_VERSION, migrateCache, sanitizeCache, toCache } from './cache';
import * as G from './gameLogic';
import { markRead, mergeServerNotices, type Notice } from './notifications';
import { applyServerState, toBuyFoil, toBuyPity, toCitySummary, toPackCards, toPlaced, type ServerState } from './serverState';
import { requestReschedule } from './reminderSync';
import { resyncSteps } from './stepResync';
import type { PlayerStats } from './statsState';

/**
 * Step sensor: `unavailable` = this phone/build can't count steps (Expo Go on
 * Android); `denied` = it could, but the player said no to the permission.
 */
export type SensorStatus = 'checking' | 'live' | 'unavailable' | 'denied';

/**
 * Connection to the game server (Supabase):
 * - connecting: signing in / loading
 * - online: signed in, local state reflects the server
 * - offline: no network or server unreachable (steps keep counting locally and
 *   are credited on the next connect; buying packs is unavailable)
 * - signin_disabled: the project doesn't allow anonymous sign-ins yet
 */
export type CloudStatus = 'connecting' | 'online' | 'offline' | 'signin_disabled';
export type ResetResult = 'done' | 'offline' | 'not_guest' | 'failed';

export interface Settings {
  hapticsOn: boolean;
  /** Pack-reveal chimes. */
  soundOn: boolean;
  /** Testing aids for pack rolls; the server honours them only for tester accounts. */
  forceLegendary: boolean;
  forceFoil: boolean;
}

export interface PendingPack {
  setId: string;
  cards: PackCard[];
  /** Changes with every purchase, so the opening screen can remount per pack. */
  nonce: number;
  /** What the pack changed in its set: first-time pulls, progress, set complete. */
  news: G.PackNews;
}

export type BuyResult = { ok: true } | { ok: false; reason: BackendReason };
/** `unconfirmed`: it failed and the server couldn't be asked whether it charged. */
export type PurchaseFailure = BackendReason | 'unconfirmed';
/**
 * Land, a new city or recycled cards. `late`: the answer was lost, but the
 * server did go through with it and the result is in the store, so it's a
 * success (a pack isn't: its reveal is gone).
 */
export type PurchaseResult = { ok: true; late?: true } | { ok: false; reason: PurchaseFailure };
/**
 * A pack purchase. `delivered_late`: the answer was lost, but the server did
 * charge it; the cards are already in the collection (no reveal to show).
 */
export type PackFailure = PurchaseFailure | 'delivered_late';
export type PackResult = { ok: true } | { ok: false; reason: PackFailure };
/**
 * `guest`: no email to sign back in with, so nothing happened. `unsynced`:
 * changes on this phone couldn't reach the server (offline), so nothing happened.
 */
export type SignOutResult = 'ok' | 'guest' | 'unsynced';
/**
 * `offline` / `failed`: the account is still there and nothing changed on this
 * phone. `unconfirmed`: the answer was lost and the server couldn't be asked.
 */
export type DeleteAccountResult = 'ok' | 'offline' | 'failed' | 'unconfirmed';

interface GameStore extends G.GameData, Settings {
  /** Not persisted. */
  hydrated: boolean;
  sensor: SensorStatus;
  cloud: CloudStatus;
  /** The pack bought most recently, waiting to be opened on the pack screen. */
  pendingPack: PendingPack | null;
  /**
   * City changes made while offline (or whose request was cut off), in order.
   * Persisted, replayed on the next connect before the server state is loaded.
   */
  pendingCity: G.CityOp[];
  /** Persisted: the first-run onboarding is done on this install. */
  onboarded: boolean;
  /** Not persisted (the auth session is the source): the saved email, or null for a guest. */
  accountEmail: string | null;
  /** Persisted: name, goal or avatar changed here and the server doesn't have them yet. */
  profilePending: boolean;
  /**
   * Not persisted. The player pressed "count my steps" during onboarding, so
   * the tracker may start (and show the permission prompt) before `onboarded`.
   */
  stepTrackingRequested: boolean;
  /** Persisted: steps and Wood credited since the "your walk paid off" popup last showed. */
  haul: G.Haul;
  /** Not persisted: this app open earned the Wood popup, which hasn't been shown yet. */
  woodDue: boolean;
  /** Not persisted: the reward popup on screen. Only the player closes it (`logic/rewardPopups.ts`). */
  popup: RewardPopup | null;
  /** Persisted: last known tiles of the cities that aren't active (see cache.ts). */
  cityTiles: Record<string, G.Placed[]>;
  /** Persisted: the newest notifications (the bell on Home), newest first. */
  notifications: Notice[];
  /** Persisted: read on this phone, not yet confirmed by the server (re-sent on connect). */
  notificationsReadPending: string[];
  /** Persisted: the day the "daily goal reached" moment last played. */
  goalCelebratedDay: string | null;
  /** Persisted: the first-visit City hint is done. */
  cityHintSeen: boolean;
  /** Persisted: the player's reminder settings (`enabled` is the master switch). */
  notify: NotifySettings;
  /** Persisted: the player was asked about reminders (the prompt or "not now"). */
  notifyAsked: boolean;
  /**
   * Persisted: a pack-ready reminder was scheduled in this stretch, so no other comes
   * until the player buys a pack or can't afford one any more.
   */
  packReadyNotified: boolean;
  /** Persisted: the player wants news as a push (the phone's setting, like `notify`). */
  pushNews: boolean;
  /**
   * Persisted: the push token and news choice the server confirmed for this account.
   * Differs from what's wanted → registered again on the next connect (like `profilePending`).
   * Kept until the server confirms a removal, so a failed one is tried again.
   */
  pushSent: PushSent | null;
  /**
   * Persisted: the last all-time stats from the server (stats page, All time);
   * null until the page first loads them. Shown offline as last known.
   */
  allTimeStats: PlayerStats | null;
  /** The user id the data on this phone belongs to; null until the first connect. */
  accountId: string | null;
  /**
   * Fetches `allTimeStats` (`get_my_stats`). Only the stats page calls it (on
   * open and after a pull), never `connect()`: it scans every day and pack.
   * False when it couldn't (offline); no toast, the page says so itself.
   */
  loadAllTimeStats: () => Promise<boolean>;

  /** Signs in (anonymously), uploads steps walked offline, then loads the server state. */
  connect: () => Promise<void>;
  /**
   * A pull to refresh: re-reads the phone's steps, then connects (like
   * reopening the app). True when it ended online.
   */
  refreshAll: () => Promise<boolean>;
  addSteps: (n: number) => void;
  /** Raises today's steps to a total read from the phone; never lowers them. */
  raiseStepsToday: (total: number) => void;
  /** Same for finished days (walked while the app was closed); sends the raised days to the server. */
  raisePastDays: (days: { key: string; steps: number }[]) => void;
  /**
   * Not persisted. The phone's step service answered, but with no steps all
   * week: most likely nothing on the phone records steps (Android: no Google
   * Fit / Samsung Health), so the app says how to fix it.
   */
  stepSourceEmpty: boolean;
  setStepSourceEmpty: (empty: boolean) => void;
  /**
   * Not persisted. Android: Health Connect is there but may not share steps, so
   * steps count only while the app is open, or not at all without a live sensor.
   */
  healthAccessOff: boolean;
  setHealthAccessOff: (off: boolean) => void;
  syncDay: () => void;
  /** Kept locally and re-sent on the next connect if the server can't be reached. */
  setGoal: (goal: number) => void;
  /** Raises or lowers the goal from its newest value: the number on screen can be a few quick taps behind (#345). */
  changeGoal: (by: number) => void;
  /** Same queueing as the goal. Returns false (and changes nothing) for an unusable name. */
  setDisplayName: (name: string) => boolean;
  /** Same queueing as the name and goal. */
  setAvatar: (id: AvatarId) => void;
  /** Re-reads the saved email from the auth session (after the email code is confirmed). */
  refreshAccount: () => Promise<void>;
  /**
   * Signs this phone in to an existing email account with the emailed code,
   * replacing the guest's local data with the account's. Throws BackendError
   * (the guest stays signed in) when the code is refused.
   */
  signIn: (email: string, code: string) => Promise<void>;
  /**
   * Signs this phone out of its email account (its other phones stay signed
   * in). Sends anything still queued first and refuses if it can't. Then the
   * local data is cleared, the intro slides show again and a new guest is
   * created behind them, as on a first launch.
   */
  signOut: () => Promise<SignOutResult>;
  /**
   * Deletes the player's account, guest or email, and everything in it for good.
   * This phone forgets it only once it's known to be gone, then starts over like
   * a first launch.
   */
  deleteAccount: () => Promise<DeleteAccountResult>;
  requestStepTracking: () => void;
  completeOnboarding: () => void;
  /** Testing: shows the first-run flow again. */
  replayOnboarding: () => void;
  /** Buys a pack on the server (which pays, rolls and grants the cards). */
  buyPack: (setId: string) => Promise<PackResult>;
  /** Optimistic: updates the city at once, then confirms with the server. */
  placeItem: (itemId: ItemId, x: number, y: number) => boolean;
  /** Optimistic, like `placeItem`, for a row of lots (a path line); returns the lots that took one. */
  placeItems: (itemId: ItemId, lots: readonly { x: number; y: number }[]) => { x: number; y: number }[];
  removeAt: (x: number, y: number) => boolean;
  /** Optimistic: moves an object (or swaps two) at once, then confirms with the server. */
  moveItem: (fx: number, fy: number, tx: number, ty: number) => boolean;
  /**
   * Shows another city at once (from its cached tiles, or empty), then loads it
   * from the server. Only the active city is ever kept in `city` and drawn.
   */
  switchCity: (id: string) => void;
  /** Buys a new, empty city on the server and switches to it. */
  createCity: (name: string | null) => Promise<PurchaseResult>;
  /** An empty name restores the default one. Needs a connection. */
  renameCity: (id: string, name: string) => Promise<BuyResult>;
  /** Its buildings go back to the inventory. Needs a connection; the last city can't go. */
  deleteCity: (id: string) => Promise<BuyResult>;
  /** Takes everything off a city in one go; it all returns to the inventory. Needs a connection. */
  clearCity: (id: string) => Promise<BuyResult>;
  /**
   * Buys a strip of land on one side of the active city. Waits for the server
   * (it costs Wood, like a pack): nothing changes on this phone until it answers.
   */
  expandCity: (side: G.CitySide) => Promise<PurchaseResult>;
  /**
   * Hands in spare cards for Wood. Waits for the server, like `expandCity`. A lost
   * answer is checked, never sent again: a repeat could recycle a second time.
   */
  recycleCards: (picks: readonly G.RecyclePick[]) => Promise<PurchaseResult>;
  /** Fetches a city's tiles for its preview when this phone hasn't seen them. */
  loadCityTiles: (id: string) => Promise<void>;
  setSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  setSensor: (status: SensorStatus) => void;
  /**
   * Wipes this account's progress (dev-only Testing button, e2e fresh player).
   * Only a guest can be reset: the server refuses an email account (#132), and
   * so does this, before asking it.
   */
  reset: () => Promise<ResetResult>;
  /** Stops live updates while the app is in the background (connect() resumes them). */
  pauseLive: () => void;
  /** Opens the next reward popup, if one is due and may open now. */
  openNextPopup: () => void;
  /**
   * The player closed this popup. It's named because a tap and Android's back button can both
   * close it: the second one must not close the popup that follows.
   */
  closePopup: (popup: RewardPopup) => void;
  /** This popup counts as seen, but stays open (the streak card once its Wood is flying). */
  markPopupSeen: (popup: RewardPopup) => void;
  /** Counts every reward popup as seen without showing it (the e2e setup). */
  skipPopups: () => void;
  /** The first-visit City hint was acted on or closed. */
  markCityHintSeen: () => void;
  /** Changes reminder settings and plans the reminders again. */
  setNotify: (patch: Partial<NotifySettings>) => void;
  /**
   * The player turned reminders on: asks the phone for permission (in context, never
   * at launch), and on yes switches them on with every kind. Otherwise they stay off
   * and the phone's answer comes back ('unavailable': notifications can't run here).
   */
  enableReminders: () => Promise<'on' | 'denied' | 'unavailable'>;
  /** "Not now" on the onboarding offer: asked, nothing scheduled. */
  declineReminders: () => void;
  setPackReadyNotified: (value: boolean) => void;
  /** The News & updates switch: registers this phone's push token with news on/off (queued while offline). */
  setPushNews: (on: boolean) => void;
  /** Optimistic: marks one notification read at once, then tells the server (queued while offline). */
  markNotificationRead: (id: string) => void;
}

const STEP_SYNC_DELAY = 1200;
let stepSyncTimer: ReturnType<typeof setTimeout> | null = null;
let connecting: Promise<void> | null = null;

/** Live sync (changes from the player's other devices). */
const LIVE_REFRESH_DELAY = 400;
let stopLive: (() => void) | null = null;
let liveRefreshTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * Counts up with every state request and every change the server confirms, so an answer
 * and a change can be put in order: a change confirmed after the request may be missing
 * from its answer (#359).
 */
let clock = 0;
/** When a change was confirmed; null while the server hasn't. */
type Confirmed = number | null;
/** Is a change missing from (or not surely in) the answer to a request made at `asked`? */
const maybeMissing = (confirmed: Confirmed, asked: number) => confirmed === null || confirmed > asked;
/** The server's whole state, with when it was asked for and the `localGen` of that moment. */
interface Answer {
  server: ServerState;
  asked: number;
  gen: number;
}
/** `asked` of the answer in the store: an older one that comes in later is dropped. */
let takenAt = 0;
/** The newest answer that came in during a purchase. */
let held: Answer | null = null;
/** How often the state was fetched again in a row because a purchase made the answer out of date. */
let refetches = 0;
const MAX_REFETCHES = 2;
/** Days whose steps were raised on this phone, until an answer surely includes them. */
let stepDays = new Map<string, Confirmed>();
/** When a step sync last brought the balance. */
let balanceAt = 0;
/** City changes sent to the server, until an answer surely includes them. */
let sentCity: { op: G.CityOp; confirmed: Confirmed }[] = [];
/** The order city changes were made in; ones queued before this start aren't in it (they're the oldest). */
let cityOrder = new WeakMap<G.CityOp, number>();
/** The same changes as promises, for what must wait until the server has them (recycling). */
const cityCalls = new Set<Promise<void>>();
/** The queue on its way while online (one sender at a time, see sendCityQueue). */
let sendingCity: Promise<void> | null = null;
/** The "saved for later" toast shows once per offline stretch, not on every placement. */
let offlineNoticeShown = false;
/** Purchases in progress: an answer taken over then could count what they bought twice (see `purchase`). */
let buying = 0;
/** Bumped by every local change a refresh started earlier wouldn't include. */
let localGen = 0;
/** Push registration in flight, and whether the wish changed while it was out. */
let pushing: Promise<void> | null = null;
let pushAgain = false;
/** The profile save on its way (one at a time, see pushProfile). */
let savingProfile: Promise<void> | null = null;
/** Bumped when the phone's account changes, so a late push answer can't be credited to the new one. */
let accountGen = 0;
/** The `accountGen` that began because the login was lost, not because the account was deleted. */
let loginLostGen = -1;
/** Bumped when the stats are wiped (account switch, reset), so an answer already on its way can't bring them back. */
let statsGen = 0;

/** The server's profile is truth, except while a local change is still waiting to be sent. */
const keepLocalProfile = <T extends G.GameData>(
  cur: { goal: number; displayName: string; avatarId: AvatarId; profilePending: boolean },
  next: T,
): T =>
  cur.profilePending ? { ...next, goal: cur.goal, displayName: cur.displayName, avatarId: cur.avatarId } : next;

export const useGameStore = create<GameStore>()(
  persist(
    (set, get) => {
      const askState = async (): Promise<Answer> => {
        const asked = ++clock;
        const gen = localGen;
        return { server: await api.fetchState(G.activeCityOf(get())), asked, gen };
      };

      /**
       * The one way a server answer gets into the store. False when it didn't: it's out of
       * date (fetched again), or a purchase is out (held back until that ends). `ownCheck`:
       * that purchase itself asks whether it went through, so only another one holds it back.
       */
      const takeOver = (answer: Answer, ownCheck = false): boolean => {
        const { server, asked, gen } = answer;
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
        set((cur) => adopt(cur, server, asked));
        return true;
      };

      /** Limited, so purchases in a row can't keep it going: after that the next update brings the state. */
      const fetchAgain = () => {
        if (refetches >= MAX_REFETCHES) {
          refetches = 0;
          return;
        }
        refetches++;
        scheduleRefresh();
      };

      const inOrder = (ops: G.CityOp[]) => {
        const madeAt = (op: G.CityOp) => cityOrder.get(op) ?? 0;
        return ops.sort((a, b) => madeAt(a) - madeAt(b));
      };

      /** The server's state with this phone's own steps and city changes that it may not have yet on top. */
      const adopt = (cur: GameStore, server: ServerState, asked: number): Partial<GameStore> => {
        const today = G.dayKey();
        const local = G.rollDay(cur, today);
        let next = keepLocalProfile(cur, applyServerState(local, server, today, stepDays.has(today)));
        const pastDays = [...stepDays.keys()].map((key) => ({ key, steps: local.history[key] ?? 0 }));
        next = G.raisePastDays(next, pastDays).next;
        if (balanceAt > asked) next = { ...next, balance: cur.balance };
        // Switched to another city meanwhile: take everything but the city, and fetch that one again.
        const stale =
          !!server.city_id &&
          !!cur.activeCityId &&
          server.city_id !== cur.activeCityId &&
          (server.cities ?? []).some((c) => c.id === cur.activeCityId);
        if (stale) {
          next = { ...next, city: cur.city, activeCityId: cur.activeCityId, placedElsewhere: cur.placedElsewhere };
          scheduleRefresh();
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

      /**
       * Sends the notifications read on this phone. Confirmed ids leave the
       * queue (reads made meanwhile stay); offline keeps them for the next
       * connect; any other refusal drops them (the server's read state wins).
       */
      const pushReads = async () => {
        const ids = get().notificationsReadPending;
        if (ids.length === 0) return;
        const drop = () =>
          set((cur) => ({ notificationsReadPending: cur.notificationsReadPending.filter((i) => !ids.includes(i)) }));
        try {
          await api.markNotificationsRead(ids);
          drop();
        } catch (e) {
          if (e instanceof BackendError && e.reason === 'offline') set({ cloud: 'offline' });
          else drop();
        }
      };

      /**
       * Registers this phone's push token with the news choice when the server doesn't
       * have exactly that yet, or removes it while notifications aren't allowed (#268).
       * One at a time; a change made meanwhile runs once more. Offline (or any refusal)
       * leaves it pending for the next connect. Nothing at all in Expo Go, where there's
       * no token.
       */
      const syncPush = (): Promise<void> => {
        if (pushing) {
          pushAgain = true;
          return pushing;
        }
        pushing = (async () => {
          do {
            pushAgain = false;
            await applyPush();
          } while (pushAgain);
        })().finally(() => {
          pushing = null;
        });
        return pushing;
      };

      const applyPush = async () => {
        if (!pushSupported()) return;
        const step = pushStep(await permissionStatus());
        if (step === 'register') await registerPush();
        else if (step === 'remove') await removePush();
      };

      const registerPush = async () => {
        const token = await pushToken();
        if (!token) return;
        const wanted: PushSent = { token, news: get().pushNews };
        if (!pushPending(get().pushSent, wanted)) return;
        const gen = accountGen;
        try {
          await api.registerPushToken(wanted.token, Platform.OS, wanted.news);
          if (gen === accountGen) set({ pushSent: wanted });
        } catch (e) {
          if (__DEV__) console.warn('[push] register_push_token failed:', e instanceof BackendError ? e.reason : e);
          if (e instanceof BackendError && e.reason === 'offline') set({ cloud: 'offline' });
        }
      };

      /** Takes this phone's token off the server; `pushSent` knows it, so Expo isn't asked. */
      const removePush = async () => {
        await stopTokenUpdates();
        const token = get().pushSent?.token;
        if (!token) return;
        const gen = accountGen;
        try {
          await api.unregisterPushToken(token);
          if (gen === accountGen) set({ pushSent: null });
        } catch (e) {
          if (__DEV__) console.warn('[push] unregister_push_token failed:', e instanceof BackendError ? e.reason : e);
          if (e instanceof BackendError && e.reason === 'offline') set({ cloud: 'offline' });
        }
      };

      /**
       * Sends locally changed name/goal/avatar; pending until the server has those exact values.
       * One request at a time: the server keeps whichever arrives last, so with two on their way
       * an older goal could win (#333). A change made meanwhile goes out once the answer is in.
       */
      const pushProfile = (): Promise<void> => {
        savingProfile ??= (async () => {
          try {
            do {
              await sendProfile();
              // Not online any more: the next connect sends what's left.
            } while (get().profilePending && get().cloud === 'online');
          } finally {
            savingProfile = null;
          }
        })();
        return savingProfile;
      };

      const sendProfile = async () => {
        const gen = accountGen;
        const { goal, displayName, avatarId } = get();
        // Changed again while the request was out: the newer values are still pending.
        const settle = () => {
          const now = get();
          if (now.goal === goal && now.displayName === displayName && now.avatarId === avatarId) {
            set({ profilePending: false });
          }
        };
        try {
          // Today's local day, taken when it goes out: a goal changed offline yesterday applies from today.
          await api.updateProfile({ displayName, goal, avatarId, day: G.dayKey() });
          if (gen !== accountGen) return;
          // A download that began before this may still hold the old values.
          localGen++;
          settle();
          // A lowered goal can complete a streak, and the server only pays on a step sync.
          if (get().stepsToday >= goal) scheduleStepSync();
        } catch (e) {
          if (e instanceof BackendError && e.reason === 'offline') set({ cloud: 'offline' });
          // Refused for another reason: stop retrying, the server's profile wins.
          else if (gen === accountGen) settle();
        }
      };

      /** Batches rapid step updates into one server call. */
      const scheduleStepSync = () => {
        if (stepSyncTimer) clearTimeout(stepSyncTimer);
        stepSyncTimer = setTimeout(() => {
          stepSyncTimer = null;
          void flushSteps();
        }, STEP_SYNC_DELAY);
      };

      /**
       * Reloads everything from the server (after a rejected change or a live nudge).
       * True once the server's state is in the store. `ownCheck`: see `takeOver`.
       */
      const refresh = async (ownCheck = false): Promise<boolean> => {
        try {
          return takeOver(await askState(), ownCheck);
        } catch (e) {
          if (e instanceof BackendError && e.reason === 'offline') set({ cloud: 'offline' });
          // Deleted on another phone: connect finds the same and starts over.
          if (e instanceof BackendError && e.reason === 'profile_missing') void get().connect();
          return false;
        }
      };

      /**
       * Debounced refresh for live nudges: one action on another device sends
       * several (profile + tiles), and our own changes echo back too.
       */
      const scheduleRefresh = () => {
        if (liveRefreshTimer) clearTimeout(liveRefreshTimer);
        liveRefreshTimer = setTimeout(() => {
          liveRefreshTimer = null;
          if (get().cloud !== 'online') return;
          if (buying > 0) scheduleRefresh();
          else void refresh();
        }, LIVE_REFRESH_DELAY);
      };

      const startLive = async (userId: string) => {
        if (stopLive) return;
        try {
          const stop = await api.subscribePlayer(userId, scheduleRefresh);
          // Paused (app backgrounded) while subscribing.
          if (get().cloud !== 'online' || stopLive) stop();
          else stopLive = stop;
        } catch {
          // Live updates are a bonus: foreground connects still keep devices in sync.
        }
      };

      const enqueue = (op: G.CityOp) => {
        set((s) => ({ pendingCity: inOrder([...s.pendingCity, op]) }));
        tellQueued();
      };

      const tellQueued = () => {
        const { cloud } = get();
        // Online or still connecting, the queue goes up in a moment: nothing to tell.
        if (offlineNoticeShown || cloud === 'connecting' || cloud === 'online') return;
        offlineNoticeShown = true;
        toast.info('Offline: city saved on this phone', {
          id: 'city-offline',
          description: 'Your changes will sync when you’re back online.',
          // The first failed request answers after the building's Undo toast is up:
          // wait under it, long enough to still be read once that one closes.
          behind: true,
          duration: 8000,
        });
      };

      /** The server call for one city change. */
      const sendOp = (op: G.CityOp): Promise<unknown> =>
        op.op === 'place'
          ? api.placeItem(op.cityId, op.itemId, op.x, op.y)
          : op.op === 'remove'
            ? api.removeItem(op.cityId, op.x, op.y)
            : api.moveItem(op.cityId, op.fx, op.fy, op.tx, op.ty);

      /** Waits for a connection; false when there's none (city purchases and edits need the server). */
      const ensureOnline = async () => {
        if (get().cloud !== 'online') await get().connect();
        return get().cloud === 'online';
      };

      /** Sends today's latest steps first: their Wood may be what makes a purchase affordable. */
      const flushPendingSteps = async () => {
        if (!stepSyncTimer && unsentDays().length === 0) return;
        if (stepSyncTimer) clearTimeout(stepSyncTimer);
        stepSyncTimer = null;
        await flushSteps();
      };

      const failure = (e: unknown): BuyResult => {
        const reason = e instanceof BackendError ? e.reason : 'unknown';
        if (reason === 'offline') set({ cloud: 'offline' });
        else void refresh();
        return { ok: false, reason };
      };

      /**
       * Runs a purchase: a server answer that comes in before it ends may or may not have
       * what it bought, so it's held back and the state is fetched afterwards.
       */
      const purchase = async <T>(run: () => Promise<T>): Promise<T> => {
        buying++;
        try {
          return await run();
        } finally {
          buying--;
          const answer = held;
          if (buying === 0 && answer) {
            held = null;
            // Bought: out of date, so it's fetched again. Not bought: it will do until the next one.
            if (takeOver(answer)) scheduleRefresh();
          }
        }
      };

      /**
       * A purchase failed without a clear refusal: takes over what the server says now, or
       * else what it said during the purchase. True when it could be asked now.
       */
      const checkPurchase = async () => {
        const checked = await refresh(true);
        if (!checked && held) takeOver(held, true);
        return checked;
      };

      /**
       * A failed purchase of land or a city, or a failed recycle. Without a
       * clear refusal the server may have gone through with it and only the
       * answer got lost, so ask before saying
       * anything about the Wood. `unknown` then means the server says it didn't.
       * `wentThrough` must compare with what was noted before the request: a live
       * refresh can bring the purchase in before the failure gets here.
       */
      const purchaseFailure = async (e: unknown, wentThrough: () => boolean): Promise<PurchaseResult> => {
        const reason = e instanceof BackendError ? e.reason : 'unknown';
        if (reason !== 'offline' && reason !== 'unknown') return failure(e);
        const checked = await checkPurchase();
        if (wentThrough()) return { ok: true, late: true };
        if (checked) return { ok: false, reason: 'unknown' };
        if (reason === 'offline') set({ cloud: 'offline' });
        return { ok: false, reason: 'unconfirmed' };
      };

      /** The server refused a city change: its city counts. */
      const cityRejected = () => {
        toast.warning('Couldn’t save that change', {
          id: 'city-rejected',
          description: 'Your city was reloaded from the server.',
        });
        void refresh();
      };

      /** Sends one city change; queues it if the connection fails, re-syncs if rejected. */
      const sendCityOp = (op: G.CityOp) => {
        cityOrder.set(op, ++clock);
        // Behind older changes it waits its turn: it may move a building the server doesn't have yet.
        if (get().cloud !== 'online' || get().pendingCity.length > 0) {
          enqueue(op);
          if (get().cloud === 'online') void sendCityQueue();
          return;
        }
        const call = sendOp(op);
        // Until an answer surely has it, refreshes re-apply it so it doesn't flicker away.
        sentCity = [...sentCity, { op, confirmed: null }];
        const confirm = () => {
          const confirmed = ++clock;
          sentCity = sentCity.map((c) => (c.op === op ? { op, confirmed } : c));
        };
        const done = call.then(confirm, (e) => {
          sentCity = sentCity.filter((c) => c.op !== op);
          if (e instanceof BackendError && e.reason === 'offline') {
            set({ cloud: 'offline' });
            enqueue(op);
          } else {
            cityRejected();
          }
        });
        cityCalls.add(done);
        void done.finally(() => cityCalls.delete(done));
      };

      /**
       * Sends queued city changes in order, as long as `goOn`. A change the server rejects
       * (tile taken, item no longer owned) is dropped: the server state wins. Stops at the
       * first network failure and keeps the rest queued. True when one was rejected.
       */
      const replayCityQueue = async (goOn = () => true): Promise<boolean> => {
        // Made before these, and still on their way.
        if (get().pendingCity.length > 0) await Promise.all(cityCalls);
        let rejected = false;
        while (get().pendingCity.length > 0 && goOn()) {
          const op = get().pendingCity[0];
          let saved = true;
          try {
            await sendOp(op);
          } catch (e) {
            if (e instanceof BackendError && e.reason === 'offline') throw e;
            saved = false;
          }
          // Its city was cleared or deleted meanwhile, or the account changed.
          if (!get().pendingCity.includes(op)) continue;
          if (saved) sentCity = [...sentCity, { op, confirmed: ++clock }];
          else rejected = true;
          set((s) => ({ pendingCity: s.pendingCity.filter((o) => o !== op) }));
        }
        return rejected;
      };

      /**
       * Sends the queue while online: changes made while connecting, and those that joined
       * behind them (#365). Stops when the app isn't online any more: connect() sends the rest.
       */
      const sendCityQueue = (): Promise<void> => {
        sendingCity ??= (async () => {
          try {
            // Unlike in connect(), no download follows that would put the city right.
            if (await replayCityQueue(() => get().cloud === 'online')) cityRejected();
          } catch {
            // Connecting again already: that finds out by itself.
            if (get().cloud !== 'online') return;
            set({ cloud: 'offline' });
            tellQueued();
          } finally {
            sendingCity = null;
          }
        })();
        return sendingCity;
      };

      /** Waits until no city change is on its way: each is saved, refused, or queued while offline. */
      const citySettled = async () => {
        await Promise.all(cityCalls);
        await sendingCity;
      };

      /** Days with steps the server hasn't confirmed, oldest first. */
      const unsentDays = () => [...stepDays].filter(([, confirmed]) => confirmed === null).map(([day]) => day).sort();

      const stepsOn = (day: string) => {
        const s = get();
        return day === s.dateKey ? s.stepsToday : (s.history[day] ?? 0);
      };

      /**
       * One day's total to the server; whatever it credits joins the haul. A day the server
       * refuses is skipped, not a failure: behind UTC, the oldest one is too old for it every
       * evening (#364).
       */
      const syncDayTotal = async (day: string, steps: number) => {
        const account = accountGen;
        // The server has this number now, or never will. From here on its own counts, also when it's
        // lower (its daily limit). More steps counted meanwhile keep the day unsent.
        const settle = () => {
          if (account === accountGen && stepsOn(day) <= steps) stepDays.set(day, ++clock);
        };
        let res: Awaited<ReturnType<typeof api.syncSteps>>;
        try {
          res = await api.syncSteps(day, steps);
        } catch (e) {
          if (!(e instanceof BackendError && e.reason === 'day_out_of_range')) throw e;
          // Today is only refused while the phone's date is wrong: its steps stay, unsent.
          if (day < get().dateKey) settle();
          else if (account === accountGen) stepDays.set(day, null);
          return;
        }
        // Signed in or out meanwhile: this is the old account's Wood.
        if (account !== accountGen) return;
        settle();
        balanceAt = clock;
        set((cur) => ({
          balance: res.balance,
          haul: G.addToHaul(cur.haul, res.credited, res.wood),
          ...adoptStreak(cur, toStreakInfo(res.streak)),
        }));
      };

      /** Sends these days, oldest first; what fails stays unsent. */
      const sendDays = async (days: readonly string[]) => {
        for (const day of days) {
          try {
            await syncDayTotal(day, stepsOn(day));
          } catch (e) {
            if (!(e instanceof BackendError && e.reason === 'offline')) continue;
            set({ cloud: 'offline' });
            return;
          }
        }
      };

      /** Today always goes along: a lowered goal can complete a streak without a new step. */
      const flushSteps = async () => {
        const { cloud, dateKey } = get();
        if (cloud === 'online') await sendDays([...unsentDays().filter((day) => day !== dateKey), dateKey]);
      };

      /**
       * Stops everything that talks to the server for the current account, before
       * its session is swapped (sign-in) or dropped (sign-out): otherwise a step
       * sync, live refresh or queued change could land in the wrong account.
       */
      const quietSync = async () => {
        await connecting?.catch(() => {});
        await pushing?.catch(() => {});
        await savingProfile;
        await citySettled();
        get().pauseLive();
        if (stepSyncTimer) clearTimeout(stepSyncTimer);
        stepSyncTimer = null;
      };

      /**
       * Forgets the account's data on this phone (sign-in and sign-out). Settings,
       * tester flags and the sensor aren't account data: they stay unless `extra`
       * says otherwise. Any new module-level sync state must be cleared here too.
       */
      const clearAccountData = (extra: Partial<GameStore>) => {
        localGen++;
        accountGen++;
        statsGen++;
        held = null;
        refetches = 0;
        stepDays = new Map();
        sentCity = [];
        cityOrder = new WeakMap();
        cityCalls.clear();
        offlineNoticeShown = false;
        set({
          ...G.initialData(),
          pendingPack: null,
          pendingCity: [],
          profilePending: false,
          haul: G.EMPTY_HAUL,
          woodDue: false,
          popup: null,
          cityTiles: {},
          notifications: [],
          notificationsReadPending: [],
          packReadyNotified: false,
          // The next connect registers the token for the new account (the server moves it),
          // if notifications are allowed.
          pushSent: null,
          allTimeStats: null,
          accountId: null,
          ...extra,
        });
      };

      /**
       * Back to a first launch, without an account: the intro slides (the route
       * guard follows `onboarded`) and the steps permission step. Settings stay.
       * No session is left, so the next connect signs in a new anonymous guest;
       * `keepSession` when that guest is already signed in.
       */
      const startOver = async ({ keepSession = false } = {}) => {
        get().pauseLive();
        if (!keepSession) await api.signOutDevice();
        clearAccountData({
          accountEmail: null,
          onboarded: false,
          stepTrackingRequested: false,
          sensor: 'checking',
          goalCelebratedDay: null,
          cityHintSeen: false,
          cloud: 'connecting',
        });
      };

      /** The delete request failed: is the account gone anyway? `ok` when it is. */
      const deleteFailure = async (e: unknown): Promise<DeleteAccountResult> => {
        const reason = e instanceof BackendError ? e.reason : 'unknown';
        if (reason !== 'offline' && reason !== 'unknown') return 'failed';
        try {
          await api.fetchState();
          return 'failed';
        } catch (check) {
          return check instanceof BackendError && check.reason === 'profile_missing' ? 'ok' : 'unconfirmed';
        }
      };

      /** Anything on this phone the server doesn't have yet (sign-out must not drop it). */
      const hasUnsynced = () => {
        const s = get();
        return (
          s.cloud !== 'online' ||
          s.pendingCity.length > 0 ||
          sentCity.some((c) => c.confirmed === null) ||
          s.profilePending ||
          s.notificationsReadPending.length > 0 ||
          stepSyncTimer !== null ||
          unsentDays().length > 0
        );
      };

      return {
        ...G.initialData(),
        hapticsOn: true,
        soundOn: true,
        forceLegendary: false,
        forceFoil: false,
        hydrated: false,
        sensor: 'checking',
        cloud: 'connecting',
        pendingPack: null,
        pendingCity: [],
        onboarded: false,
        profilePending: false,
        accountEmail: null,
        stepTrackingRequested: false,
        haul: G.EMPTY_HAUL,
        woodDue: false,
        popup: null,
        cityTiles: {},
        notifications: [],
        notificationsReadPending: [],
        goalCelebratedDay: null,
        cityHintSeen: false,
        notify: DEFAULT_NOTIFY,
        notifyAsked: false,
        packReadyNotified: false,
        pushNews: true,
        pushSent: null,
        allTimeStats: null,
        accountId: null,

        connect: () => {
          connecting ??= (async () => {
            let reconnect = false;
            set({ cloud: 'connecting' });
            try {
              const userId = await api.ensureSession();
              // Before anything is sent: a login that ended was replaced by a new
              // guest, who must not get the old account's steps and changes.
              const owner = get().accountId;
              if (owner && owner !== userId) throw new BackendError('account_changed');
              set({ accountId: userId });
              // This phone's push token (new, moved here from another account, a changed
              // choice, or no longer allowed) needs only the session, so it goes first: the steps,
              // city queue and download below take seconds, and a failure in any of
              // them must not skip it for this open (#44). A registration cut off as
              // `offline` while this connect is still running is overruled by the
              // `online` below, which proves the server was reachable.
              void syncPush();
              set({ accountEmail: await api.getAccountEmail() });
              // Credit steps walked while offline (the server keeps the max per day,
              // so re-sending is harmless), then take the server's state as truth.
              const days = G.recentDays(get(), new Date(), 8).filter((d) => d.steps > 0);
              for (const d of days) await syncDayTotal(d.key, d.steps);
              // One still on its way from before this connect: never sent twice.
              await sendingCity;
              // City changes made offline go up before we download, so the
              // server state we adopt already includes them.
              const queued = get().pendingCity.length;
              const toldOffline = offlineNoticeShown;
              await replayCityQueue();
              // Same for a profile save still on its way.
              await savingProfile;
              takeOver(await askState());
              // Also when the answer was held back: a purchase must not keep the app connecting.
              // Every open (launch or back from the background) ends here, and may earn the Wood
              // popup. In the same update: from `online` on the goal card may open, which comes after it.
              set((cur) => ({ cloud: 'online', woodDue: woodDueOnOpen(cur) }));
              // Steps counted and city changes made while connecting.
              void flushPendingSteps();
              void sendCityQueue();
              // Name/goal picked while offline (or during the very first connect).
              if (get().profilePending) void pushProfile();
              // Notifications read while offline.
              void pushReads();
              offlineNoticeShown = false;
              if (toldOffline && queued > 0) {
                toast.dismiss('city-offline');
                toast.success('Back online', {
                  description: `${queued} city ${queued === 1 ? 'change' : 'changes'} synced.`,
                });
              }
              void startLive(userId);
              // Fresh balance and steps: plan the week's reminders from them.
              requestReschedule();
            } catch (e) {
              const reason = e instanceof BackendError ? e.reason : 'unknown';
              if (reason === 'profile_missing') {
                // The account was deleted: on another phone, or here with the answer lost.
                // Only once in a row (starting over ends `onboarded`): if new guests had
                // no profile either, this would create accounts forever.
                reconnect = get().onboarded;
                await startOver();
                if (!reconnect) set({ cloud: 'offline' });
                toast.info('This account was deleted', {
                  id: 'account-deleted',
                  description: 'You’re starting over as a new guest.',
                });
              } else if (reason === 'account_changed') {
                // Can't repeat: starting over forgets the old account's id.
                reconnect = true;
                await startOver({ keepSession: true });
                loginLostGen = accountGen;
                toast.info('You’ve been signed out', {
                  id: 'signed-out',
                  // Also a guest deleted for not playing (#267), who has no email to sign in with.
                  description: 'If you saved your city to an email, sign in to get it back.',
                  duration: 8000,
                });
              } else {
                set({ cloud: reason === 'anonymous_disabled' ? 'signin_disabled' : 'offline' });
              }
            } finally {
              connecting = null;
            }
            if (reconnect) void get().connect();
          })();
          return connecting;
        },
        loadAllTimeStats: async () => {
          const gen = statsGen;
          try {
            const stats = await api.getMyStats();
            if (gen === statsGen) set({ allTimeStats: stats });
            return true;
          } catch {
            return false;
          }
        },
        refreshAll: async () => {
          // Steps first, so the sync below already credits them.
          await resyncSteps();
          await get().connect();
          return get().cloud === 'online';
        },

        addSteps: (n) => {
          const today = G.dayKey();
          set((s) => G.addSteps(s, n, today));
          if (n > 0) stepDays.set(today, null);
          scheduleStepSync();
        },
        raiseStepsToday: (total) => {
          const today = G.dayKey();
          const before = G.rollDay(get(), today).stepsToday;
          set((s) => G.raiseStepsToday(s, total, today));
          if (get().stepsToday <= before) return;
          stepDays.set(today, null);
          scheduleStepSync();
        },
        raisePastDays: (days) => {
          const { next, raised } = G.raisePastDays(get(), days);
          if (raised.length === 0) return;
          set(next);
          for (const d of raised) stepDays.set(d.key, null);
          // Not online: connect() sends them.
          if (get().cloud === 'online') void sendDays(raised.map((d) => d.key));
        },
        stepSourceEmpty: false,
        setStepSourceEmpty: (stepSourceEmpty) => set({ stepSourceEmpty }),
        healthAccessOff: false,
        setHealthAccessOff: (healthAccessOff) => set({ healthAccessOff }),
        syncDay: () => set((s) => G.rollDay(s, G.dayKey())),
        setGoal: (goal) => {
          const next = Math.min(30000, Math.max(1000, goal));
          // Pending until the server confirms, so a sync can't put the old goal back.
          set({ goal: next, profilePending: true });
          if (get().cloud === 'online') void pushProfile();
        },
        changeGoal: (by) => get().setGoal(get().goal + by),
        setDisplayName: (raw) => {
          const name = G.cleanDisplayName(raw);
          if (!name) return false;
          if (name === get().displayName) return true;
          set({ displayName: name, profilePending: true });
          if (get().cloud === 'online') void pushProfile();
          return true;
        },
        setAvatar: (id) => {
          if (!isAvatarId(id) || id === get().avatarId) return;
          set({ avatarId: id, profilePending: true });
          if (get().cloud === 'online') void pushProfile();
        },
        refreshAccount: async () => {
          try {
            set({ accountEmail: await api.getAccountEmail() });
          } catch {
            // Keeps the last known value; the next connect reads it again.
          }
        },
        signIn: async (email, code) => {
          // Quiet the guest first: once the code is accepted every request
          // carries the account's session, so a step sync, live refresh or
          // queued city change from the guest would land in the account.
          await quietSync();
          // Last chance to remove a token that isn't allowed any more: only the account
          // that has it can, and the new one wouldn't move it away by registering it.
          if (get().pushSent && pushStep(await permissionStatus()) === 'remove') await removePush();
          let signedIn: Awaited<ReturnType<typeof api.verifySignInCode>>;
          try {
            signedIn = await api.verifySignInCode(email, code);
          } catch (e) {
            void get().connect(); // still the guest: resume live updates
            throw e;
          }
          // `onboarded` stays: a returning player goes straight into their city.
          clearAccountData({ accountEmail: signedIn.email, cloud: 'connecting' });
          await get().connect();
          // Nobody can reach the replaced guest any more (#266). Only after connect: one that
          // began as the guest would take the deletion for this account's and sign it out.
          // Best effort: if it fails, the guest stays on the server.
          if (signedIn.replacedGuest) void api.deleteGuest(signedIn.replacedGuest).catch(() => {});
        },
        signOut: async () => {
          if (!get().accountEmail) return 'guest';
          const account = accountGen;
          // Send what's queued (steps, city changes, profile, reads) while the
          // account's session is still here; whatever can't go would be lost.
          if (get().cloud !== 'online') await get().connect();
          // Connecting found the account or its login gone and started over: signed out already.
          if (account !== accountGen) return 'ok';
          if (get().profilePending) await pushProfile();
          await flushPendingSteps();
          await pushReads();
          await citySettled();
          if (hasUnsynced()) return 'unsynced';
          await quietSync();
          // No more pushes for this account on this phone. Best effort: if it fails, the
          // new guest's registration moves the token away (if notifications are allowed).
          // Not known here (never confirmed): ask Expo, but only when that's allowed.
          const allowed = async () => pushSupported() && pushStep(await permissionStatus()) === 'register';
          const token = get().pushSent?.token ?? ((await allowed()) ? await pushToken() : null);
          if (token) await api.unregisterPushToken(token).catch(() => {});
          await startOver();
          void get().connect();
          return 'ok';
        },
        deleteAccount: async () => {
          const account = accountGen;
          const online = await ensureOnline();
          // Connecting started over: don't delete the new guest. The account is already
          // gone, unless only its login was: then it still exists.
          if (account !== accountGen) return loginLostGen === accountGen ? 'failed' : 'ok';
          if (!online) return 'offline';
          await quietSync();
          // Not `online` meanwhile, so steps walked now aren't sent.
          set({ cloud: 'connecting' });
          const run = (async (): Promise<DeleteAccountResult> => {
            try {
              await api.deleteAccount();
            } catch (e) {
              const result = await deleteFailure(e);
              if (result !== 'ok') return result;
            }
            await startOver();
            return 'ok';
          })();
          // Takes connect's place, so coming back to the app halfway waits for this
          // instead of signing in a new guest that the rest of it would sign out.
          connecting = run
            .then(() => {})
            .finally(() => {
              connecting = null;
            });
          await connecting;
          // A new guest, or the same account's sync again.
          void get().connect();
          return run;
        },
        requestStepTracking: () => set({ stepTrackingRequested: true }),
        completeOnboarding: () => set({ onboarded: true }),
        replayOnboarding: () => set({ onboarded: false, stepTrackingRequested: false, sensor: 'checking' }),

        buyPack: async (setId) => {
          const listing = getListing(setId);
          if (!listing?.set) return { ok: false, reason: 'set_not_available' };
          if (!(await ensureOnline())) return { ok: false, reason: 'offline' };
          await flushPendingSteps();
          return purchase(async () => {
            // Noted first: an answer held back can bring the pack in before the failure gets here.
            const before = get().packsOpened;
            try {
              const s = get();
              const res = await api.buyPack(setId, s.forceLegendary, s.forceFoil);
              localGen++;
              const cards = toPackCards(res.cards);
              set((cur) => {
                const pity = packPity(pityOf(cur.pity, setId), cards.map((c) => c.rarity), toBuyPity(res.pity));
                const payout = toBuyFoil(res.foil);
                const news = G.packNews(cur.collection, cards, listing.set!, pity, payout);
                // Mirror what the server granted, so the city updates without a reload.
                const collection = { ...cur.collection };
                for (const c of cards) {
                  const prev = collection[c.item.id] ?? { count: 0, foil: 0 };
                  collection[c.item.id] = {
                    count: prev.count + tilesPerCard(c.item.id),
                    foil: prev.foil + (c.foil ? 1 : 0),
                  };
                }
                // The foil set's building comes once per set, so it's set, not added up.
                if (payout.reward) {
                  collection[payout.reward.itemId] = { count: tilesPerCard(payout.reward.itemId), foil: 0 };
                }
                return {
                  balance: res.balance,
                  collection,
                  packsOpened: cur.packsOpened + 1,
                  pity: { ...cur.pity, [setId]: pity.after },
                  pendingPack: { setId, cards, nonce: (cur.pendingPack?.nonce ?? 0) + 1, news },
                  // A purchase ends the pack-ready stretch: the next affordable pack gets its own reminder.
                  packReadyNotified: false,
                };
              });
              requestReschedule();
              return { ok: true };
            } catch (e) {
              const reason = e instanceof BackendError ? e.reason : 'unknown';
              if (reason === 'offline' || reason === 'unknown') {
                // The request may have reached the server and only the answer got
                // lost (or came back as a gateway's error page): ask the server, so
                // Wood and cards match what it charged.
                const checked = await checkPurchase();
                if (get().packsOpened > before) {
                  set({ packReadyNotified: false });
                  requestReschedule();
                  return { ok: false, reason: 'delivered_late' };
                }
                if (reason === 'unknown') return { ok: false, reason: checked ? 'unknown' : 'unconfirmed' };
                set({ cloud: 'offline' });
              }
              if (reason === 'insufficient_wood') void refresh();
              return { ok: false, reason };
            }
          });
        },

        placeItem: (itemId, x, y) => {
          const next = G.placeItem(get(), itemId, x, y);
          if (!next) return false;
          set(next);
          sendCityOp({ cityId: G.activeCityOf(next), op: 'place', itemId, x, y });
          return true;
        },
        placeItems: (itemId, lots) => {
          const { next, placed } = G.placeItems(get(), itemId, lots);
          if (placed.length === 0) return placed;
          set(next);
          const cityId = G.activeCityOf(next);
          for (const { x, y } of placed) sendCityOp({ cityId, op: 'place', itemId, x, y });
          return placed;
        },
        removeAt: (x, y) => {
          const next = G.removeAt(get(), x, y);
          if (!next) return false;
          set(next);
          sendCityOp({ cityId: G.activeCityOf(next), op: 'remove', x, y });
          return true;
        },
        moveItem: (fx, fy, tx, ty) => {
          const next = G.moveItem(get(), fx, fy, tx, ty);
          if (!next) return false;
          set(next);
          sendCityOp({ cityId: G.activeCityOf(next), op: 'move', fx, fy, tx, ty });
          return true;
        },

        switchCity: (id) => {
          const cur = get();
          const from = G.activeCityOf(cur);
          if (id === from || !cur.cities.some((c) => c.id === id)) return;
          // A refresh already on its way is for the old city: it re-fetches.
          localGen++;
          const cityTiles = { ...cur.cityTiles };
          delete cityTiles[id];
          if (from) cityTiles[from] = cur.city;
          // The list shows the old city's real size until the server counts it again.
          const lots = G.lotsCovered(cur.city);
          const cities = cur.cities.map((c) => (c.id === from ? { ...c, lots } : c));
          set({ ...G.switchCity({ ...cur, cities }, id, cur.cityTiles[id] ?? []), cityTiles });
          if (cur.cloud === 'online') void refresh();
        },

        createCity: async (name) => {
          if (!(await ensureOnline())) return { ok: false, reason: 'offline' };
          await flushPendingSteps();
          const known = new Set(get().cities.map((c) => c.id));
          return purchase(async () => {
            try {
              const res = await api.createCity(name);
              localGen++;
              const city: G.CitySummary = { ...toCitySummary(res.city), lots: 0 };
              set((cur) => ({ balance: res.balance, cities: [...cur.cities.filter((c) => c.id !== city.id), city] }));
              get().switchCity(city.id);
              return { ok: true };
            } catch (e) {
              const bought = () => get().cities.find((c) => !known.has(c.id));
              const result = await purchaseFailure(e, () => !!bought());
              const city = bought();
              if (result.ok && city) get().switchCity(city.id);
              return result;
            }
          });
        },

        renameCity: async (id, raw) => {
          const name = raw.trim() === '' ? null : G.cleanCityName(raw);
          if (name === null && raw.trim() !== '') return { ok: false, reason: 'invalid_name' };
          if (!(await ensureOnline())) return { ok: false, reason: 'offline' };
          set((cur) => ({ cities: cur.cities.map((c) => (c.id === id ? { ...c, name } : c)) }));
          try {
            await api.renameCity(id, name);
            return { ok: true };
          } catch (e) {
            return failure(e);
          }
        },

        deleteCity: async (id) => {
          if (get().cities.length <= 1) return { ok: false, reason: 'last_city' };
          if (!(await ensureOnline())) return { ok: false, reason: 'offline' };
          try {
            await api.deleteCity(id);
            localGen++;
            set((cur) => {
              const cities = cur.cities.filter((c) => c.id !== id);
              const cityTiles = { ...cur.cityTiles };
              delete cityTiles[id];
              // Its queued changes have nowhere to go; its buildings are back in the pool.
              const pendingCity = cur.pendingCity.filter((o) => o.cityId !== id);
              if (G.activeCityOf(cur) !== id) return { cities, cityTiles, pendingCity };
              const to = cities[0].id;
              delete cityTiles[to];
              return { cities, cityTiles, pendingCity, activeCityId: to, city: cur.cityTiles[to] ?? [] };
            });
            // Exact pool counts and the new active city's tiles.
            await refresh();
            return { ok: true };
          } catch (e) {
            return failure(e);
          }
        },

        clearCity: async (id) => {
          if (!(await ensureOnline())) return { ok: false, reason: 'offline' };
          try {
            await api.clearCity(id);
            localGen++;
            // Changes sent for it before the clear are moot: the lawn is empty now.
            // (A null cityId is the first city, as in applyCityOps.)
            const elsewhere = (o: G.CityOp) => (o.cityId ?? get().cities[0]?.id ?? null) !== id;
            sentCity = sentCity.filter((c) => elsewhere(c.op));
            set((cur) => {
              const active = G.activeCityOf(cur) === id;
              const next = G.clearCity(cur, id, active ? [] : (cur.cityTiles[id] ?? []));
              const pendingCity = cur.pendingCity.filter(elsewhere);
              return active
                ? { ...next, pendingCity }
                : { ...next, pendingCity, cityTiles: { ...cur.cityTiles, [id]: [] } };
            });
            // Exact pool counts (an inactive city's tiles may not have been cached).
            await refresh();
            return { ok: true };
          } catch (e) {
            return failure(e);
          }
        },

        expandCity: async (side) => {
          if (!(await ensureOnline())) return { ok: false, reason: 'offline' };
          await flushPendingSteps();
          const id = G.activeCityOf(get());
          const expansions = () => get().cities.find((c) => c.id === id)?.expansions ?? 0;
          const before = expansions();
          return purchase(async () => {
            try {
              const res = await api.expandCity(id, side);
              // A refresh already on its way predates the purchase.
              localGen++;
              const bounds = G.boundsFrom(res.min_x, res.min_y, res.width, res.height);
              set((cur) => ({
                balance: res.balance,
                cities: cur.cities.map((c) => (c.id === res.id ? { ...c, bounds, expansions: res.expansions } : c)),
              }));
              return { ok: true };
            } catch (e) {
              return await purchaseFailure(e, () => expansions() > before);
            }
          });
        },

        recycleCards: async (picks) => {
          // A building put away or placed a moment ago changes what the server counts as spare.
          // Before the connection check: one that fails offline is queued, and connecting replays it.
          await citySettled();
          if (!(await ensureOnline())) return { ok: false, reason: 'offline' };
          // Changes made while that was connecting.
          await citySettled();
          if (get().cloud !== 'online') return { ok: false, reason: 'offline' };
          await flushPendingSteps();
          const count = (id: ItemId) => get().collection[id]?.count ?? 0;
          const items = picks.map(({ itemId, cards }) => ({ itemId, cards, have: count(itemId) }));
          return purchase(async () => {
            try {
              const res = await api.recycleCards(
                items.map(({ itemId, cards, have }) => ({ item_id: itemId, cards, have })),
              );
              localGen++;
              set((cur) => {
                const collection = { ...cur.collection };
                for (const { itemId } of items) {
                  const owned = collection[itemId];
                  if (owned) collection[itemId] = { ...owned, count: res.inventory[itemId] ?? owned.count };
                }
                return { balance: res.balance, collection };
              });
              return { ok: true };
            } catch (e) {
              // Lower, not just different: a pack opened on another phone only adds cards.
              return await purchaseFailure(e, () => items.some(({ itemId, have }) => count(itemId) < have));
            }
          });
        },

        loadCityTiles: async (id) => {
          if (get().cloud !== 'online' || id === G.activeCityOf(get())) return;
          try {
            const tiles = toPlaced(await api.fetchCity(id));
            // Switched to it meanwhile: the refresh owns its tiles now.
            if (id === G.activeCityOf(get()) || !get().cities.some((c) => c.id === id)) return;
            set((cur) => ({ cityTiles: { ...cur.cityTiles, [id]: tiles } }));
          } catch {
            // A preview is optional: the row keeps its placeholder.
          }
        },

        setSetting: (key, value) => {
          if (key === 'hapticsOn') setHapticsEnabled(value as boolean);
          if (key === 'soundOn') setSoundEnabled(value as boolean);
          set({ [key]: value } as Partial<GameStore>);
        },
        setSensor: (sensor) => set({ sensor }),

        pauseLive: () => {
          stopLive?.();
          stopLive = null;
          if (liveRefreshTimer) clearTimeout(liveRefreshTimer);
          liveRefreshTimer = null;
        },

        openNextPopup: () => {
          const popup = nextPopup(get());
          if (popup) set({ popup });
        },
        closePopup: (popup) => {
          if (get().popup === popup) set((cur) => ({ ...popupSeen(cur, popup), popup: null }));
        },
        markPopupSeen: (popup) => {
          if (get().popup === popup) set((cur) => popupSeen(cur, popup));
        },
        skipPopups: () => set((cur) => skipPopups(cur)),
        markCityHintSeen: () => set({ cityHintSeen: true }),

        setNotify: (patch) => {
          set((cur) => ({ notify: { ...cur.notify, ...patch } }));
          requestReschedule();
        },
        enableReminders: async () => {
          const answer = await askPermission();
          if (answer !== 'granted') {
            set({ notifyAsked: true });
            return answer === 'unavailable' ? 'unavailable' : 'denied';
          }
          set((cur) => ({
            notifyAsked: true,
            notify: { ...cur.notify, enabled: true, walk: true, packReady: true, expiring: true },
          }));
          requestReschedule();
          // Permission just came: news (on by default) can reach this phone now.
          if (get().cloud === 'online') void syncPush();
          return 'on';
        },
        declineReminders: () => set({ notifyAsked: true }),
        setPackReadyNotified: (packReadyNotified) => set({ packReadyNotified }),
        setPushNews: (pushNews) => {
          set({ pushNews });
          if (get().cloud === 'online') void syncPush();
        },

        markNotificationRead: (id) => {
          const cur = get();
          const notice = cur.notifications.find((n) => n.id === id);
          if (!notice || notice.readAt) return;
          set({
            notifications: markRead(cur.notifications, [id], new Date().toISOString()),
            notificationsReadPending: [...cur.notificationsReadPending, id],
          });
          if (get().cloud === 'online') void pushReads();
        },

        reset: async () => {
          if (get().cloud !== 'online') return 'offline';
          if (get().accountEmail) return 'not_guest';
          try {
            await api.resetProgress();
            localGen++;
            statsGen++;
            stepDays = new Map();
            // The server keeps the name and avatar through a reset; so do we.
            set((cur) => ({
              ...G.initialData(),
              displayName: cur.displayName,
              avatarId: cur.avatarId,
              pendingPack: null,
              pendingCity: [],
              profilePending: false,
              haul: G.EMPTY_HAUL,
              woodDue: false,
              popup: null,
              cityTiles: {},
              // The server re-arms the welcome; a queued read must not mark it again.
              notificationsReadPending: [],
              // A fresh start earns the daily-goal moment again (and keeps test runs repeatable).
              goalCelebratedDay: null,
              packReadyNotified: false,
              // Every all-time number starts again from zero; the stats page loads them anew.
              allTimeStats: null,
            }));
            await refresh();
            return 'done';
          } catch (e) {
            if (e instanceof BackendError && (e.reason === 'not_guest' || e.reason === 'offline')) return e.reason;
            return 'failed';
          }
        },
      };
    },
    {
      // Pre-rename key (the app was "Walking Pack City"): keep it, or every
      // install loses its cache and sees onboarding again.
      name: 'walking-pack-city/v1',
      storage: createJSONStorage(() => AsyncStorage),
      // Only durable game data is written to disk: a cache of the last server
      // state for instant start-up. No functions, no session state.
      partialize: (state) => toCache(state),
      // Versioned cache: an older (or newer) shape is upgraded by migrateCache;
      // every load is also sanitized in merge, so a corrupt or half-written
      // cache can't put the store in a shape the screens don't expect.
      version: CACHE_VERSION,
      migrate: (persisted, version) => migrateCache(persisted, version),
      merge: (persisted, current) => (persisted ? { ...current, ...sanitizeCache(persisted) } : current),
      onRehydrateStorage: () => (state) => {
        if (state) {
          setHapticsEnabled(state.hapticsOn);
          setSoundEnabled(state.soundOn);
        }
        // Deferred: the store constant isn't assigned yet if storage answers synchronously.
        setTimeout(() => useGameStore.setState({ hydrated: true }), 0);
      },
    },
  ),
);
