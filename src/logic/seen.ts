/**
 * Whether at least half of something is inside the visible part of its page.
 * All in the same coordinates (dp from the window's top).
 */
export function halfSeen(
  target: { top: number; height: number },
  page: { top: number; height: number },
): boolean {
  'worklet';
  if (target.height <= 0) return false;
  const from = Math.max(target.top, page.top);
  const to = Math.min(target.top + target.height, page.top + page.height);
  return to - from >= target.height / 2;
}
