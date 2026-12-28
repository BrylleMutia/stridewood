import { supabase } from '../lib/supabase';
import { fetchState, sendFeedback, toBackendError } from './backend';
import {
  accountErrorMessage,
  buyErrorMessage,
  cityErrorMessage,
  DELETE_ACCOUNT_ERRORS,
  expandErrorMessage,
  feedbackErrorMessage,
  recycleErrorMessage,
} from './messages';
import type { PurchaseFailure } from './useGameStore';

// The Supabase client isn't needed to test the error mapping.
jest.mock('../lib/supabase', () => ({ backendConfigured: true, supabase: { rpc: jest.fn() } }));

const authError = (code: string, message = '') => ({ name: 'AuthApiError', code, message, status: 400 });

describe('toBackendError (game RPCs)', () => {
  it("maps reset_progress's refusal of an email account to not_guest (#132)", () => {
    // What PostgREST sends for `raise exception 'not_guest'`.
    expect(toBackendError({ code: 'P0001', message: 'not_guest', details: null, hint: null }).reason).toBe('not_guest');
  });

  it("knows sync_steps' refusal of a day outside its week (#359)", () => {
    expect(toBackendError({ code: 'P0001', message: 'day_out_of_range' }).reason).toBe('day_out_of_range');
  });
});

describe('toBackendError (email sign-up)', () => {
  it('maps Supabase Auth error codes to reasons the UI explains', () => {
    expect(toBackendError(authError('email_exists')).reason).toBe('email_taken');
    expect(toBackendError(authError('email_address_invalid')).reason).toBe('email_invalid');
    expect(toBackendError(authError('over_email_send_rate_limit')).reason).toBe('too_many_emails');
    expect(toBackendError(authError('otp_expired', 'Token has expired or is invalid')).reason).toBe('code_invalid');
  });

  it('treats network failures as offline and anything else as unknown', () => {
    expect(toBackendError(new TypeError('Network request failed')).reason).toBe('offline');
    expect(toBackendError(authError('unexpected_failure')).reason).toBe('unknown');
  });

  it('maps a sign-in to an email without an account to no_account', () => {
    expect(toBackendError(authError('otp_disabled', 'Signups not allowed for otp')).reason).toBe('no_account');
    expect(toBackendError({ message: 'Signups not allowed for otp' }).reason).toBe('no_account');
  });

  it('has a player-facing message for every sign-up and sign-in reason', () => {
    for (const r of ['email_taken', 'email_invalid', 'too_many_emails', 'code_invalid', 'no_account', 'offline'] as const) {
      expect(accountErrorMessage('send', r)).not.toBe(accountErrorMessage('send', 'unknown'));
    }
  });
});

describe('feedback', () => {
  const rpc = supabase.rpc as unknown as jest.Mock;
  const feedback = { kind: 'idea', message: 'Hi', info: { os: 'Android 17' } } as const;

  it('sends the reply address only when there is one', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await sendFeedback({ ...feedback, replyEmail: '' });
    expect(rpc).toHaveBeenLastCalledWith('send_feedback', { p_kind: 'idea', p_message: 'Hi', p_info: { os: 'Android 17' } });
    await sendFeedback({ ...feedback, replyEmail: 'me@example.com' });
    expect(rpc).toHaveBeenLastCalledWith('send_feedback', expect.objectContaining({ p_reply_email: 'me@example.com' }));
  });

  it("maps the server's refusals, without mixing up the two kinds of too many", () => {
    for (const r of ['bad_kind', 'bad_message', 'bad_email', 'bad_info', 'too_many'] as const) {
      expect(toBackendError({ code: 'P0001', message: r }).reason).toBe(r);
    }
    expect(toBackendError(authError('over_email_send_rate_limit')).reason).toBe('too_many_emails');
  });

  it('says what to do for every refusal the player can do something about', () => {
    for (const r of ['offline', 'too_many', 'bad_email', 'profile_missing'] as const) {
      expect(feedbackErrorMessage(r)).not.toBe(feedbackErrorMessage('unknown'));
    }
  });
});

describe('toBackendError (city land)', () => {
  const pgError = (message: string) => ({ code: 'P0001', message });

  it('maps expand_city errors to reasons', () => {
    expect(toBackendError(pgError('max_size')).reason).toBe('max_size');
    expect(toBackendError(pgError('bad_side')).reason).toBe('bad_side');
    expect(toBackendError(pgError('insufficient_wood')).reason).toBe('insufficient_wood');
  });

  it('explains every way buying land can fail', () => {
    for (const r of ['offline', 'insufficient_wood', 'max_size', 'city_not_found'] as const) {
      expect(expandErrorMessage(r)).not.toBe(expandErrorMessage('unknown'));
    }
    expect(expandErrorMessage('offline')).toBe('Connect to the internet to expand.');
  });
});

describe('a deleted account (#213)', () => {
  const rpc = supabase.rpc as unknown as jest.Mock;

  it('reads a state without a profile, or a game function that finds none, as profile_missing', async () => {
    rpc.mockResolvedValueOnce({ data: { profile: null, steps: {}, inventory: {}, city: [] }, error: null });
    await expect(fetchState()).rejects.toMatchObject({ reason: 'profile_missing' });
    expect(toBackendError({ code: 'P0001', message: 'profile_missing' }).reason).toBe('profile_missing');
  });

  it("doesn't mistake a lost connection for a deleted account", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: new TypeError('Network request failed') });
    await expect(fetchState()).rejects.toMatchObject({ reason: 'offline' });
  });

  it("says the account wasn't deleted only when that's known", () => {
    expect(DELETE_ACCOUNT_ERRORS.offline.title).toContain('wasn’t deleted');
    expect(DELETE_ACCOUNT_ERRORS.failed.title).toContain('wasn’t deleted');
    expect(DELETE_ACCOUNT_ERRORS.unconfirmed.title).not.toContain('wasn’t deleted');
  });
});

describe('recycling errors', () => {
  it('maps recycle_cards errors to reasons', () => {
    for (const r of ['bad_items', 'stale_inventory', 'none_available'] as const) {
      expect(toBackendError({ code: 'P0001', message: r }).reason).toBe(r);
    }
  });

  it('says nothing was recycled only when the server could be asked', () => {
    expect(recycleErrorMessage('unknown')).toContain('Nothing was recycled');
    expect(recycleErrorMessage('unconfirmed')).not.toContain('Nothing was recycled');
    expect(recycleErrorMessage('unconfirmed')).toContain('Check your cards');
    expect(recycleErrorMessage('stale_inventory')).toContain('pick again');
    expect(recycleErrorMessage('offline')).toBe('Connect to the internet to recycle cards.');
  });
});

describe('error messages without a known reason', () => {
  it('name what failed and what to do next', () => {
    const all = [
      buyErrorMessage('unknown'),
      expandErrorMessage('unknown'),
      recycleErrorMessage('unknown'),
      ...(['create', 'rename', 'remove', 'clear'] as const).map((a) => cityErrorMessage(a, 'unknown')),
      ...(['send', 'check'] as const).map((a) => accountErrorMessage(a, 'unknown')),
    ];
    expect(new Set(all).size).toBe(all.length);
    for (const text of all) {
      expect(text).toMatch(/couldn’t/i);
      expect(text).toMatch(/try again/i);
    }
  });

  it('promise the Wood is safe only when the server could be asked', () => {
    for (const message of [buyErrorMessage, expandErrorMessage, (r: PurchaseFailure) => cityErrorMessage('create', r)]) {
      expect(message('unknown')).toContain('Your Wood wasn’t spent');
      expect(message('unconfirmed')).toContain('Check your Wood');
    }
  });
});
