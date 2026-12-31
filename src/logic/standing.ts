import type { Placed } from '../state/gameLogic';

/** An object on the City tab's map: the same one as long as this item stands on this lot. */
export function objectKey({ itemId, x, y }: Placed): string {
  return `${x}-${y}-${itemId}`;
}

/** A town as the map last showed it. */
export interface ShownTown {
  cityId: string | null;
  /** Its lawn was shown, but its objects were still on their way from the server. */
  coming: boolean;
  /** What `standingIn` gave for it. */
  standing: ReadonlySet<string>;
}

/**
 * The objects (`objectKey`) that have stood there since the city opened. They're simply there; all
 * others were built or moved since, so they spring up. Nothing is ever added: the canvas can skip
 * a town between two quick builds, and the first of them must still spring up.
 */
export function standingIn(placed: readonly Placed[], cityId: string | null, last: ShownTown | null): ReadonlySet<string> {
  const keys = placed.map(objectKey);
  const opens = last === null || last.cityId !== cityId || last.coming;
  return new Set(opens ? keys : keys.filter((key) => last.standing.has(key)));
}
