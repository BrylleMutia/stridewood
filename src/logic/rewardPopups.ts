import { EMPTY_HAUL, goalCelebrationDue, haulReady, type GameData, type Haul } from '../state/gameLogic';
import { streakCard, type StreakCard, type StreakState } from './streakRewards';

// The three cards that reward a walk: the Wood popup, "Daily goal reached!" and the streak card.
// One at a time, in that order, and an open one stays until the player closes it (#373).
// Here is only what is decided; `components/home/RewardPopups.tsx` shows it.

/** An open popup with what it opened with, so nothing that happens meanwhile changes it. */
export type RewardPopup =
  | { kind: 'wood'; haul: Haul }
  | { kind: 'goal'; day: string; steps: number }
  /** `balance` already holds the card's Wood. */
  | { kind: 'streak'; card: StreakCard; balance: number };

export type PopupState = StreakState &
  Pick<GameData, 'balance'> & {
    haul: Haul;
    /** The Wood popup belongs to an app open, so the haul alone doesn't say whether it's due. */
    woodDue: boolean;
    popup: RewardPopup | null;
    cloud: string;
  };

/** The first popup that is due, whether or not it may open now. */
function firstDue(s: PopupState): RewardPopup | null {
  if (s.woodDue) return { kind: 'wood', haul: s.haul };
  if (goalCelebrationDue(s, s.goalCelebratedDay)) return { kind: 'goal', day: s.dateKey, steps: s.stepsToday };
  const card = streakCard(s);
  return card && { kind: 'streak', card, balance: s.balance };
}

/**
 * The popup to open now. None over an open one, and none while connecting: that is what
 * makes the Wood popup due, which comes first. Only on a tab: over a pack being opened or
 * a form it would be in the way, so there it stays due (#374).
 */
export const nextPopup = (s: PopupState, onTab: boolean): RewardPopup | null =>
  s.popup || !onTab || s.cloud === 'connecting' ? null : firstDue(s);

/** Whether a popup is open or due: something that shouldn't play behind one waits. */
export const rewardUp = (s: PopupState): boolean => s.popup !== null || firstDue(s) !== null;

/**
 * Whether the app open that just connected earns the Wood popup. With another popup open
 * it waits for the next app open, and so it does during onboarding.
 */
export const woodDueOnOpen = (s: Pick<PopupState, 'popup' | 'haul'> & { onboarded: boolean }): boolean =>
  s.onboarded && !s.popup && haulReady(s.haul);

/** What is saved once a popup has been seen, so it doesn't come again. */
export function popupSeen(
  s: PopupState,
  popup: RewardPopup,
): Partial<Pick<PopupState, 'haul' | 'woodDue' | 'goalCelebratedDay' | 'streakSeen' | 'streakShownDay'>> {
  switch (popup.kind) {
    case 'wood':
      // Credited while it was open: part of the next one.
      return {
        haul: {
          steps: Math.max(0, s.haul.steps - popup.haul.steps),
          wood: Math.max(0, s.haul.wood - popup.haul.wood),
        },
        woodDue: false,
      };
    case 'goal':
      // Its own day, also when it's closed after midnight.
      return { goalCelebratedDay: popup.day };
    case 'streak':
      return {
        // Saved when the Wood leaves and again when the card closes.
        streakSeen: [...new Set([...s.streakSeen, ...popup.card.keys])],
        streakShownDay: popup.card.walked ? popup.card.day : s.streakShownDay,
      };
  }
}

/** Everything open, due or adding up counts as seen (the e2e setup leaves no popup behind). */
export function skipPopups<S extends PopupState>(s: S): S {
  let next: S = s.popup ? { ...s, ...popupSeen(s, s.popup) } : s;
  next = { ...next, popup: null, woodDue: false, haul: EMPTY_HAUL };
  for (let due = firstDue(next); due; due = firstDue(next)) next = { ...next, ...popupSeen(next, due) };
  return next;
}
