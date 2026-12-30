/**
 * Back-to-front drawing order for the city's objects, which cover rectangles of
 * lots (an L-shaped building is drawn as several rectangles).
 *
 * With 1×1 objects, sorting by x + y was enough. A 3×2 theater breaks that: a
 * lamp post at (4, 0) has a smaller x + y than the theater's front corner but
 * stands in front of its right wall. The exact rule for boxes standing on a
 * grid: A must be drawn before B when A ends where B starts (or earlier) on one
 * axis while their ranges overlap on the other. Boxes that are diagonal to each
 * other never overlap on screen, so they need no rule between them.
 */

export interface Rect {
  /** Lots: x0..x0+w along +x, y0..y0+d along +y. */
  x: number;
  y: number;
  w: number;
  d: number;
}

/** A must be drawn before B (A is behind B). */
export function behind(a: Rect, b: Rect): boolean {
  const overlapY = a.y < b.y + b.d && b.y < a.y + a.d;
  const overlapX = a.x < b.x + b.w && b.x < a.x + a.w;
  return (a.x + a.w <= b.x && overlapY) || (a.y + a.d <= b.y && overlapX);
}

/**
 * Indices of `rects` in drawing order. A topological sort over `behind`, always
 * taking the ready rect with the smallest x + y next, so 1×1-only cities keep
 * their old order. Rects must not overlap each other.
 */
export function depthOrder(rects: readonly Rect[]): number[] {
  const n = rects.length;
  const before: number[][] = Array.from({ length: n }, () => []);
  const waiting = new Array<number>(n).fill(0);
  for (let a = 0; a < n; a++) {
    for (let b = 0; b < n; b++) {
      if (a !== b && behind(rects[a], rects[b])) {
        before[a].push(b);
        waiting[b]++;
      }
    }
  }
  const key = (i: number) => rects[i].x + rects[i].y + rects[i].x / 1000;
  const ready: number[] = [];
  for (let i = 0; i < n; i++) if (waiting[i] === 0) ready.push(i);
  const out: number[] = [];
  const done = new Array<boolean>(n).fill(false);
  while (out.length < n) {
    if (ready.length === 0) {
      // Only possible with overlapping rects (bad data): fall back to x + y.
      const rest = [...Array(n).keys()].filter((i) => !done[i]).sort((a, b) => key(a) - key(b));
      out.push(...rest);
      break;
    }
    let best = 0;
    for (let i = 1; i < ready.length; i++) if (key(ready[i]) < key(ready[best])) best = i;
    const i = ready.splice(best, 1)[0];
    done[i] = true;
    out.push(i);
    for (const j of before[i]) if (--waiting[j] === 0) ready.push(j);
  }
  return out;
}

/** A drawing order with gaps for things that move between the rects. */
export interface LayeredOrder {
  /** What to draw, back to front: rects by index, and the layers as `{ layer }`, counted from 0. */
  steps: (number | { layer: number })[];
  /** Per spot: the layer in which something standing there is behind and in front of the right rects. */
  layerOf: number[];
}

/**
 * `depthOrder` for rects that stand still plus `spots` where something may walk. Spots may
 * overlap each other, but no rect. All rects that are ready go first, then all spots that
 * are, and so on, which gives the fewest layers.
 */
export function layeredOrder(rects: readonly Rect[], spots: readonly Rect[]): LayeredOrder {
  const n = rects.length;
  const all = [...rects, ...spots];
  const before: number[][] = all.map(() => []);
  const waiting = new Array<number>(all.length).fill(0);
  const rule = (a: number, b: number) => {
    if (!behind(all[a], all[b])) return;
    before[a].push(b);
    waiting[b]++;
  };
  for (let a = 0; a < n; a++) {
    for (let b = 0; b < n; b++) if (a !== b) rule(a, b);
    for (let s = n; s < all.length; s++) {
      rule(a, s);
      rule(s, a);
    }
  }

  const steps: LayeredOrder['steps'] = [];
  const layerOf = new Array<number>(spots.length).fill(0);
  const key = (i: number) => all[i].x + all[i].y + all[i].x / 1000;
  let readyRects: number[] = [];
  let readySpots: number[] = [];
  const free = (i: number) => (i < n ? readyRects : readySpots).push(i);
  for (let i = 0; i < all.length; i++) if (waiting[i] === 0) free(i);
  const done = (i: number) => {
    for (const j of before[i]) if (--waiting[j] === 0) free(j);
  };
  let layers = 0;
  let left = all.length;
  while (left > 0) {
    if (readyRects.length === 0 && readySpots.length === 0) {
      // Only possible with overlapping rects (bad data): draw the rest by x + y, under the beavers.
      const drawn = new Set(steps);
      const rest = rects.map((_, i) => i).filter((i) => !drawn.has(i));
      steps.push(...rest.sort((a, b) => key(a) - key(b)), { layer: layers });
      for (let i = n; i < all.length; i++) if (waiting[i] > 0) layerOf[i - n] = layers;
      break;
    }
    while (readyRects.length > 0) {
      const group = readyRects.sort((a, b) => key(a) - key(b));
      readyRects = [];
      steps.push(...group);
      left -= group.length;
      group.forEach(done);
    }
    if (readySpots.length > 0) {
      const group = readySpots;
      readySpots = [];
      steps.push({ layer: layers });
      left -= group.length;
      for (const i of group) {
        layerOf[i - n] = layers;
        done(i);
      }
      layers++;
    }
  }
  return { steps, layerOf };
}
