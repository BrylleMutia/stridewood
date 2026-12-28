import { EMPTY_HAUL, initialData } from '../state/gameLogic';
import { nextPopup as nextPopupOn, popupSeen, rewardUp, skipPopups, woodDueOnOpen, type PopupState, type RewardPopup } from './rewardPopups';
import { streakCard } from './streakRewards';

const TODAY = '2026-12-28';
const YESTERDAY = '2026-12-27';
const REWARD = { days: 5, day: YESTERDAY, wood: 50 };
type Kind = RewardPopup['kind'];
/** On a tab, except where the screen is what's tested. */
const nextPopup = (s: PopupState, onTab = true) => nextPopupOn(s, onTab);

const state = (patch: Partial<PopupState> = {}): PopupState => ({
  ...initialData(TODAY),
  goal: 6000,
  goalCelebratedDay: null,
  haul: EMPTY_HAUL,
  woodDue: false,
  popup: null,
  cloud: 'online',
  ...patch,
});
/** What makes each popup due. The streak card's is a reward from yesterday: it needs no goal card first. */
const DUE: Record<Kind, Partial<PopupState>> = {
  wood: { woodDue: true, haul: { steps: 700, wood: 70 } },
  goal: { stepsToday: 6100 },
  streak: { streakInfo: { days: 5, lastDay: YESTERDAY, rewards: [REWARD] } },
};
const opened = (kind: Kind): RewardPopup => nextPopup(state(DUE[kind]))!;

describe('nextPopup', () => {
  it('opens nothing when nothing is due', () => {
    expect(nextPopup(state())).toBeNull();
  });

  it('opens each popup with what it shows', () => {
    expect(opened('wood')).toEqual({ kind: 'wood', haul: { steps: 700, wood: 70 } });
    expect(opened('goal')).toEqual({ kind: 'goal', day: TODAY, steps: 6100 });
    const s = state({ ...DUE.streak, balance: 350 });
    expect(nextPopup(s)).toEqual({ kind: 'streak', card: streakCard(s), balance: 350 });
  });

  it.each<[Kind, Kind]>([
    ['wood', 'goal'],
    ['wood', 'streak'],
    ['goal', 'streak'],
  ])('opens %s before %s, and that one next', (first, second) => {
    const s = state({ ...DUE[first], ...DUE[second] });
    const popup = nextPopup(s)!;
    expect(popup.kind).toBe(first);
    expect(nextPopup({ ...s, ...popupSeen(s, popup) })?.kind).toBe(second);
  });

  it.each<[Kind, Kind]>([
    ['wood', 'goal'],
    ['wood', 'streak'],
    ['goal', 'wood'],
    ['goal', 'streak'],
    ['streak', 'wood'],
    ['streak', 'goal'],
  ])('leaves an open %s popup alone when %s becomes due', (open, due) => {
    expect(nextPopup(state({ popup: opened(open), ...DUE[due] }))).toBeNull();
  });

  it.each<Kind>(['wood', 'goal', 'streak'])('waits with %s while connecting, and not once that has failed', (kind) => {
    expect(nextPopup(state({ ...DUE[kind], cloud: 'connecting' }))).toBeNull();
    expect(nextPopup(state({ ...DUE[kind], cloud: 'offline' }))?.kind).toBe(kind);
    expect(nextPopup(state({ ...DUE[kind], cloud: 'signin_disabled' }))?.kind).toBe(kind);
  });

  it.each<Kind>(['wood', 'goal', 'streak'])('waits with %s on any other screen, where it stays due', (kind) => {
    expect(nextPopup(state(DUE[kind]), false)).toBeNull();
    expect(rewardUp(state(DUE[kind]))).toBe(true);
  });
});

describe('rewardUp', () => {
  it.each<Kind>(['wood', 'goal', 'streak'])('is true while %s is open or due, also while connecting', (kind) => {
    for (const cloud of ['online', 'connecting', 'offline']) {
      expect(rewardUp(state({ ...DUE[kind], cloud }))).toBe(true);
      expect(rewardUp(state({ popup: opened(kind), cloud }))).toBe(true);
    }
  });

  it('is false with nothing open or due', () => {
    expect(rewardUp(state())).toBe(false);
    expect(rewardUp(state({ cloud: 'connecting', haul: { steps: 300, wood: 30 } }))).toBe(false);
  });
});

describe('woodDueOnOpen', () => {
  const haul = { steps: 500, wood: 40 };
  it('takes 500 steps, an app open after onboarding, and no open popup', () => {
    expect(woodDueOnOpen({ haul, onboarded: true, popup: null })).toBe(true);
    expect(woodDueOnOpen({ haul: { steps: 499, wood: 60 }, onboarded: true, popup: null })).toBe(false);
    expect(woodDueOnOpen({ haul, onboarded: false, popup: null })).toBe(false);
    for (const kind of ['wood', 'goal', 'streak'] as const) {
      expect(woodDueOnOpen({ haul, onboarded: true, popup: opened(kind) })).toBe(false);
    }
  });
});

describe('popupSeen', () => {
  it('takes only what was shown out of the haul', () => {
    const popup = opened('wood');
    const s = state({ popup, woodDue: true, haul: { steps: 1300, wood: 121 } });
    expect(popupSeen(s, popup)).toEqual({ haul: { steps: 600, wood: 51 }, woodDue: false });
    // Never below zero, whatever became of the haul.
    expect(popupSeen(state(), popup)).toMatchObject({ haul: EMPTY_HAUL });
  });

  it('counts a goal card for the day it opened on', () => {
    const popup = opened('goal');
    const after = state({ dateKey: '2026-12-29', stepsToday: 6000, popup });
    expect(popupSeen(after, popup)).toEqual({ goalCelebratedDay: TODAY });
    expect(nextPopup({ ...after, ...popupSeen(after, popup), popup: null })).toMatchObject({ kind: 'goal', day: '2026-12-29' });
  });

  it('remembers the rewards of a streak card, and the day only when it was today’s card', () => {
    const reward = opened('streak');
    expect(popupSeen(state(), reward)).toEqual({ streakSeen: [`${YESTERDAY}:5`], streakShownDay: null });

    const todays = nextPopup(state({ stepsToday: 6000, goalCelebratedDay: TODAY }))!;
    const s = state({ streakSeen: ['a'] });
    expect(popupSeen(s, todays)).toEqual({ streakSeen: ['a'], streakShownDay: TODAY });
    // The Wood leaving and the card closing both save it.
    const once = { ...s, ...popupSeen(s, reward) };
    expect({ ...once, ...popupSeen(once, reward) }).toEqual(once);
  });
});

describe('skipPopups', () => {
  it('leaves nothing open, due or adding up, also while connecting', () => {
    for (const cloud of ['online', 'connecting']) {
      const s = state({ ...DUE.wood, ...DUE.goal, ...DUE.streak, cloud });
      const after = skipPopups(s);
      expect(rewardUp(after)).toBe(false);
      expect(after).toMatchObject({ haul: EMPTY_HAUL, goalCelebratedDay: TODAY, streakShownDay: TODAY });
    }
  });

  it('counts an open popup as seen, and drops a haul that isn’t due yet', () => {
    const s = state({ popup: opened('streak'), ...DUE.streak, haul: { steps: 300, wood: 30 } });
    expect(skipPopups(s)).toMatchObject({ popup: null, haul: EMPTY_HAUL, streakSeen: [`${YESTERDAY}:5`] });
  });
});
