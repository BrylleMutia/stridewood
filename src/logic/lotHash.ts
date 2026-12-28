/** 0..1 from a lot's own coordinates, so what stands there doesn't depend on the rest of the lawn. */
export function lotHash(x: number, y: number, salt: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(salt, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h = Math.imul(h ^ (h >>> 16), 1597334677);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
