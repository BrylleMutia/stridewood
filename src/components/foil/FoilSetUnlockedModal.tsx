import { Canvas, Group, Picture, useCanvasRef } from '@shopify/react-native-skia';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Modal, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolateColor,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { itemColor } from '../../data/items';
import type { CardSet } from '../../data/sets/types';
import { haptic } from '../../lib/haptics';
import { sound } from '../../lib/sound';
import { payoutPlan } from '../../logic/foilPayout';
import { REDUCE_MOTION, SPRING, popIn } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { PackWood, type Payout } from '../card/PackWood';
import { ChipBurst, type ChipPiece } from '../effects/ChipBurst';
import { CanvasRecorded, useCanvasReady } from '../effects/useCanvasReady';
import { itemArtPicture } from '../items/ItemArt';
import { AppText } from '../ui/AppText';
import { Card, PillButton, TextButton, formatNumber } from '../ui/kit';

const ART_W = 220;
const ART_H = 176;
const ART_PAD = 12;
const BURST_W = 300;
const BURST_H = 240;
const BURST_MS = 1000;

/** The card has settled and the mystery has been seen before the colour starts to rise. */
const FILL_DELAY_MS = 700;
const FILL_MS = 1100;
/** From the reveal to its Wood: the name has been read and the chime has mostly rung out. */
const PAYOUT_WAIT_MS = 1000;
const CLOSE_MS = 160;
/** The prize pays like the biggest foil, whatever its Wood. */
const JACKPOT = 'legendary';

const PIECES: readonly ChipPiece[] = [
  { shape: 'chip', color: colors.rarity.legendary.DEFAULT },
  { shape: 'chip', color: colors.sky.DEFAULT },
  { shape: 'leaf', color: colors.primary.DEFAULT },
  { shape: 'chip', color: colors.accent.DEFAULT },
  { shape: 'chip', color: colors.petal.deep },
  { shape: 'woodChip', color: colors.wood.grain },
];

interface Props {
  visible: boolean;
  set: CardSet;
  /** Wood the prize pays. Already in the balance: the server paid it with the pack. */
  wood: number;
  /** "Add to city". */
  onPlace: () => void;
  onClose: () => void;
}

/**
 * "Foil set complete!": the pack that found a set's last foil ends with this. Colour rises
 * through the mystery building, its name appears, then its Wood pays out like a jackpot.
 * It only shows what the player already owns, so closing it at any point loses nothing.
 */
export function FoilSetUnlockedModal({ visible, onClose, ...card }: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      {visible && <UnlockCard {...card} onClose={onClose} />}
    </Modal>
  );
}

