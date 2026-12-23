/**
 * The misty pine forest of the first-open screen (OpeningScene.tsx): where the
 * trees stand and how the scene moves, as pure functions.
 *
 * Everything is in **scene units**: the ground is at `GROUND`, y grows
 * downwards, and a phone is about 210 units wide. The component scales the
 * scene up and pins its bottom to the screen's, so a wider screen shows more
 * forest instead of bigger trees.
 */

/** Bottom edge of the scene. */
export const GROUND = 440;
/** Scene units across a typical phone. */
export const SCENE_W = 210;

export interface PineLayer {
  /** Average height of the ridge the trees stand on. */
  y: number;
  /** Units between trees; 0 = only the big ones at the screen's edges. */
  gap: number;
  /** Shortest and tallest tree. */
  height: readonly [number, number];
  /** Half the width of an average tree. */
  half: number;
  /** Slow sideways drift. */
  sway: number;
}

/** Back to front. The front one frames the scene with a few tall trees at each edge. */
export const LAYERS: readonly PineLayer[] = [
  { y: 306, gap: 13.2, height: [34, 62], half: 8, sway: 1 },
  { y: 334, gap: 17.9, height: [48, 82], half: 11, sway: 2 },
  { y: 366, gap: 25, height: [58, 100], half: 15, sway: 3 },
  { y: 402, gap: 0, height: [82, 200], half: 0, sway: 4 },
];
const FRONT = LAYERS.length - 1;
/** The layer whose trees shrink towards the middle, so the scene opens up under the name. */
const CLEARING = 2;

/** Distance from the screen's edge, height and half width of each front tree. */
const EDGE_TREES: readonly (readonly [number, number, number])[] = [
  [-5, 204, 32],
  [21, 148, 25],
  [44, 88, 17],
];
/** The right side is a little different, so the frame doesn't look mirrored. */
const RIGHT_NUDGE = 6;

/** How far paths run past the screen, so the sway never shows an end. */
const BLEED = 40;
const RIDGE_AMP = 5;

/** The ridge line of a layer at `x`: two slow waves, different for each layer. */
export function ridgeY(layer: number, x: number): number {
  const phase = layer * 1.9;
  return LAYERS[layer].y + RIDGE_AMP * (Math.sin(x * 0.03 + phase) + 0.45 * Math.sin(x * 0.069 + phase * 1.7));
}

export interface Pine {
  x: number;
  h: number;
  half: number;
}

/** The trees of one layer for a scene `width` units wide. The same every time. */
export function pines(layer: number, width: number): Pine[] {
  const { gap, height, half } = LAYERS[layer];
  if (layer === FRONT) {
    return [
      ...EDGE_TREES.map(([d, h, w]) => ({ x: d, h, half: w })),
      ...EDGE_TREES.map(([d, h, w]) => ({ x: width - d, h: h + RIGHT_NUDGE, half: w })),
    ];
  }
  const random = seeded(layer + 1);
  const out: Pine[] = [];
  for (let x = -20; x <= width + 20; x += gap) {
    const at = x + (random() - 0.5) * 9;
    const middle = Math.abs(at - width / 2) / (width * 0.45);
    const shrink = layer === CLEARING ? Math.min(1, 0.42 + middle) : 1;
    const h = (height[0] + random() * (height[1] - height[0])) * shrink;
    out.push({ x: at, h, half: half * (0.75 + (0.4 * h) / height[1]) });
  }
  return out;
}

/** One layer as an SVG path: its trees plus the ground under them, so it costs one draw call. */
export function layerPath(layer: number, width: number): string {
  return pines(layer, width).map((p) => pinePath(p, pineBase(layer, p))).join('') + groundPath(layer, width);
}

const TIERS = 5;
/** How far the underside of a skirt is drawn up, as a share of the tree's height. */
const TUCK = 0.035;

/** Where a tree's lowest branches are: in the ground, deep enough that no sky shows under the tuck. */
export function pineBase(layer: number, { x, h }: Pine): number {
  return ridgeY(layer, x) + 5 + h * TUCK;
}

