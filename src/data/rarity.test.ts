import { colors } from '../theme/tokens';
import { FOIL_REWARD_COLOR, RARITY_COLOR, RARITY_ORDER } from './rarity';

/** WCAG relative luminance of a `#RRGGBB` colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('rarity colours', () => {
  it.each(RARITY_ORDER)('%s: the dark shade is readable on white (3:1)', (rarity) => {
    expect(contrast(RARITY_COLOR[rarity].dark, colors.card)).toBeGreaterThanOrEqual(3);
  });
});

describe("the foil rewards' colour", () => {
  it('has a dark shade readable on white, and white on it (3:1)', () => {
    expect(contrast(FOIL_REWARD_COLOR.dark, colors.card)).toBeGreaterThanOrEqual(3);
  });

  it('is one background everywhere: the City card draws `main` at 40% on white, the rest `light`', () => {
    const at = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
    for (const i of [1, 3, 5]) {
      expect(Math.round(255 * 0.6 + at(FOIL_REWARD_COLOR.main, i) * 0.4)).toBe(at(FOIL_REWARD_COLOR.light, i));
    }
  });
});
