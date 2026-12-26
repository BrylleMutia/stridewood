/**
 * How much room a full-height screen leaves at its bottom: the part the keyboard covers, or
 * the navigation bar's inset while it's closed (an open keyboard covers that bar too).
 *
 * The larger of the two, never their sum: Expo Go already counts the keyboard in the bottom
 * inset, the installed Android app doesn't (#289).
 *
 * `keyboardTop` is null while the keyboard is closed. iOS reports 0 with "Prefer Cross-Fade
 * Transitions" on, which says nothing about where the keyboard is.
 */
export function roomBelow(screenHeight: number, keyboardTop: number | null, bottomInset: number): number {
  const covered = keyboardTop ? screenHeight - keyboardTop : 0;
  return Math.max(covered, bottomInset);
}

/**
 * How far a page scrolls while the keyboard covers its lower half: to its end, but never so far
 * that `children` (the last part of the page) slip under the buttons floating at the top.
 *
 * The focused input comes first: where it isn't at the top of `children` (the name under the
 * portraits) and a short screen has no room for both, the page scrolls on until the input shows.
 */
export function scrollAboveKeyboard(page: {
  /** Height of the part that shows. */
  viewport: number;
  /** Height of the whole page. */
  content: number;
  children: number;
  /** Room to keep free above `children`. */
  clear: number;
  /** Bottom edge of the focused input, from the top of `children`. */
  input: number;
}): number {
  const { viewport, content, children, clear, input } = page;
  const childrenTop = content - children;
  const end = content - viewport;
  return Math.max(0, Math.min(end, Math.max(childrenTop - clear, childrenTop + input - viewport)));
}
