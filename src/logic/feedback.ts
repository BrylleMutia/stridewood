import type { PermissionStatus } from '../lib/notify';

/**
 * Feedback to the owner (#279): what the form accepts and what goes along with a
 * message. The server (`send_feedback`) refuses the whole message for one bad value,
 * so everything is made to fit here first. Never add steps, streak or level: the
 * privacy page promises that only Supabase gets step data.
 */
export type FeedbackKind = 'problem' | 'idea' | 'other';

export const FEEDBACK_KINDS: readonly { id: FeedbackKind; label: string; hint: string }[] = [
  { id: 'problem', label: 'Problem', hint: 'What happened, and what were you doing?' },
  { id: 'idea', label: 'Idea', hint: 'What would you like to see?' },
  { id: 'other', label: 'Something else', hint: 'What’s on your mind?' },
];

/** The server counts characters and a text field counts UTF-16 units, so the field is never the looser one. */
export const MESSAGE_MAX = 2000;
const EMAIL_MAX = 254;

/** What the phone tells about itself, in the order shown. Keys and lengths as in `private.feedback_info_keys()`. */
export const INFO_FIELDS = {
  app_version: { label: 'App version', max: 40 },
  app_build: { label: 'App build', max: 40 },
  os: { label: 'System', max: 60 },
  phone: { label: 'Phone', max: 80 },
  screen: { label: 'Screen', max: 40 },
  font_scale: { label: 'Font size', max: 20 },
  sync: { label: 'Sync', max: 80 },
  step_sensor: { label: 'Step sensor', max: 80 },
  notifications: { label: 'Notifications', max: 40 },
  /** Only from the crash screen (#280). */
  error: { label: 'Error', max: 500 },
} as const;

type InfoKey = keyof typeof INFO_FIELDS;
export type FeedbackInfo = Partial<Record<InfoKey, string>>;
export type InfoRow = { label: string; value: string };

const INFO_KEYS = Object.keys(INFO_FIELDS) as InfoKey[];
const LINE_BREAKS_AND_CONTROLS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g;
/** Half an emoji. With the `u` flag a whole one doesn't match. Postgres can't store it. */
const LONE_SURROGATES = /[\ud800-\udfff]/gu;

function fitValue(value: string, max: number): string {
  const line = value.replace(LINE_BREAKS_AND_CONTROLS, ' ').replace(LONE_SURROGATES, '').trim();
  const chars = [...line];
  return chars.length <= max ? line : `${chars.slice(0, max - 1).join('').trimEnd()}…`;
}

/** Makes every value one line of allowed length; unknown and empty ones are left out. */
export function toFeedbackInfo(raw: Partial<Record<InfoKey, string | null>>): FeedbackInfo {
  const info: FeedbackInfo = {};
  for (const key of INFO_KEYS) {
    const value = fitValue(raw[key] ?? '', INFO_FIELDS[key].max);
    if (value) info[key] = value;
  }
  return info;
}

/** The phone's part of "Sent with your message": exactly what is in `info`. */
export const infoRows = (info: FeedbackInfo): InfoRow[] =>
  INFO_KEYS.flatMap((key) => {
    const value = info[key];
    return value ? [{ label: INFO_FIELDS[key].label, value }] : [];
  });

/** Shown when the phone doesn't know a value the server adds. */
const FROM_SERVER = 'Added by our server';

/**
 * What the server adds to the email by itself. It's shown, never sent. `playerId` is null
 * until the first connection, and `login` while the stored login can't be read.
 */
export function accountRows(a: {
  playerId: string | null;
  login: { guest: boolean; joined: string } | null;
  packs: number;
  cities: number;
}): InfoRow[] {
  const synced = a.playerId !== null;
  return [
    { label: 'Player ID', value: a.playerId ?? FROM_SERVER },
    { label: 'Account', value: a.login ? (a.login.guest ? 'Guest' : 'Email') : FROM_SERVER },
    { label: 'Joined', value: a.login ? joinedLabel(a.login.joined) : FROM_SERVER },
    { label: 'Packs opened', value: synced ? String(a.packs) : FROM_SERVER },
    { label: 'Cities', value: synced ? String(a.cities) : FROM_SERVER },
  ];
}

/** "25 Dec 2026", in UTC like the server's. */
function joinedLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return FROM_SERVER;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** The server's own check: a looser one here would let it refuse the whole message. */
export function isReplyEmail(value: string): boolean {
  const v = value.trim();
  return v.length <= EMAIL_MAX && /^[^\s@<>(),:;"]+@[^\s@<>(),:;"]+\.[^\s@<>(),:;".]+$/.test(v);
}

/** The message as sent. */
export const cleanMessage = (text: string) => text.replace(LONE_SURROGATES, '').trim();

/** "Google Pixel 10 Pro"; some makers already put their name in the model ("HUAWEI P30"). */
export function phoneName(maker: string, model: string): string {
  return model.toLowerCase().startsWith(maker.toLowerCase()) ? model : `${maker} ${model}`;
}

export const screenLabel = (width: number, height: number, scale: number) =>
  `${Math.round(width)} × ${Math.round(height)} dp, ${round2(scale)}x`;

export const fontScaleLabel = (scale: number) => `${round2(scale)}x`;

const round2 = (n: number) => Math.round(n * 100) / 100;

export const NOTIFICATIONS_LABEL: Record<PermissionStatus, string> = {
  granted: 'On',
  denied: 'Off in phone settings',
  undetermined: 'Not asked yet',
  unavailable: 'Not available',
};
