import React, { useEffect } from 'react';

import { nextPopup } from '../../logic/rewardPopups';
import { useGameStore } from '../../state/useGameStore';
import { WoodHaulModal } from '../wood/WoodHaulModal';
import { GoalReachedModal } from './GoalReachedModal';
import { StreakPopup } from './StreakModal';

/** Opens the walking popups one after another. Which one and when: `logic/rewardPopups.ts`. */
export function RewardPopups() {
  const popup = useGameStore((s) => s.popup);
  const next = useGameStore((s) => nextPopup(s)?.kind);
  const { openNextPopup, closePopup, markPopupSeen } = useGameStore.getState();

  useEffect(() => {
    if (next) openNextPopup();
  }, [next, openNextPopup]);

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
