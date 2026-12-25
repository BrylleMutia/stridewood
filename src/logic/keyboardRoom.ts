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
