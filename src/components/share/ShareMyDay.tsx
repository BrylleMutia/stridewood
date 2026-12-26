import { ImageFormat } from '@shopify/react-native-skia';
import React, { useEffect, useRef, useState } from 'react';

import { haptic } from '../../lib/haptics';
import { sharePng, sharingAvailable } from '../../lib/shareImage';
import { dayOf } from '../../logic/dayPicture';
import { useGameStore } from '../../state/useGameStore';
import { AppText } from '../ui/AppText';
import { TextButton } from '../ui/kit';
import { makeDayPicture } from './makeDayPicture';

/**
 * "Share my day": makes the picture and opens the phone's share menu. Says itself when that
 * fails, because it stands on a card in its own window, which would hide a toast.
 */
export function ShareMyDay() {
  // The day the card celebrates, also when midnight passes while it's open.
  const [day] = useState(() => dayOf(useGameStore.getState()));
  const [state, setState] = useState<'idle' | 'making' | 'failed'>('idle');
  /** From the tap until the share menu is closed: a second one can't open over it. */
  const busy = useRef(false);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  const share = async () => {
    if (busy.current) return;
    busy.current = true;
    setState('making');
    try {
      // Drawing holds the JS thread, so the label has to reach the screen first.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const png = (await makeDayPicture(day)).encodeToBytes(ImageFormat.PNG);
      if (gone.current) return;
      const closed = sharePng(png);
      setState('idle');
      await closed;
    } catch {
      haptic.warning();
      setState('failed');
    } finally {
      busy.current = false;
    }
  };

  if (!sharingAvailable()) return null;
  return (
    <>
      <TextButton
        label={state === 'making' ? 'One moment…' : 'Share my day'}
        icon="share-2"
        onPress={share}
        testID="streak-share"
      />
      {state === 'failed' && (
        <AppText tone="soft" className="text-sm text-center" accessibilityLiveRegion="polite" testID="streak-share-error">
          Your picture couldn’t be shared. Please try again.
        </AppText>
      )}
    </>
  );
}
