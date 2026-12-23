import { Feather } from '@expo/vector-icons';
import { Canvas, Group, Path, Skia, type CanvasRef } from '@shopify/react-native-skia';
import React, { memo, useEffect, useMemo, useRef } from 'react';
import { Modal, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useShallow } from 'zustand/react/shallow';

import { pickCheer } from '../../data/cheers';
import { haptic } from '../../lib/haptics';
import { sound } from '../../lib/sound';
import { goalCelebrationDue, streak } from '../../state/gameLogic';
import { useGameStore } from '../../state/useGameStore';
import { REDUCE_MOTION, SPRING } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { ChipBurst, type ChipPiece } from '../effects/ChipBurst';
import { CanvasRecorded, useCanvasReady } from '../effects/useCanvasReady';
import { AppText } from '../ui/AppText';
import { Card, PillButton, formatNumber } from '../ui/kit';
import { PineBackdrop, pineRows } from '../ui/PineScene';
import { GoalRing } from './GoalRing';

const BURST_W = 240;
const BURST_H = 150;
const CARD_MAX_W = 360;
// The same as `px-6` and `pt-4`: NativeWind's rem is 14, not 16.
/** Room beside the card on a narrow phone. */
const SCREEN_PAD = 21;
const CARD_PAD_TOP = 14;
/** The forest ends where the title begins, so no text stands on trees. The ring sits on its moon. */
const SCENE_H = CARD_PAD_TOP + BURST_H;
const MOON_Y = CARD_PAD_TOP + BURST_H / 2;

// Counted from the card's entrance, which waits for the ring (and the forest) to be on
// screen: on Android its canvas can draw after the whole fill has run (#115), leaving a ring
// that is simply full. The fill starts once the card has all but settled
// (SPRING.settle, ~420 ms). Everything that celebrates keys off RING_CLOSES_AT,
// so the check, haptic, sound and burst can't drift apart again.
const RING_FILL_DELAY = 300;
const RING_FILL_MS = 900;
// The forest is up and still by the time the ring starts to fill.
const RISE_MS = RING_FILL_DELAY;
const RING_CLOSES_AT = RING_FILL_DELAY + RING_FILL_MS;
// Speeds up into the close, so the ring snaps shut on the beat instead of crawling the last few degrees.
const RING_EASE = Easing.in(Easing.quad);

const CHECK_SIZE = 40;
const CHECK_DRAW_MS = 280;
/** Feather's check on its 24-unit grid, as a line so it can be drawn: short leg first. */
const CHECK_PATH = Skia.PathBuilder.Make().moveTo(4, 12).lineTo(9, 17).lineTo(20, 6).build();

/** What the player earned, bursting out of the ring: wood, leaves and the odd orange chip. */
const PIECES: readonly ChipPiece[] = [
  { shape: 'woodChip', color: colors.wood.grain },
  { shape: 'leaf', color: colors.primary.DEFAULT },
  { shape: 'log', color: colors.wood.DEFAULT },
  { shape: 'woodChip', color: colors.wood.DEFAULT },
  { shape: 'leaf', color: colors.primary.dark },
  { shape: 'chip', color: colors.accent.DEFAULT },
];

/**
 * "Daily goal reached!": plays once per day, the first time today's steps
 * reach the goal while the app is open (or on the first open after). Waits
 * for the Wood popup, so two celebrations never stack.
 */
export function GoalReachedModal() {
  const { due, haulUp, markGoalCelebrated } = useGameStore(
    useShallow((s) => ({
      due: goalCelebrationDue(s, s.goalCelebratedDay),
      haulUp: s.showHaul,
      markGoalCelebrated: s.markGoalCelebrated,
    })),
  );
  const visible = due && !haulUp;
  // Dims the screen together with the card, so a slow start doesn't leave it dark and empty.
  const scrim = useSharedValue(REDUCE_MOTION ? 1 : 0);
  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrim.value }));
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={markGoalCelebrated}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }, scrimStyle]} />
      <View className="flex-1 items-center justify-center" style={{ paddingHorizontal: SCREEN_PAD }}>
        {visible && <GoalCard scrim={scrim} onClose={markGoalCelebrated} />}
      </View>
    </Modal>
  );
}

