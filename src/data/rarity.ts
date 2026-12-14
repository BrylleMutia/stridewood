import { colors } from '../theme/tokens';

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

/** Lowest → highest. Index in this array is the rarity "tier". */
export const RARITY_ORDER: readonly Rarity[] = [
  'common',
  'uncommon',
  'rare',
  'epic',
  'legendary',
];

/** Per-card roll chances. Must sum to 1. */
export const RARITY_WEIGHTS: Record<Rarity, number> = {
  common: 0.55,
  uncommon: 0.27,
  rare: 0.12,
  epic: 0.04,
  legendary: 0.02,
};

/** Independent chance, on top of rarity, that a card is a foil. */
export const FOIL_CHANCE = 0.1;

export const CARDS_PER_PACK = 5;

export const RARITY_LABEL: Record<Rarity, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
};

const shades = (c: { DEFAULT: string; dark: string; light: string }) => ({ main: c.DEFAULT, dark: c.dark, light: c.light });

/**
 * Each rarity's shades, from `tokens.json`. `main` is for art, fills and glitter; `dark` is the only one
 * readable on white (dots, text), at 3:1 or more; `light` is for tints. See DESIGN.md → Colour.
 */
export const RARITY_COLOR: Record<Rarity, { main: string; dark: string; light: string }> = {
  common: shades(colors.rarity.common),
  uncommon: shades(colors.rarity.uncommon),
  rare: shades(colors.rarity.rare),
  epic: shades(colors.rarity.epic),
  legendary: shades(colors.rarity.legendary),
};

/**
 * How far the pack must be torn (0..1) before glitter of each rarity starts
 * to escape. Rarer colours only show up late in the swipe, which is the tease.
 */
export const GLITTER_THRESHOLD: Record<Rarity, number> = {
  common: 0.03,
  uncommon: 0.2,
  rare: 0.4,
  epic: 0.6,
  legendary: 0.8,
};

export const rarityTier = (r: Rarity): number => RARITY_ORDER.indexOf(r);
