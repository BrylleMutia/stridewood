import {
  INFO_FIELDS,
  MESSAGE_MAX,
  accountRows,
  cleanMessage,
  fontScaleLabel,
  infoRows,
  isReplyEmail,
  phoneName,
  screenLabel,
  toFeedbackInfo,
} from './feedback';
import { stepSensorLabel, syncLabel } from './statusLabels';

// The app's tsconfig has no Node types; Jest runs this in Node from the project root.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('fs') as { readdirSync(path: string): string[]; readFileSync(path: string, encoding: 'utf8'): string };

/** The newest migration that defines a function: it decides what the server accepts. */
function newestWith(text: string): string {
  const dir = 'supabase/migrations';
  const files = fs.readdirSync(dir).sort().map((f) => fs.readFileSync(`${dir}/${f}`, 'utf8'));
  return files.filter((sql) => sql.includes(text)).pop() ?? '';
}

describe('what the server accepts', () => {
  it('has the same info keys, labels, order and lengths', () => {
    const body = newestWith('function private.feedback_info_keys()').split('function private.feedback_info_keys()')[1];
    const server = [...body.split('$$;')[0].matchAll(/\('(\w+)', '([^']+)', (\d+), \d+\)/g)].map(
      ([, key, label, max]) => [key, { label, max: Number(max) }] as const,
    );
    expect(server).toEqual(Object.entries(INFO_FIELDS));
  });

  it('has the same message length', () => {
    expect(newestWith('function public.send_feedback(')).toContain(`char_length(v_message) not between 1 and ${MESSAGE_MAX}`);
  });
});

describe('toFeedbackInfo', () => {
  it('leaves out what is unknown or empty', () => {
    expect(toFeedbackInfo({ app_version: '1.0.0', app_build: null, phone: '  ' })).toEqual({ app_version: '1.0.0' });
  });

  it('makes a value one line', () => {
    expect(toFeedbackInfo({ phone: 'Pixel\r\n10\u2028Pro\u0085' })).toEqual({ phone: 'Pixel 10 Pro' });
  });

  it('shortens by characters, as the server counts, without halving an emoji', () => {
    const { font_scale } = toFeedbackInfo({ font_scale: '🌲'.repeat(30) });
    expect([...(font_scale ?? '')]).toHaveLength(INFO_FIELDS.font_scale.max);
    expect(font_scale).toBe(`${'🌲'.repeat(19)}…`);
  });

  it('makes a crash error one line of at most 500 characters', () => {
    const { error } = toFeedbackInfo({ error: String(new TypeError(`Can't read\n'name' ${'x'.repeat(600)}`)) });
    expect(error).toMatch(/^TypeError: Can't read 'name' x+…$/);
    expect(error).toHaveLength(500);
  });

  it('is shown as it is sent', () => {
    const info = toFeedbackInfo({ sync: 'Connected', os: 'Android 17 (API 37)' });
    expect(infoRows(info)).toEqual([
      { label: 'System', value: 'Android 17 (API 37)' },
      { label: 'Sync', value: 'Connected' },
    ]);
  });
});

describe('accountRows', () => {
  const login = { guest: true, joined: '2026-12-24T23:30:00Z' };

  it('shows what the server adds, with its UTC date', () => {
    expect(accountRows({ playerId: 'abc', login, packs: 12, cities: 2 }).map((r) => r.value)).toEqual([
      'abc',
      'Guest',
      '24 Dec 2026',
      '12',
      '2',
    ]);
    expect(accountRows({ playerId: 'abc', login: { ...login, guest: false }, packs: 0, cities: 1 })[1].value).toBe('Email');
  });

  it('never guesses before the first connection', () => {
    const values = accountRows({ playerId: null, login: null, packs: 0, cities: 0 }).map((r) => r.value);
    expect(new Set(values)).toEqual(new Set(['Added by our server']));
  });

  it('never shows steps, streak or level', () => {
    const labels = [...Object.values(INFO_FIELDS), ...accountRows({ playerId: 'a', login, packs: 1, cities: 1 })];
    // "Step sensor" is its status, not a count.
    expect(labels.map((r) => r.label).filter((l) => /step|streak|level/i.test(l))).toEqual(['Step sensor']);
  });
});

describe('isReplyEmail', () => {
  it.each(['me@example.com', ' me+game@mail.example.co ', 'x@y.z'])('accepts %s', (v) => {
    expect(isReplyEmail(v)).toBe(true);
  });
  it.each(['', 'me', 'me@example', 'me@example.', 'a b@example.com', 'a,b@example.com', '<me@example.com>', 'me@@example.com'])(
    'refuses "%s"',
    (v) => {
      expect(isReplyEmail(v)).toBe(false);
    },
  );
  it('refuses more than 254 characters', () => {
    expect(isReplyEmail(`${'a'.repeat(242)}@example.com`)).toBe(true);
    expect(isReplyEmail(`${'a'.repeat(243)}@example.com`)).toBe(false);
  });
});

it('trims a message and drops half an emoji, which the database refuses', () => {
  expect(cleanMessage('  Hi 🌲\ud83c \n')).toBe('Hi 🌲');
  expect(cleanMessage(' \n\t ')).toBe('');
});

it('names the phone, screen and font size', () => {
  expect(phoneName('Google', 'Pixel 10 Pro')).toBe('Google Pixel 10 Pro');
  expect(phoneName('HUAWEI', 'HUAWEI P30')).toBe('HUAWEI P30');
  expect(screenLabel(411.4286, 914.2857, 2.625)).toBe('411 × 914 dp, 2.63x');
  expect(fontScaleLabel(1.2999999)).toBe('1.3x');
});

it('says the sync and sensor status', () => {
  expect(syncLabel('online', 0)).toBe('Connected');
  expect(syncLabel('offline', 1)).toBe('Offline · 1 change to sync');
  expect(syncLabel('online', 2)).toBe('Connected · 2 changes to sync');
  expect(stepSensorLabel('live', false)).toBe('Connected');
  expect(stepSensorLabel('live', true)).toBe('Only while open');
  expect(stepSensorLabel('checking', true)).toBe('Checking…');
  expect(stepSensorLabel('unavailable', true)).toBe('Off in phone settings');
  expect(stepSensorLabel('unavailable', false)).toBe('Not available');
});