function GoalCard({ scrim, onClose }: { scrim: SharedValue<number>; onClose: () => void }) {
  // Frozen when it opens, like the Wood popup: the numbers don't tick under the player's eyes.
  const [shown] = React.useState(() => {
    const s = useGameStore.getState();
    return { steps: s.stepsToday, streak: streak(s, new Date()) };
  });
  const [cheer] = React.useState(() => pickCheer());
  const reduceMotion = useReducedMotion();
  const closing = useRef(false);
  const card = useSharedValue(reduceMotion ? 1 : 0);
  const check = useSharedValue(reduceMotion ? 1 : 0);
  const checkDrawn = useSharedValue(reduceMotion ? 1 : 0);
  const burst = useSharedValue(0);
  const forest = useSharedValue(reduceMotion ? 1 : 0);
  const ringDrawn = useSharedValue(0);
  const forestDrawn = useSharedValue(0);
  const [entered, setEntered] = React.useState(reduceMotion);

  useAnimatedReaction(
    () => ringDrawn.value === 1 && forestDrawn.value === 1,
    (now, before) => {
      if (now && !before) scheduleOnRN(setEntered, true);
    },
  );

  useEffect(() => {
    if (reduceMotion) {
      // Everything is already in place: just the payoff, once.
      haptic.success();
      sound.celebrate();
      return;
    }
    if (!entered) {
      // Still 1 from an earlier day's popup when the app stayed open.
      scrim.set(0);
      return;
    }
    if (closing.current) return;
    scrim.set(withTiming(1, { duration: 200 }));
    card.set(withSpring(1, SPRING.settle));
    forest.set(withTiming(1, { duration: RISE_MS, easing: Easing.out(Easing.cubic) }));
    haptic.light();
    // On the UI thread like the ring itself: a JS timer slips behind it while the app is busy.
    check.set(withDelay(RING_CLOSES_AT, withSpring(1, SPRING.pop)));
    checkDrawn.set(
      withDelay(RING_CLOSES_AT, withTiming(1, { duration: CHECK_DRAW_MS, easing: Easing.inOut(Easing.quad) })),
    );
    burst.set(withDelay(RING_CLOSES_AT, withTiming(1, { duration: 900, easing: Easing.linear })));
    const closes = setTimeout(() => {
      // Tapped away before the ring closed: nothing may play after the card is gone.
      if (closing.current) return;
      haptic.success();
      sound.celebrate();
    }, RING_CLOSES_AT);
    return () => clearTimeout(closes);
  }, [scrim, card, check, checkDrawn, burst, forest, entered, reduceMotion]);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    card.set(
      withTiming(0, { duration: 160, easing: Easing.in(Easing.quad) }, (done) => {
        if (done) scheduleOnRN(onClose);
      }),
    );
  };

  const cardStyle = useAnimatedStyle(() =>
    reduceMotion
      ? { opacity: Math.min(1, card.value * 1.5) }
      : {
          opacity: Math.min(1, card.value * 1.5),
          transform: [{ scale: 0.85 + 0.15 * card.value }, { translateY: (1 - card.value) * 24 }],
        },
  );
  // From 60% size, never from zero (theme/motion.ts).
  const checkStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 0.6 + 0.4 * check.value }],
  }));

  return (
    // Android still taps a view at opacity 0: a stray tap would close the popup before it was seen.
    <Animated.View
      pointerEvents={entered ? 'auto' : 'none'}
      style={[{ width: '100%', maxWidth: CARD_MAX_W }, cardStyle]}
    >
      <Card className="items-center px-6 pb-6" style={{ paddingTop: CARD_PAD_TOP }} testID="goal-reached">
        <Forest rise={forest} drawn={forestDrawn} />
        <View style={{ width: BURST_W, height: BURST_H }} className="items-center justify-center">
          {!reduceMotion && <ChipBurst t={burst} width={BURST_W} height={BURST_H} palette={PIECES} count={20} />}
          <GoalRing
            size={96}
            stroke={12}
            progress={entered ? 1 : 0}
            from={reduceMotion ? 1 : 0}
            delay={reduceMotion ? 0 : RING_FILL_DELAY}
            duration={reduceMotion ? 0 : RING_FILL_MS}
            easing={RING_EASE}
            drawn={ringDrawn}
          >
            <Animated.View style={checkStyle}>
              <DrawnCheck drawn={checkDrawn} />
            </Animated.View>
          </GoalRing>
        </View>

        <AppText weight="heavy" className="text-2xl text-center" accessibilityRole="header">
          Daily goal reached!
        </AppText>
        <AppText tone="soft" className="text-base text-center mt-1">
          <AppText weight="strong" className="text-base">
            {formatNumber(shown.steps)} steps
          </AppText>{' '}
          today.
        </AppText>
        <AppText tone="soft" className="text-sm text-center mt-4">
          The beavers got enough wood for building!
        </AppText>
        {shown.streak > 1 && (
          <View className="flex-row items-center mt-4 bg-accent-soft rounded-chip px-4 py-2">
            <Feather name="zap" size={16} color={colors.accent.DEFAULT} />
            <AppText weight="strong" className="text-sm ml-2">
              {shown.streak}-day streak, keep it going
            </AppText>
          </View>
        )}

        <PillButton label={cheer} onPress={close} testID="goal-reached-close" style={{ alignSelf: 'stretch', marginTop: 20 }} />
      </Card>
    </Animated.View>
  );
}

/** The pine forest behind the ring, at the top of the card. Memoized: the card re-renders just as it enters. */
const Forest = memo(function Forest({ rise, drawn }: { rise: SharedValue<number>; drawn: SharedValue<number> }) {
  const canvas = useRef<CanvasRef>(null);
  // From the screen, not `onLayout`: measuring first would mount this canvas after the ring's.
  const width = Math.min(CARD_MAX_W, useWindowDimensions().width - SCREEN_PAD * 2);
  const rows = useMemo(() => pineRows(width), [width]);
  const recorded = useCanvasReady(canvas, drawn);
  return (
    <View
      className="absolute left-0 right-0 top-0 rounded-t-card overflow-hidden"
      style={{ height: SCENE_H }}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Canvas ref={canvas} style={StyleSheet.absoluteFill}>
        <PineBackdrop
          width={width}
          height={SCENE_H}
          rows={rows}
          moonY={MOON_Y}
          moonR={62}
          clearR={47}
          dy={16}
          rise={rise}
          fadeTo={colors.card}
        />
        <CanvasRecorded recorded={recorded} />
      </Canvas>
    </View>
  );
});

/** A check drawn like a pen stroke, from its short leg to its long one (`drawn` 0..1). */
function DrawnCheck({ drawn }: { drawn: SharedValue<number> }) {
  return (
    <Canvas style={{ width: CHECK_SIZE, height: CHECK_SIZE }}>
      <Group transform={[{ scale: CHECK_SIZE / 24 }]}>
        <Path
          path={CHECK_PATH}
          style="stroke"
          strokeWidth={2}
          strokeCap="round"
          strokeJoin="round"
          color={colors.primary.dark}
          start={0}
          end={drawn}
        />
      </Group>
    </Canvas>
  );
}