/** A pine: five skirts of branches, each wider than the one above. */
function pinePath({ x, h, half }: Pine, base: number): string {
  const top = base - h;
  const right: string[] = [];
  const left: string[] = [];
  for (let i = 1; i <= TIERS; i++) {
    const y = top + (h * i) / TIERS;
    const w = half * (0.25 + (0.75 * i) / TIERS);
    const tuck = y - h * TUCK;
    right.push(point(x + w, y), point(x + w / 2, tuck));
    left.unshift(point(x - w / 2, tuck), point(x - w, y));
  }
  return `M${point(x, top)} L${[...right, ...left].join(' L')} Z `;
}

function groundPath(layer: number, width: number): string {
  const points: string[] = [];
  for (let x = -BLEED; x <= width + BLEED; x += 5) points.push(point(x, ridgeY(layer, x)));
  // Far below the scene's bottom: the rise and tall navigation bars need the extra ground.
  const deep = GROUND + 200;
  return `M${points.join(' L')} L${point(width + BLEED, deep)} L${point(-BLEED, deep)} Z`;
}

const point = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;

function seeded(seed: number): () => number {
  let s = seed * 4242;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

// ── Motion ──────────────────────────────────────────────────────────────────
// `t` is seconds since the scene started.

/** A time by which everything has arrived: the still picture for reduced motion. */
export const SETTLED = 6;

/** 0 → 1 with an ease-out, starting at `delay` and taking `length` seconds. */
export function arrive(t: number, delay: number, length: number): number {
  'worklet';
  const p = Math.min(1, Math.max(0, (t - delay) / length));
  return 1 - (1 - p) ** 3;
}

/**
 * How far below its place a layer still is. Front layers start first and come from deeper.
 * At 0 every treetop is below the screen, also when the scene is raised by `lift`.
 */
export function layerDrop(layer: number, t: number, lift = 0): number {
  'worklet';
  return (1 - arrive(t, 0.1 + (3 - layer) * 0.1, 1.1)) * (205 + layer * 45 + lift);
}

export function layerSway(layer: number, sway: number, t: number): number {
  'worklet';
  return Math.sin(t * 0.3 + layer * 0.6) * sway;
}

/** The name's move from the launch splash's place and size (0) to its own (1). */
export function nameMove(t: number): number {
  'worklet';
  return arrive(t, 0.35, 0.8);
}

/** The hint fades in once the ground is up, then breathes a little. */
export function hintOpacity(t: number): number {
  'worklet';
  return arrive(t, 1.3, 0.5) * (0.88 + 0.12 * Math.sin(t * 2.2));
}

/** Room a bird needs past each edge, so it leaves and comes back unseen. */
const OFFSCREEN = 40;

export function birdAt(i: number, t: number, width: number): { x: number; y: number; wing: number } {
  'worklet';
  return {
    x: ((t * 11 + i * 13) % (width + OFFSCREEN * 2)) - OFFSCREEN,
    y: 112 + i * 7 + 4 * Math.sin(t * 0.7 + i),
    wing: 2.6 * Math.sin(t * 7 + i * 1.3),
  };
}

export interface Light {
  x: number;
  from: number;
  phase: number;
  speed: number;
  r: number;
}

/** Lights rise from here… */
const LIGHT_LOW = 400;
/** …this far, then start again. */
const LIGHT_RISE = 170;

export function makeLights(count: number, width: number): Light[] {
  const random = seeded(9);
  return Array.from({ length: count }, () => ({
    x: 20 + random() * (width - 40),
    from: random() * LIGHT_RISE,
    phase: random() * 6,
    speed: 5 + random() * 7,
    r: 1 + random() * 1.5,
  }));
}

/** A light's place and radius. It shrinks to nothing at both ends, so starting again never shows. */
export function lightAt(l: Light, t: number): { x: number; y: number; r: number } {
  'worklet';
  const risen = (l.from + t * l.speed) % LIGHT_RISE;
  const ends = Math.min(1, risen / 20, (LIGHT_RISE - risen) / 40);
  const twinkle = 0.6 + 0.4 * Math.sin(t * 2 + l.phase);
  return {
    x: l.x + 7 * Math.sin(t * 0.6 + l.phase),
    y: LIGHT_LOW - risen,
    r: l.r * ends * twinkle * arrive(t, 1.2, 0.8),
  };
}
