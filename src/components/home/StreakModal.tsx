import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Modal, ScrollView, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useShallow } from 'zustand/react/shallow';

import { pickCheer } from '../../data/cheers';
import { haptic } from '../../lib/haptics';
import { sound } from '../../lib/sound';
import { STOPS, STREAK, streakCard, streakCardDue, trailAt, type StreakCard } from '../../logic/streakRewards';
import { goalCelebrationDue } from '../../state/gameLogic';
import { useGameStore } from '../../state/useGameStore';
import { REDUCE_MOTION, SPRING } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { PackWood, type Payout } from '../card/PackWood';
import { AppText } from '../ui/AppText';
import { CardForest, REWARD_CARD } from '../ui/CardForest';
import { Card, PillButton, formatNumber } from '../ui/kit';
import { StreakTrail, type ViewRef } from './StreakTrail';

/** The card has settled (SPRING.settle) and the bar has been seen where it was. */
const FILL_DELAY_MS = 450;
const RISE_MS = 300;
/** One day further, or all the way from the last reward to this one. */
const DAY_MS = 500;
const REWARD_MS = 1000;
/** From the stop's check to its Wood: the chime has mostly rung out. */
const PAYOUT_WAIT_MS = 900;

/** Every third stop ends a trail: a bigger win. */
const payoutRarity = (card: StreakCard) => ((card.paidStop ?? 0) % (STREAK.every * STOPS) === 0 ? 'epic' : 'rare');

/**
 * The streak and its next rewards: once a day after "Daily goal reached!", and whenever the
 * server paid a reward this phone hasn't shown. When it's due: `logic/streakRewards.ts`.
 */
export function StreakModal() {
  const { due, covered, markStreakShown } = useGameStore(
    useShallow((s) => ({
      due: streakCardDue(s),
      covered: s.showHaul || goalCelebrationDue(s, s.goalCelebratedDay),
      markStreakShown: s.markStreakShown,
    })),
  );
  // Kept from the moment it opens: coming back to the app reconnects, which would hide
  // the card and play it again.
  const [shown, setShown] = useState<{ card: StreakCard; balance: number } | null>(null);
  if (due && !shown) {
    const s = useGameStore.getState();
    const card = streakCard(s);
    if (card) setShown({ card, balance: s.balance });
  }
  const close = () => {
    if (shown) markStreakShown(shown.card);
    setShown(null);
  };
  return <StreakPopup shown={covered ? null : shown} onClose={close} />;
}

/** The popup itself; `shown` null is closed. Also opened by the UI components page. */
export function StreakPopup({
  shown,
  onClose,
}: {
  /** `balance` already holds the card's Wood. */
  shown: { card: StreakCard; balance: number } | null;
  onClose: () => void;
}) {
  return (
    <Modal visible={!!shown} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      {shown && <StreakBody {...shown} onClose={onClose} />}
    </Modal>
  );
}

