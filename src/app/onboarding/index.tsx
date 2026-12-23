import { router } from 'expo-router';
import React, { useCallback, useEffect, useRef } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedStyle, useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { OpeningScene, sceneScale } from '../../components/onboarding/OpeningScene';
import { AppText } from '../../components/ui/AppText';
import { Tap } from '../../components/ui/Tap';
import { GROUND, LAYERS, SETTLED, hintOpacity, nameMove } from '../../logic/openingScene';
import { REDUCE_MOTION } from '../../theme/motion';
import { colors } from '../../theme/tokens';

/** Width of the name on the launch splash: `imageWidth` in app.json. */
const SPLASH_NAME_W = 176;
/** Where the name comes to rest, as a share of the screen's height. */
const NAME_AT = 0.42;
/** Clear space under the hint, above the navigation bar. */
const HINT_GAP = 20;
const HINT_LINE = 20;

/**
 * What a new player sees first. It starts as the launch splash (same mint, same
 * picture, same place), then a pine forest rises around the name. A tap anywhere
 * goes on to the intro slides, from the first frame.
 */
export default function OnboardingOpening() {
  // The root frame: the launch splash is centred in the whole window, bars included.
  const { width, height } = useSafeAreaFrame();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();

  const time = useSharedValue(REDUCE_MOTION ? SETTLED : 0);
  const drawn = useSharedValue(0);
  const clock = useFrameCallback((frame) => {
    'worklet';
    time.set(time.value + (frame.timeSincePreviousFrame ?? 0) / 1000);
  }, false);
  const start = useCallback(() => clock.setActive(true), [clock]);
  useAnimatedReaction(
    () => drawn.value,
    (now, before) => {
      if (now === 1 && before !== 1 && !REDUCE_MOTION) scheduleOnRN(start);
    },
  );
  useEffect(() => () => clock.setActive(false), [clock]);

  // Raise the scene when the front hill is too low to hold the hint.
  const hill = (GROUND - LAYERS[LAYERS.length - 1].y - 8) * sceneScale(width);
  const lift = Math.max(0, insets.bottom + HINT_GAP + HINT_LINE * fontScale + 8 - hill);

  // Laid out at its final size and scaled down to the splash's, so it stays sharp.
  const nameW = Math.min(width * 0.76, 340);
  const nameStyle = useAnimatedStyle(() => {
    const p = nameMove(time.value);
    const from = SPLASH_NAME_W / nameW;
    return { transform: [{ translateY: (NAME_AT - 0.5) * height * p }, { scale: from + (1 - from) * p }] };
  });
  // White text needs the hill behind it, and with reduced motion `time` doesn't wait for the canvas.
  const hintStyle = useAnimatedStyle(() => ({ opacity: drawn.value * hintOpacity(time.value) }));

  // A second tap during the fade must not replace the slides with themselves.
  const left = useRef(false);
  const next = () => {
    if (left.current) return;
    left.current = true;
    router.replace('/onboarding/intro');
  };

  return (
    <Tap
      onPress={next}
      haptics="tick"
      scaleTo={1}
      testID="opening-start"
      accessibilityLabel="Stridewood. Build your town, one step at a time. Tap anywhere to start"
      surfaceStyle={{ width, height, backgroundColor: colors.mint.DEFAULT, overflow: 'hidden' }}
    >
      <OpeningScene width={width} height={height} lift={lift} time={time} drawn={drawn} />
      <Animated.View style={[StyleSheet.absoluteFill, styles.center, nameStyle]}>
        <Animated.Image
          source={require('../../../assets/splash-icon.png')}
          style={{ width: nameW, height: nameW }}
          fadeDuration={0}
        />
      </Animated.View>
      <Animated.View className="absolute left-0 right-0 px-8" style={[{ bottom: insets.bottom + HINT_GAP }, hintStyle]}>
        <AppText weight="semi" tone="white" className="text-sm text-center">
          Tap anywhere to start
        </AppText>
      </Animated.View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
});
