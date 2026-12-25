// Whose token goes out with deleteGuest (#266). Runs the real supabase-js against a fake
// network: a request that carried the stored login's token would be about the account the
// player just signed in to, not the guest it replaced.

import { deleteGuest } from '../state/backend';
import { supabase } from './supabase';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const realFetch = globalThis.fetch;
let network: jest.Mock;

beforeEach(async () => {
  network = jest.fn(async () => new Response(null, { status: 204 }));
  globalThis.fetch = network;
  jest.spyOn(supabase.auth, 'getSession').mockResolvedValue({
    data: { session: { access_token: 'account-token' } },
    error: null,
  } as unknown as Awaited<ReturnType<typeof supabase.auth.getSession>>);
});
afterEach(() => {
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});

const sent = (call: number) => ({
  url: String(network.mock.calls[call][0]),
  authorization: new Headers(network.mock.calls[call][1].headers).get('Authorization'),
});

it('deletes the guest with its own token while the account is signed in', async () => {
  await deleteGuest('guest-token');

  expect(network).toHaveBeenCalledTimes(1);
  expect(sent(0).url).toMatch(/\/rpc\/delete_guest_account$/);
  expect(sent(0).authorization).toBe('Bearer guest-token');

  // The login on this phone is untouched: every other call is still the account's.
  await supabase.rpc('get_my_stats');
  expect(sent(1).authorization).toBe('Bearer account-token');
});

it("never falls back to the account's token when the guest's is empty", async () => {
  await deleteGuest('');

  expect(sent(0).authorization ?? '').not.toContain('account-token');
  expect(supabase.auth.getSession).not.toHaveBeenCalled();
});

it('reports a failed delete, and an account the server refuses to delete', async () => {
  network.mockRejectedValueOnce(new TypeError('Network request failed'));
  await expect(deleteGuest('guest-token')).rejects.toMatchObject({ reason: 'offline' });

  network.mockResolvedValueOnce(
    new Response(JSON.stringify({ code: 'P0001', message: 'not_guest', details: null, hint: null }), { status: 400 }),
  );
  await expect(deleteGuest('guest-token')).rejects.toMatchObject({ reason: 'not_guest' });
});