function UnlockCard({ set, wood, onPlace, onClose }: Omit<Props, 'visible'>) {
  const { reward } = set;
  const closing = useRef(false);
  const drawn = useSharedValue(0);
  // Dims the screen together with the card, so a slow start doesn't leave it dark and empty.
  // Here, not beside the Modal: kept there, it would still be dark when the popup opens again (#343).
  const scrim = useSharedValue(REDUCE_MOTION ? 1 : 0);
  const card = useSharedValue(REDUCE_MOTION ? 1 : 0);
  const fill = useSharedValue(REDUCE_MOTION ? 1 : 0);
  const pop = useSharedValue(REDUCE_MOTION ? 1 : 0);
  const burst = useSharedValue(0);
  const [entered, setEntered] = useState(REDUCE_MOTION);
  const [revealed, setRevealed] = useState(REDUCE_MOTION);
  /** The box the payout's logs fly in. */
  const [box, setBox] = useState({ width: 0, height: 0 });
  // Read when the payout starts, not a reason to play the reveal again.
  const centre = useRef(0);
  const [payout, setPayout] = useState<Payout | null>(null);
  /** Where the pill sits in the box. */
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  /** PackWood stops a payout once this isn't the payout's index: closing cuts it in the same frame. */
  const top = useSharedValue(0);

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    centre.current = w / 2;
    setBox({ width: w, height: h });
  }, []);

  const onPrizeLayout = useCallback((e: LayoutChangeEvent) => {
    const { x, y } = e.nativeEvent.layout;
    setOrigin({ x, y });
  }, []);

  // On Android the art can reach the screen well after the card (#115).
  useAnimatedReaction(
    () => drawn.value,
    (now, before) => {
      if (now === 1 && before !== 1) scheduleOnRN(setEntered, true);
    },
  );

  useEffect(() => {
    if (REDUCE_MOTION || !entered) return;
    scrim.set(withTiming(1, { duration: 200 }));
    card.set(withSpring(1, SPRING.settle));
    haptic.light();
    fill.set(
      withDelay(
        FILL_DELAY_MS,
        withTiming(1, { duration: FILL_MS, easing: Easing.inOut(Easing.quad) }, (done) => {
          if (!done) return;
          pop.set(withSpring(1, SPRING.pop));
          burst.set(withTiming(1, { duration: BURST_MS, easing: Easing.linear }));
          scheduleOnRN(setRevealed, true);
        }),
      ),
    );
    return () => cancelAnimation(fill);
  }, [entered, scrim, card, fill, pop, burst]);

  useEffect(() => {
    if (!revealed || closing.current) return;
    haptic.pattern([
      { at: 0, kind: 'heavy' },
      { at: 160, kind: 'success' },
    ]);
    sound.celebrate();
    AccessibilityInfo.announceForAccessibility(`${reward.name} unlocked, plus ${formatNumber(wood)} Wood`);
    const pays = setTimeout(() => {
      if (closing.current) return;
      if (REDUCE_MOTION) {
        // The number is already final: only the jackpot's ending, after the chime.
        sound.payout(JACKPOT, payoutPlan(JACKPOT, wood).lengthMs);
        haptic.success();
      } else {
        setPayout({ rarity: JACKPOT, wood, from: { x: centre.current, y: ART_H / 2 }, index: 0, top });
      }
    }, PAYOUT_WAIT_MS);
    return () => {
      clearTimeout(pays);
      sound.stopPayout();
    };
  }, [revealed, reward.name, wood, top]);

  const leave = useCallback(
    (then: () => void) => {
      if (closing.current) return;
      closing.current = true;
      top.set(-1);
      sound.stopPayout();
      scrim.set(withTiming(0, { duration: CLOSE_MS }));
      card.set(
        withTiming(0, { duration: CLOSE_MS, easing: Easing.in(Easing.quad) }, (done) => {
          if (done) scheduleOnRN(then);
        }),
      );
    },
    [scrim, card, top],
  );

  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrim.value }));
  const cardStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, card.value * 1.5),
    transform: REDUCE_MOTION ? [] : [{ scale: 0.85 + 0.15 * card.value }, { translateY: (1 - card.value) * 24 }],
  }));

  return (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }, scrimStyle]} />
      <View className="flex-1 items-center justify-center px-6">
        {/* Android still taps a view at opacity 0: a stray tap would close it before it was seen. */}
        <Animated.View pointerEvents={entered ? 'auto' : 'none'} style={[styles.card, cardStyle]}>
          <Card className="px-6 pt-6 pb-3" testID="foil-set-unlocked">
            {/* The payout's logs fly inside this box, from the building into the pill. */}
            <View className="items-center" onLayout={onLayout}>
              <UnlockArt set={set} fill={fill} pop={pop} burst={burst} drawn={drawn} />
              <AppText weight="strong" tone="soft" className="text-sm text-center mt-4">
                Foil set complete!
              </AppText>
              {/* The name isn't rendered before its reveal: hidden text would still reach screen readers. */}
              <Animated.View key={revealed ? 'name' : 'mystery'} entering={revealed ? popIn() : undefined}>
                <AppText
                  weight="heavy"
                  className="text-2xl text-center"
                  accessibilityRole="header"
                  accessibilityLabel={revealed ? undefined : 'Mystery building'}
                  testID="foil-set-unlocked-name"
                >
                  {revealed ? reward.name : '???'}
                </AppText>
              </Animated.View>
              <View style={styles.prize} onLayout={onPrizeLayout}>
                <PackWood
                  balance={REDUCE_MOTION ? wood : 0}
                  prize
                  payout={payout}
                  hasFoil
                  origin={origin}
                  width={box.width}
                  height={box.height}
                />
              </View>
            </View>
            <PillButton
              label="Add to city"
              onPress={() => leave(onPlace)}
              testID="foil-set-place"
              style={styles.place}
            />
            <TextButton label="Not now" onPress={() => leave(onClose)} testID="foil-set-close" />
          </Card>
        </Animated.View>
      </View>
    </>
  );
}

/** The mystery building with colour rising through it: `fill` 0 is all silhouette, 1 all colour. */
function UnlockArt({
  set,
  fill,
  pop,
  burst,
  drawn,
}: {
  set: CardSet;
  fill: SharedValue<number>;
  pop: SharedValue<number>;
  burst: SharedValue<number>;
  drawn: SharedValue<number>;
}) {
  const canvas = useCanvasRef();
  const recorded = useCanvasReady(canvas, drawn);
  // Each half is clipped to its side of the line: a whole silhouette underneath would leave its outline showing.
  const mystery = useDerivedValue(() => ({ x: 0, y: 0, width: ART_W, height: ART_H * (1 - fill.value) }));
  const coloured = useDerivedValue(() => ({
    x: 0,
    y: ART_H * (1 - fill.value),
    width: ART_W,
    height: ART_H * fill.value,
  }));
  const won = itemColor(set.reward.id).light;
  const boxStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(fill.value, [0, 1], [colors.sky.soft, won]),
  }));
  const artStyle = useAnimatedStyle(() => ({ transform: [{ scale: 0.94 + 0.06 * pop.value }] }));
  const [mysteryArt, colourArt] = useMemo(() => {
    const box = { id: set.reward.id, x: ART_PAD, y: ART_PAD, width: ART_W - ART_PAD * 2, height: ART_H - ART_PAD * 2 };
    return [itemArtPicture({ ...box, silhouette: colors.ink.DEFAULT }), itemArtPicture(box)];
  }, [set]);
  return (
    <View style={styles.art}>
      <Animated.View className="rounded-tile" style={[StyleSheet.absoluteFill, boxStyle]} />
      <Animated.View style={artStyle}>
        <Canvas ref={canvas} style={styles.art}>
          <Group clip={mystery}>
            <Picture picture={mysteryArt} />
          </Group>
          <Group clip={coloured}>
            <Picture picture={colourArt} />
          </Group>
          <CanvasRecorded recorded={recorded} />
        </Canvas>
      </Animated.View>
      {!REDUCE_MOTION && (
        <View style={styles.burst} pointerEvents="none">
          <ChipBurst t={burst} width={BURST_W} height={BURST_H} palette={PIECES} count={26} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { width: '100%', maxWidth: 360 },
  art: { width: ART_W, height: ART_H },
  burst: {
    position: 'absolute',
    left: (ART_W - BURST_W) / 2,
    top: (ART_H - BURST_H) / 2,
    width: BURST_W,
    height: BURST_H,
  },
  prize: { marginTop: 20 },
  place: { marginTop: 28 },
});