function StreakBody({
  card,
  balance,
  onClose,
}: {
  card: StreakCard;
  balance: number;
  onClose: () => void;
}) {
  const [cheer] = useState(() => pickCheer());
  const closing = useRef(false);
  // Dims the screen together with the card, so a slow start doesn't leave it dark and empty.
  // Here, not beside the Modal: kept there, it would still be dark when the next card opens.
  const scrim = useSharedValue(REDUCE_MOTION ? 1 : 0);
  const enter = useSharedValue(REDUCE_MOTION ? 1 : 0);
  const forest = useSharedValue(REDUCE_MOTION ? 1 : 0);
  const forestDrawn = useSharedValue(0);
  const at = useSharedValue(trailAt(card, REDUCE_MOTION ? card.to : card.from));
  const earned = useSharedValue(REDUCE_MOTION ? 1 : 0);
  const [entered, setEntered] = useState(REDUCE_MOTION);
  const [filled, setFilled] = useState(REDUCE_MOTION);
  /** The box the logs fly in, and where the Wood pill's row sits in it. */
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const boxRef = useRef<ViewRef>(null);
  const paidRef = useRef<ViewRef>(null);
  const [payout, setPayout] = useState<Payout | null>(null);
  /** PackWood stops a payout once this isn't the payout's index: closing cuts it in the same frame. */
  const top = useSharedValue(0);

  const onBoxLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setBox({ width, height });
  }, []);
  const onPillLayout = useCallback((e: LayoutChangeEvent) => {
    const { x, y } = e.nativeEvent.layout;
    setOrigin({ x, y });
  }, []);

  // On Android the forest can reach the screen well after the card (#115).
  useAnimatedReaction(
    () => forestDrawn.value,
    (now, before) => {
      if (now === 1 && before !== 1) scheduleOnRN(setEntered, true);
    },
  );

  useEffect(() => {
    if (REDUCE_MOTION) return;
    if (!entered) return;
    scrim.set(withTiming(1, { duration: 200 }));
    enter.set(withSpring(1, SPRING.settle));
    forest.set(withTiming(1, { duration: RISE_MS, easing: Easing.out(Easing.cubic) }));
    haptic.light();
    at.set(
      withDelay(
        FILL_DELAY_MS,
        withTiming(
          trailAt(card, card.to),
          { duration: card.wood ? REWARD_MS : DAY_MS, easing: Easing.inOut(Easing.quad) },
          (done) => {
            if (!done) return;
            earned.set(withTiming(1, { duration: 200 }));
            scheduleOnRN(setFilled, true);
          },
        ),
      ),
    );
    return () => cancelAnimation(at);
  }, [entered, card, scrim, enter, forest, at, earned]);

  // A sound's first load holds the JS thread: done while the bar still fills, not on the beat.
  useEffect(() => {
    if (entered && card.wood) return sound.preparePack(['reveal-epic', `payout-${payoutRarity(card)}`]);
  }, [entered, card]);

  useEffect(() => {
    if (!filled || closing.current) return;
    if (!card.wood) {
      haptic.tick();
      sound.pityTick();
      return;
    }
    haptic.success();
    sound.celebrate();
    AccessibilityInfo.announceForAccessibility(`You earned ${formatNumber(card.wood)} Wood`);
    const pays = setTimeout(() => {
      // Measured now: large text can have scrolled the stop away from where it was laid out.
      boxRef.current?.measureInWindow((boxX, boxY) => {
        paidRef.current?.measureInWindow((x, y, w, h) => {
          if (closing.current) return;
          setPayout({
            rarity: payoutRarity(card),
            wood: card.wood,
            from: { x: x - boxX + w / 2, y: y - boxY + h / 2 },
            index: 0,
            top,
          });
        });
      });
    }, PAYOUT_WAIT_MS);
    return () => clearTimeout(pays);
  }, [filled, card, top]);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    top.set(-1);
    sound.stopPayout();
    enter.set(
      withTiming(0, { duration: 160, easing: Easing.in(Easing.quad) }, (done) => {
        if (done) scheduleOnRN(onClose);
      }),
    );
  };

  const cardStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, enter.value * 1.5),
    transform: REDUCE_MOTION ? [] : [{ scale: 0.85 + 0.15 * enter.value }, { translateY: (1 - enter.value) * 24 }],
  }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrim.value }));
  const earnedStyle = useAnimatedStyle(() => ({ opacity: earned.value }));

  return (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }, scrimStyle]} />
      <View className="flex-1 items-center justify-center py-10" style={{ paddingHorizontal: REWARD_CARD.screenPad }}>
        {/* Android still taps a view at opacity 0: a stray tap would close the popup before it was seen. */}
        <Animated.View
          pointerEvents={entered ? 'auto' : 'none'}
          style={[{ width: '100%', maxWidth: REWARD_CARD.maxWidth, maxHeight: '100%' }, cardStyle]}
        >
          <Card
            className="items-center px-6 pb-6"
            style={{ paddingTop: REWARD_CARD.padTop, maxHeight: '100%' }}
            testID="streak-card"
          >
            <CardForest rise={forest} drawn={forestDrawn} />
            {/* The logs fly inside this box, from the stop up into the pill. */}
            <View ref={boxRef} collapsable={false} className="self-stretch shrink" onLayout={onBoxLayout}>
              {/* Above the text, so the logs pass in front of it. */}
              <View
                className="items-center justify-center"
                style={{ height: REWARD_CARD.headerH, zIndex: 1 }}
                onLayout={onPillLayout}
                pointerEvents="none"
              >
                <PackWood
                  balance={Math.max(0, balance - card.wood)}
                  payout={payout}
                  hasFoil={card.wood > 0}
                  origin={origin}
                  width={box.width}
                  height={box.height}
                />
              </View>
              {/* Scrolls only when large text makes the card taller than the screen: the button always stays in view. */}
              <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
                <AppText weight="heavy" className="text-2xl text-center" accessible accessibilityRole="header">
                  {card.title}
                </AppText>
                <AppText tone="soft" className="text-base text-center mt-1" accessible>
                  {card.next}
                </AppText>
                {card.wood > 0 && (
                  <Animated.View style={earnedStyle}>
                    <AppText weight="strong" tone="primary" className="text-base text-center mt-3" accessible={filled}>
                      You earned {formatNumber(card.wood)} Wood.
                    </AppText>
                  </Animated.View>
                )}
                <StreakTrail card={card} at={at} paidRef={paidRef} />
              </ScrollView>
            </View>
            <PillButton label={cheer} onPress={close} testID="streak-close" style={{ alignSelf: 'stretch' }} />
          </Card>
        </Animated.View>
      </View>
    </>
  );
}

/** The card's own padding (`px-6`). */
const CARD_PAD = 21;

const styles = StyleSheet.create({
  // As wide as the card: a scroll view cuts off what leaves it, and the last stop's chips fly past the text's edge.
  scroll: { flexGrow: 0, flexShrink: 1, marginHorizontal: -CARD_PAD },
  content: { alignItems: 'center', paddingHorizontal: CARD_PAD, paddingBottom: 20 },
});
