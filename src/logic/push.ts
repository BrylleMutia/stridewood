import type { PermissionStatus } from '../lib/notify';

/**
 * Push registration rules (#16), pure so they can be tested. The phone's Expo push
 * token goes to the server (`register_push_token`) with a `news` flag; the server
 * later sends news only to rows with `news` on (#17).
 */

/** What the server has (or should have) for this phone and account. */
export interface PushSent {
  token: string;
  news: boolean;
}

/** Same bound as the server column. */
export const PUSH_TOKEN_MAX = 200;

/**
 * What the phone's permission means for the token (#268), decided before Expo is asked
 * for one. Read again on every connect, so a change in the phone's settings takes effect.
 * - 'register': allowed.
 * - 'remove': refused or not asked yet, so no token is requested and none stays on the server.
 * - 'wait': the check itself failed, which isn't a refusal. Removing could stop news the
 *   player wants and registering could go against a refusal, so the next connect decides.
 */
export type PushStep = 'register' | 'remove' | 'wait';

export function pushStep(permission: PermissionStatus): PushStep {
  if (permission === 'unavailable') return 'wait';
  return permission === 'granted' ? 'register' : 'remove';
}

/** The server doesn't have this yet (never registered for this account, new token or changed choice). */
export function pushPending(sent: PushSent | null, wanted: PushSent): boolean {
  return !sent || sent.token !== wanted.token || sent.news !== wanted.news;
}

/**
 * The News & updates switch:
 * - 'unsupported': Expo Go (or a phone without notifications): push needs the app build.
 * - 'on': wanted and allowed.
 * - 'blocked': wanted, but the phone says no (only its settings can fix it).
 * - 'off': switched off, or not allowed yet (it's on by default once permission is granted).
 */
export type NewsState = 'on' | 'off' | 'blocked' | 'unsupported';

export function newsState(supported: boolean, pushNews: boolean, permission: PermissionStatus | null): NewsState {
  if (!supported || permission === 'unavailable') return 'unsupported';
  if (!pushNews) return 'off';
  if (permission === 'granted') return 'on';
  return permission === 'denied' ? 'blocked' : 'off';
}

/** Cache sanitizer: a well-formed `PushSent`, or null (the next connect registers again). */
export function sanitizePushSent(v: unknown): PushSent | null {
  if (typeof v !== 'object' || v === null) return null;
  const { token, news } = v as Record<string, unknown>;
  if (typeof token !== 'string' || token.length < 1 || token.length > PUSH_TOKEN_MAX) return null;
  if (typeof news !== 'boolean') return null;
  return { token, news };
}
