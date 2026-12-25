import { StepButton } from './StepButton';

// Tap loads Reanimated's native side, which Jest doesn't have. Only the props it's given matter here.
jest.mock('./Tap', () => ({ Tap: () => null }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const resolveConfig = require('tailwindcss/resolveConfig') as (config: unknown) => {
  theme: { spacing: Record<string, string> };
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { spacing } = resolveConfig(require('../../../tailwind.config.js')).theme;

/** NativeWind's default, kept in #262. Tailwind's documented sizes count 16. */
const REM = 14;

/** What a `w-*` or `h-*` class draws, in dp. */
function drawn(className: string, side: 'w' | 'h') {
  const key = new RegExp(`(?:^| )${side}-(\\S+)`).exec(className)?.[1] ?? '';
  const rem = /^([\d.]+)rem$/.exec(spacing[key] ?? '');
  if (!rem) throw new Error(`No rem size for ${side}-${key} in "${className}"`);
  return Number(rem[1]) * REM;
}

it.each(['w', 'h'] as const)('takes taps in at least 44 dp (%s), counted in real dp (#298)', (side) => {
  const { className, hitSlop } = StepButton({ icon: 'plus', label: 'More', onPress: () => {}, testID: 'plus' }).props;
  expect(drawn(className, side)).toBe(38.5);
  expect(drawn(className, side) + 2 * hitSlop).toBeGreaterThanOrEqual(44);
});
