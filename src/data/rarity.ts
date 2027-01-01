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

/** Independent chance, on top of rarity, that a card is a foil. Must match `game_config.foil_chance`. */
export const FOIL_CHANCE = 0.2;

/**
 * Wood a foil card pays when it's pulled. Must match `rarities.foil_wood`. For
 * display only: the server pays it, and its balance already includes it.
 */
export const FOIL_WOOD: Record<Rarity, number> = {
  common: 10,
  uncommon: 20,
  rare: 40,
  epic: 100,
  legendary: 250,
};

/** Wood paid once per set for owning every foil in it. Must match `game_config.foil_set_wood`; display only. */
export const FOIL_SET_WOOD = 1000;

/**
 * Wood paid for each spare card a player recycles. Must match `rarities.recycle_wood`.
 * For display only: the server pays it, and its balance already includes it.
 */
export const RECYCLE_WOOD: Record<Rarity, number> = {
  common: 2,
  uncommon: 5,
  rare: 10,
  epic: 30,
  legendary: 75,
};

export const CARDS_PER_PACK = 5;

export const RARITY_LABEL: Record<Rarity, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
};

export interface Shades {
  main: string;
  dark: string;
  light: string;
}

const shades = (c: { DEFAULT: string; dark: string; light: string }): Shades => ({ main: c.DEFAULT, dark: c.dark, light: c.light });

/**
 * Each rarity's shades, from `tokens.json`. For an item's colour use `itemColor`: foil rewards
 * have their own. `main` is for art, fills and glitter; `dark` is the only one
 * readable on white (dots, text), at 3:1 or more; `light` is for tints. See DESIGN.md → Colour.
 */
export const RARITY_COLOR: Record<Rarity, Shades> = {
  common: shades(colors.rarity.common),
  uncommon: shades(colors.rarity.uncommon),
  rare: shades(colors.rarity.rare),
  epic: shades(colors.rarity.epic),
  legendary: shades(colors.rarity.legendary),
};

/** A set's foil reward in the same shades: a legendary by rarity, but no pack holds it. */
export const FOIL_REWARD_COLOR: Shades = shades(colors.foilReward);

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
