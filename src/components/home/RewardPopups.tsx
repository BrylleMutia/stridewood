import { useSegments } from 'expo-router';
import React, { useEffect, useState } from 'react';

import { nextPopup } from '../../logic/rewardPopups';
import { useGameStore } from '../../state/useGameStore';
import { WoodHaulModal } from '../wood/WoodHaulModal';
import { GoalReachedModal } from './GoalReachedModal';
import { StreakPopup } from './StreakModal';

/** How long a screen takes to slide away on Android: before that, a popup would dim an empty page. */
export const SCREEN_SLIDE_MS = 400;

/** Whether one of the four tabs is the screen in front, and has arrived there. */
function useOnTab(): boolean {
  // A page or sheet over the tabs has a route of its own in the root layout.
  const inFront = useSegments()[0] === '(tabs)';
  const [arrived, setArrived] = useState(inFront);
  if (arrived && !inFront) setArrived(false);
  useEffect(() => {
    if (!inFront || arrived) return;
    const timer = setTimeout(() => setArrived(true), SCREEN_SLIDE_MS);
    return () => clearTimeout(timer);
  }, [inFront, arrived]);
  return inFront && arrived;
}

/** Opens the walking popups one after another. Which one and when: `logic/rewardPopups.ts`. */
export function RewardPopups() {
  const popup = useGameStore((s) => s.popup);
  const onTab = useOnTab();
  const next = useGameStore((s) => nextPopup(s, onTab)?.kind);
  const { openNextPopup, closePopup, markPopupSeen } = useGameStore.getState();

  useEffect(() => {
    if (next) openNextPopup(onTab);
  }, [next, onTab, openNextPopup]);

  const close = () => popup && closePopup(popup);
  return (
    <>
      <WoodHaulModal shown={popup?.kind === 'wood' ? popup.haul : null} onClose={close} />
      <GoalReachedModal steps={popup?.kind === 'goal' ? popup.steps : null} onClose={close} />
      <StreakPopup
        shown={popup?.kind === 'streak' ? popup : null}
        // From here on the screen's own pill shows the Wood too, behind the one being paid into.
        onPay={() => popup && markPopupSeen(popup)}
        onClose={close}
      />
    </>
  );
}
