// What happens to the login stored on the phone when it can't be renewed (#216).
// Runs the real auth-js against a fake server: how it reports a failed renewal, and
// whether it keeps the login, is exactly what ensureSession depends on.

import { AuthClient } from '@supabase/supabase-js';

import { supabase } from '../lib/supabase';
import { ensureSession, getAccountEmail } from './backend';

jest.mock('../lib/supabase', () => ({ backendConfigured: true, supabase: { auth: null } }));

const KEY = 'login';
const HOUR = 3600;
const now = () => Math.floor(Date.now() / 1000);

const session = (id: string, expiresAt: number, email?: string) => {
  const part = (o: object) => btoa(JSON.stringify(o)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  return {
    access_token: `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: id, exp: expiresAt })}.c2ln`,
    refresh_token: `refresh-${id}`,
    token_type: 'bearer',
    expires_in: HOUR,
    expires_at: expiresAt,
    user: { id, email, aud: 'authenticated', is_anonymous: !email },
  };
};

const answer = (status: number, body: object) =>
  ({ ok: status < 400, status, headers: new Headers(), json: async () => body }) as Response;
const noNetwork = () => {
  throw new TypeError('Network request failed');
};

let storage: Map<string, string>;
let renew: () => Response;
let signUp: jest.Mock<Response, []>;

const store = (s: object) => storage.set(KEY, JSON.stringify(s));
const storedId = () => (storage.has(KEY) ? JSON.parse(storage.get(KEY)!).user.id : null);

/** Runs a call to its end, skipping the ~25 s auth-js spends retrying a renewal. */
const settle = async <T>(call: Promise<T>) => {
  const done = call.then(
    (value) => ({ value }),
    (error: { reason?: string }) => ({ reason: error.reason }),
  );
  await jest.advanceTimersByTimeAsync(60_000);
  return done;
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'error').mockImplementation(() => {}); // auth-js logs every failed request
  storage = new Map();
  renew = noNetwork;
  signUp = jest.fn(() => answer(200, session('new-guest', now() + HOUR)));
  (supabase as { auth: unknown }).auth = new AuthClient({
    url: 'http://fake',
    storageKey: KEY,
    autoRefreshToken: false,
    persistSession: true,
    detectSessionInUrl: false,
    storage: {
      getItem: async (k) => storage.get(k) ?? null,
      setItem: async (k, v) => void storage.set(k, v),
      removeItem: async (k) => void storage.delete(k),
    },
    fetch: async (url) => (String(url).includes('/token') ? renew() : signUp()),
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('signs in a guest on a first launch', async () => {
  expect(await settle(ensureSession())).toEqual({ value: 'new-guest' });
  expect(storedId()).toBe('new-guest');
});

it('keeps a login that still works', async () => {
  store(session('player', now() + HOUR));
  expect(await settle(ensureSession())).toEqual({ value: 'player' });
  expect(signUp).not.toHaveBeenCalled();
});

it('renews an expired login', async () => {
  store(session('player', now() - HOUR));
  renew = () => answer(200, session('player', now() + HOUR));
  expect(await settle(ensureSession())).toEqual({ value: 'player' });
  expect(signUp).not.toHaveBeenCalled();
});

it.each([
  ['there is no network', noNetwork],
  ['the server answers 500', () => answer(500, { message: 'boom' })],
  ['the server answers 503', () => answer(503, {})],
])('keeps an expired login when %s, even if a guest could sign in', async (_name, response) => {
  store(session('player', now() - HOUR));
  renew = response;

  expect(await settle(ensureSession())).toEqual({ reason: 'offline' });
  expect(signUp).not.toHaveBeenCalled();
  expect(storedId()).toBe('player');

  // Back online: the same player, not a new guest.
  renew = () => answer(200, session('player', now() + HOUR));
  await jest.advanceTimersByTimeAsync(5 * 60_000);
  expect(await settle(ensureSession())).toEqual({ value: 'player' });
});

it('signs in a new guest once the server refuses the login', async () => {
  store(session('player', now() - HOUR));
  renew = () => answer(400, { code: 'refresh_token_not_found', message: 'Invalid Refresh Token' });
  expect(await settle(ensureSession())).toEqual({ value: 'new-guest' });
  expect(storedId()).toBe('new-guest');
});

it("doesn't call an email account a guest when its login can't be checked", async () => {
  store(session('player', now() + HOUR, 'bry@example.com'));
  expect(await settle(getAccountEmail())).toEqual({ value: 'bry@example.com' });

  store(session('player', now() - HOUR, 'bry@example.com'));
  expect(await settle(getAccountEmail())).toEqual({ reason: 'offline' });
});
