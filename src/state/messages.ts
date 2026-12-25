import type { BackendReason } from './backend';
import type { DeleteAccountResult, PackFailure, PurchaseFailure } from './useGameStore';

const UNCONFIRMED = 'We couldn’t confirm the purchase. Check your Wood before you try again.';

/** Player-facing explanation for a failed pack purchase. */
const BUY_ERRORS: Partial<Record<PackFailure, string>> = {
  offline: 'Can’t reach the shop. Check your connection and try again.',
  anonymous_disabled: 'The shop is closed right now. Try again later.',
  not_configured: 'The shop is closed right now. Try again later.',
  insufficient_wood: 'Not enough Wood yet: keep walking!',
  set_not_available: 'This set is not available right now.',
  delivered_late: 'Your pack went through. Its cards are already in your collection.',
  unconfirmed: UNCONFIRMED,
};

/** The fallback can promise the Wood is safe: `buyPack` checked with the server, or returned `unconfirmed`. */
export const buyErrorMessage = (reason: PackFailure) =>
  BUY_ERRORS[reason] ?? 'Couldn’t buy the pack. Your Wood wasn’t spent, so try again.';

/** Player-facing explanation for a failed city change. */
const CITY_ERRORS: Partial<Record<PurchaseFailure, string>> = {
  offline: 'Can’t reach the server. Check your connection and try again.',
  anonymous_disabled: 'Cities can’t be changed right now. Try again later.',
  not_configured: 'Cities can’t be changed in this build.',
  insufficient_wood: 'Not enough Wood yet: keep walking!',
  city_limit: 'You’ve reached the most cities you can have (10).',
  last_city: 'You need at least one city.',
  city_not_found: 'That city is gone. Your list was refreshed.',
  invalid_name: 'City names are 1 to 24 characters.',
  unconfirmed: UNCONFIRMED,
};

/** `create` can promise the Wood is safe, like a pack: `createCity` checked, or returned `unconfirmed`. */
const CITY_FALLBACK = {
  create: 'We couldn’t build the city. Your Wood wasn’t spent, so try again.',
  rename: 'We couldn’t save the new name. Try again in a moment.',
  remove: 'We couldn’t remove this city. Try again in a moment.',
  clear: 'We couldn’t clear this city. Try again in a moment.',
};

export const cityErrorMessage = (action: keyof typeof CITY_FALLBACK, reason: PurchaseFailure) =>
  CITY_ERRORS[reason] ?? CITY_FALLBACK[action];

/** Player-facing explanation for a strip of land that wasn't bought. */
const EXPAND_ERRORS: Partial<Record<PurchaseFailure, string>> = {
  offline: 'Connect to the internet to expand.',
  anonymous_disabled: 'Land can’t be bought right now. Try again later.',
  not_configured: 'Land can’t be bought in this build.',
  insufficient_wood: 'Not enough Wood yet: keep walking!',
  max_size: 'That side is already as big as it gets. Your city was refreshed.',
  city_not_found: 'That city is gone. Your list was refreshed.',
  unconfirmed: UNCONFIRMED,
};

/** The fallback can promise the Wood is safe: `expandCity` checked, or returned `unconfirmed`. */
export const expandErrorMessage = (reason: PurchaseFailure) =>
  EXPAND_ERRORS[reason] ?? 'Couldn’t buy the land. Your Wood wasn’t spent, so try again.';

const CARDS_CHANGED = 'Your cards changed in the meantime. They’re up to date now, so pick again.';

/** Player-facing explanation for spare cards that weren't recycled. */
const RECYCLE_ERRORS: Partial<Record<PurchaseFailure, string>> = {
  offline: 'Connect to the internet to recycle cards.',
  anonymous_disabled: 'Cards can’t be recycled right now. Try again later.',
  not_configured: 'Cards can’t be recycled in this build.',
  stale_inventory: CARDS_CHANGED,
  none_available: CARDS_CHANGED,
  unconfirmed: 'We couldn’t confirm it. Check your cards and Wood before you try again.',
};

/** The fallback can promise the cards are safe: `recycleCards` checked, or returned `unconfirmed`. */
export const recycleErrorMessage = (reason: PurchaseFailure) =>
  RECYCLE_ERRORS[reason] ?? 'Couldn’t recycle your cards. Nothing was recycled, so try again.';

/** Player-facing explanation for a failed step of saving or signing in with an email. */
const ACCOUNT_ERRORS: Partial<Record<BackendReason, string>> = {
  offline: 'Can’t reach the server. Check your connection and try again.',
  not_configured: 'Saving progress isn’t available in this build.',
  anonymous_disabled: 'Saving progress isn’t available right now.',
  email_invalid: 'That doesn’t look like an email address.',
  email_taken: 'This email already has an account.',
  too_many_emails: 'Too many emails sent. Wait a while and try again.',
  code_invalid: 'That code didn’t work. Check it, or send a new one.',
  no_account: 'No account uses this email yet. Check the spelling and try again.',
};

const ACCOUNT_FALLBACK = {
  send: 'Couldn’t send the code. Try again in a moment.',
  check: 'Couldn’t check the code. Try again, or send a new one.',
};

/** Player-facing explanation for feedback that wasn't sent. The form keeps the text. */
const FEEDBACK_ERRORS: Partial<Record<BackendReason, string>> = {
  offline: 'Can’t reach the server. Check your connection and try again. Your text stays here.',
  not_configured: 'Feedback can’t be sent from this build.',
  anonymous_disabled: 'Feedback can’t be sent right now. Try again later.',
  too_many: 'You’ve sent 5 messages in 24 hours, the most we can take. Try again tomorrow.',
  bad_email: 'That email address doesn’t work. Check it, or leave it empty.',
  profile_missing: 'This account was deleted. Close the app and open it again to start over.',
};

export const feedbackErrorMessage = (reason: BackendReason) =>
  FEEDBACK_ERRORS[reason] ?? 'Couldn’t send your message. Your text is still here, so try again in a moment.';

const NOT_DELETED = 'Your account wasn’t deleted';

/** Player-facing explanation for an account that wasn't deleted, or may not have been. */
export const DELETE_ACCOUNT_ERRORS: Record<Exclude<DeleteAccountResult, 'ok'>, { title: string; description: string }> = {
  offline: { title: NOT_DELETED, description: 'Connect to the internet and try again.' },
  failed: { title: NOT_DELETED, description: 'Something went wrong. Try again in a moment.' },
  unconfirmed: {
    title: 'We couldn’t confirm it',
    description: 'Your account may already be deleted. Check your connection and try again.',
  },
};

export const accountErrorMessage = (action: keyof typeof ACCOUNT_FALLBACK, reason: BackendReason) =>
  ACCOUNT_ERRORS[reason] ?? ACCOUNT_FALLBACK[action];
