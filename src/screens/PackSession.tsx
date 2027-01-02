import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  Keyframe,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { CARD_ASPECT } from '../components/card/Card';
import {
  CardStack,
  PHASE_DONE,
  PHASE_PACK,
  PHASE_REVEAL,
  ReadableCardsContext,
  type StackLayout,
  type StackValues,
} from '../components/card/CardStack';
import { CHIP_CENTRE } from '../components/card/FoilWoodChip';
import { NewFoilChip } from '../components/card/NewFoilTag';
import { PackProgress, oneCardSaves } from '../components/card/PackProgress';
import type { Payout } from '../components/card/PackWood';
import { DEAL_CARD_MS, DEAL_STAGGER_MS, dealDurationMs } from '../components/card/summaryDeal';
import { ChipBurst } from '../components/effects/ChipBurst';
import { Glitter } from '../components/effects/Glitter';
import { RevealBackdrop, RevealOverlay, type RevealFxValues } from '../components/effects/RevealFx';
import { MAX_TILT_DEG } from '../components/effects/tilt';
import { BoosterPack } from '../components/pack/BoosterPack';
import { flapTopY, makePackGeometry, packDrop, packFall } from '../components/pack/packGeometry';
import { Feather } from '../components/ui/icons';
import { RARITY_COLOR, rarityTier } from '../data/rarity';
import type { CardSet } from '../data/sets/types';
import { AppText } from '../components/ui/AppText';
import { GlowTag } from '../components/ui/GlowTag';
import { PillButton } from '../components/ui/kit';
import { haptic } from '../lib/haptics';
import { sound } from '../lib/sound';
import { PAYOUT_DELAY_MS } from '../logic/foilPayout';
import { foilSummary, type FoilsShown } from '../logic/foilReveal';
import { COMPLETE_MS, summaryTimes } from '../logic/packProgress';
import { rarityFlags, type PackCard } from '../logic/openPack';
import { packSounds } from '../logic/packSounds';
import { summaryGrid } from '../logic/packSummary';
import { nextPackGuarantee } from '../logic/pity';
import { FOIL_FX, REVEAL_FX, foilBeatAt, teaseFor, trembleAt } from '../logic/revealFx';
import type { PackNews } from '../state/gameLogic';
import { entrance, fadeIn, SPRING } from '../theme/motion';
import { cardShadow, colors, fonts } from '../theme/tokens';

interface Props {
  set: CardSet;
  cards: PackCard[];
  width: number;
  height: number;
  /** Space to keep clear at the bottom (safe area). */
  bottomInset?: number;
  /** Space taken by the screen's header; the torn flap must stay below it. */
  topInset?: number;
  /** Where the header's button or title visibly ends. */
  headerBottom?: number;
  onDone: () => void;
  /** Omitted when the player can't afford another pack. */
  onOpenAnother?: () => void;
  /** Wood cost of another pack, shown on its button. */
  anotherPrice?: number;
  /** What this pack changed in its set (NEW chips, progress, set complete). */
  news?: PackNews;
  /** Every phase change, so the screen knows whether closing skips the reveal. */
  onPhase?: (phase: Phase) => void;
  /** More of the pack's foil Wood may show (the header hides the rest, see `hiddenFoilWood`). */
  onFoilsShown?: (shown: FoilsShown) => void;
  /** The top card's foil pays its Wood into the header; the next `onFoilsShown` ends it. */
  onFoilPayout?: (payout: Payout) => void;
  /** The deal, the confetti and the Legendary meter are over. Keep it stable. */
  onSummaryDone?: () => void;
}

export type Phase = 'sealed' | 'opened' | 'reveal' | 'done';

// Plain function references for worklets to schedule back on the JS thread.
const hapticTick = haptic.tick;
const soundTearGrain = sound.tearGrain;
/** The last card's flick-out (360 ms in CardStack) finishes before the grid deals in. */
const DEAL_DELAY_MS = 380;
/** The summary's card and buttons fade in over the end of the deal. */
const SUMMARY_FADE_MS = 200;
/**
 * Rare and up: the rarity word pops in (a touch past full size, then settles).
 * Part of the reveal ladder, so it keeps its own, bigger pop (see theme/motion).
 */
const LABEL_POP = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.85 }] },
  55: { opacity: 1, transform: [{ scale: 1.06 }], easing: Easing.out(Easing.cubic) },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: Easing.inOut(Easing.quad) },
}).duration(260);
const LABEL_FADE = FadeIn.duration(180);

/** Space kept clear at the bottom for the hint text / buttons. */
const HUD_SPACE = 110;
/** A sealed pack nobody has tried to tear for this long shows the swipe guide. */
const TEAR_HINT_DELAY_MS = 5000;
const CONFETTI = [colors.primary.DEFAULT, colors.accent.DEFAULT, colors.sky.DEFAULT, colors.butter.deep, colors.petal.deep];

/** Between the hint text / buttons and the safe area. */
const HUD_BOTTOM = 28;
/** On a narrower card the NEW chip keeps its size: with large text it would hide the card's name. */
const CHIP_GROWS_FROM = 80;
/** How far a card's chips in the summary reach past its right edge. */
const CHIP_OVERHANG = 14;

function useLayout(width: number, height: number) {
  return useMemo(() => {
    const cy = height / 2;
    // Big pack (~70% of the width), centred while sealed. Room for the torn flap
    // is made by sliding the pack down as it tears (see `drop` below), not by
    // shrinking it.
    const packW = Math.round(Math.min(width * 0.7, 360));
    const geo = makePackGeometry(packW);
    const packTop = cy - geo.height / 2;

    const cardW = Math.floor(Math.min(width * 0.74, 300, (height * 0.6) / CARD_ASPECT));
    const cardH = cardW * CARD_ASPECT;
    const packScale = (packW * 0.86) / cardW;
    const hiddenTop = packTop + geo.tearY + 10;

    const stack: StackLayout = {
      screenW: width,
      screenH: height,
      cardW,
      packScale,
      hiddenDy: hiddenTop + (cardH * packScale) / 2 - cy,
      peekRise: cardH * packScale * 0.42,
      stackDy: -height * 0.02,
    };
    return { geo, packTop, stack };
  }, [width, height]);
}

/**
 * One pack, from sealed to summary. Mounted with a fresh `key` per pack, so
 * every shared value below starts from its initial state without manual resets.
 */
export const PackSession = memo(function PackSession({
  set,
  cards,
  width,
  height,
  bottomInset = 0,
  topInset = 0,
  headerBottom = topInset,
  onDone,
  onOpenAnother,
  anotherPrice,
  news,
  onPhase,
  onFoilsShown,
  onFoilPayout,
  onSummaryDone,
}: Props) {
  const foils = useMemo(() => (news ? foilSummary(cards, news.foil, news.total) : null), [cards, news]);
  const { geo, packTop, stack } = useLayout(width, height);
  /**
   * The summary's progress cards and buttons, and their real heights: they depend on the pack and the
   * font size. Measured once, as separate cards: a second time would hold up the deal.
   */
  const progressBox = useRef<ComponentRef<typeof View>>(null);
  const buttonsBox = useRef<ComponentRef<typeof View>>(null);
  const [heights, setHeights] = useState<{ progress: number; buttons: number } | null>(null);
  const grid = useMemo(
    () =>
      summaryGrid({
        width,
        height,
        cardW: stack.cardW,
        cardH: stack.cardW * CARD_ASPECT,
        count: cards.length,
        headerBottom,
        progressH: heights?.progress ?? 0,
        oneCardSaves: oneCardSaves(foils ? 3 : 2),
        buttonsTop: height - bottomInset - HUD_BOTTOM - (heights?.buttons ?? 0),
      }),
    [width, height, stack, cards.length, headerBottom, bottomInset, heights, foils],
  );
  const [phase, setPhase] = useState<Phase>('sealed');
  const [topIndex, setTopIndex] = useState(0);
  useEffect(() => onPhase?.(phase), [phase, onPhase]);
  /** The pack finished its set: confetti around "Set complete!" once the collection bar is full. */
  const completeClock = useSharedValue(0);
  // First-time pulls get a NEW chip in the summary; a second copy in the same pack doesn't.
  const newSlots = useMemo(() => {
    if (!news) return [];
    const seen = new Set<string>();
    const out: number[] = [];
    cards.forEach((c, i) => {
      if (news.newIds.has(c.item.id) && !seen.has(c.item.id)) {
        seen.add(c.item.id);
        out.push(i);
      }
    });
    return out;
  }, [cards, news]);

  // ── animation state (UI thread) ──────────────────────────────────────────
  const progress = useSharedValue(0);
  const reveal = useSharedValue(0);
  const summary = useSharedValue(0);
  const phaseSV = useSharedValue(PHASE_PACK);
  const top = useSharedValue(0);
  const topAnim = useSharedValue(0);
  const tiltX = useSharedValue(0);
  const tiltY = useSharedValue(0);
  const tearing = useSharedValue(false);
  const packEnabled = useSharedValue(true);
  const enter = useSharedValue(0);
  const float = useSharedValue(0);
  const settled = useSharedValue(0);
  const flash = useSharedValue(0);
  const reduceMotion = useReducedMotion();
  const dealMs = dealDurationMs(cards.length);
  // The deal is the summary's clock: on a busy phone it starts late, and what follows must wait for it.
  const [dealt, setDealt] = useState(false);
  const times = useMemo(
    () =>
      dealt && news
        ? summaryTimes(
            { items: news.after - news.before, foils: foils && news.foil.newFoils.size, completed: news.completed },
            reduceMotion,
          )
        : null,
    [dealt, news, foils, reduceMotion],
  );
  // Rarity celebration (RevealFx) and the tease before an epic/legendary.
  const burst = useSharedValue(0);
  const burstTier = useSharedValue(0);
  const persist = useSharedValue(0);
  const tease = useSharedValue(0);
  const teaseTier = useSharedValue(0);
  const trembleAmt = useSharedValue(0);
  const tremble = useSharedValue(0);
  const gridSV = useSharedValue(grid);
  const fxClock = useSharedValue(0);
  // A foil's own layer: one timer fires all of it (haptic, shimmer, band, sparkles,
  // chip), so it lands as one beat, then waits to start the payout. A flick can call
  // off whatever is still to come.
  const foil = useSharedValue(0);
  const foilBeat = useSharedValue(-1);
  const foilTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(foilTimer.current), []);

  const packTilt = useMemo(() => ({ x: tiltX, y: tiltY }), [tiltX, tiltY]);
  const values: StackValues = useMemo(
    () => ({
      progress,
      reveal,
      summary,
      phase: phaseSV,
      top,
      topAnim,
      packTilt,
      reduceMotion,
      burst,
      foil,
      foilBeat,
      tremble,
      grid: gridSV,
    }),
    [progress, reveal, summary, phaseSV, top, topAnim, packTilt, reduceMotion, burst, foil, foilBeat, tremble, gridSV],
  );
  const fxValues: RevealFxValues = useMemo(
    () => ({ burst, tier: burstTier, persist, foil, tease, teaseTier, clock: fxClock }),
    [burst, burstTier, persist, foil, tease, teaseTier, fxClock],
  );

  // The reveal effects' clock (only while something moves on its own: see
  // RevealFx) and the stack's faint wobble while a legendary waits underneath.
  useFrameCallback((frame) => {
    'worklet';
    if (tease.value > 0 || persist.value > 0) fxClock.set(frame.timeSinceFirstFrame);
    const amt = trembleAmt.value;
    if (amt === 0) {
      if (tremble.value !== 0) tremble.set(0);
      return;
    }
    tremble.set(amt * trembleAt(frame.timeSinceFirstFrame / 1000));
  });

  /**
   * Card `index` just came to the top: play its rarity's moment (REVEAL_FX:
   * haptic rhythm, chime, glow/rays/sparkles) and tease the next card if it's
   * an epic or legendary. A foil adds its own beat (FOIL_FX) once that rhythm
   * is over.
   */
  const celebrate = useCallback(
    (index: number) => {
      const rarity = cards[index].rarity;
      const fx = REVEAL_FX[rarity];
      burstTier.set(rarityTier(rarity));
      burst.set(0);
      burst.set(withTiming(1, { duration: fx.burstMs, easing: Easing.linear }));
      persist.set(withTiming(fx.persistGlow > 0 || fx.persistRays ? 1 : 0, { duration: 400 }));
      haptic.reveal(rarity);
      sound.reveal(rarity);

      // Every card before this one counts, even a foil flicked away before its beat.
      clearTimeout(foilTimer.current);
      foil.set(0);
      onFoilsShown?.(index);
      const { foil: isFoil, foilWood } = cards[index];
      if (isFoil) {
        foilTimer.current = setTimeout(() => {
          // The picture first: the sound holds the JS thread for a moment.
          foilBeat.set(index);
          if (!reduceMotion) foil.set(withTiming(1, { duration: FOIL_FX.burstMs, easing: Easing.linear }));
          haptic[FOIL_FX.haptic]();
          sound.foilShimmer();
          if (foilWood <= 0) return;
          foilTimer.current = setTimeout(() => {
            const from = {
              x: width / 2 + stack.cardW / 2 + CHIP_CENTRE.dx,
              y: height / 2 + stack.stackDy - (stack.cardW * CARD_ASPECT) / 2 + CHIP_CENTRE.dy,
            };
            onFoilPayout?.({ rarity, wood: foilWood, from, index, top });
          }, PAYOUT_DELAY_MS);
        }, foilBeatAt(rarity));
      }

      const next = teaseFor(rarity, cards[index + 1]?.rarity);
      if (next) teaseTier.set(rarityTier(next));
      // Comes in after the burst has had its moment; drops at once on the flick.
      tease.set(
        next ? withDelay(fx.burstMs * 0.6, withTiming(1, { duration: 700 })) : withTiming(0, { duration: 150 }),
      );
      trembleAmt.set(
        next === 'legendary' && !reduceMotion
          ? withDelay(fx.burstMs * 0.6 + 300, withTiming(1, { duration: 900 }))
          : withTiming(0, { duration: 120 }),
      );
    },
    [cards, burst, burstTier, persist, foil, foilBeat, tease, teaseTier, trembleAmt, reduceMotion, onFoilsShown, onFoilPayout, width, height, stack, top],
  );

  // The wrapper art is a Skia canvas whose drawing can reach the screen a second or
  // more after mount (Skia sends it from the busy JS thread), while the pack's labels
  // and the cards' text are native and show at once (#115). So the pack and its
  // cards stay hidden until the art is up, and then it drops in.
  const drawn = useSharedValue(0);
  const [packShown, setPackShown] = useState(false);
  useAnimatedReaction(
    () => drawn.value,
    (now, before) => {
      if (now !== 1 || before === 1) return;
      // Pack physics keep their own springs (theme/motion exception): the drop-in and reveal are the show.
      enter.value = withSpring(1, { stiffness: 120, damping: 13, mass: 0.9 });
      scheduleOnRN(setPackShown, true);
    },
  );
  useEffect(() => {
    if (!packShown) return;
    return sound.preparePack(packSounds(cards, { completed: news?.completed, foilReward: !!news?.foil.reward }));
  }, [packShown, cards, news]);

  useEffect(() => {
    float.value = withRepeat(
      withTiming(1, { duration: 1900, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
  }, [float]);

  // ── JS-side reactions to animation milestones ────────────────────────────
  const handleOpened = useCallback(() => {
    haptic.heavy();
    sound.tearOpen();
    setPhase((p) => (p === 'sealed' ? 'opened' : p));
  }, []);
  const handleClosed = useCallback(() => {
    haptic.light();
    setPhase((p) => (p === 'opened' ? 'sealed' : p));
  }, []);

  const pullOut = useCallback(() => {
    if (phaseSV.value !== PHASE_PACK) return;
    phaseSV.set(PHASE_REVEAL);
    packEnabled.set(false);
    reveal.set(withSpring(1, { stiffness: 130, damping: 15, mass: 0.9 }));
    setPhase('reveal');
    celebrate(0);
  }, [celebrate, packEnabled, phaseSV, reveal]);

  const handleDismiss = useCallback(
    (index: number) => {
      const next = index + 1;
      setTopIndex(next);
      if (next >= cards.length) {
        phaseSV.set(PHASE_DONE);
        setPhase('done');
        clearTimeout(foilTimer.current);
        foil.set(0);
        onFoilsShown?.('cards');
        persist.set(withTiming(0, { duration: 250 }));
        tease.set(0);
        trembleAmt.set(0);
      } else {
        celebrate(next);
      }
    },
    [cards, phaseSV, celebrate, persist, foil, tease, trembleAmt, onFoilsShown],
  );

  // The deal starts here, not with the last flick: only now is the text there to be measured, so
  // the cards have their places before the first one shows.
  const done = phase === 'done';
  useLayoutEffect(() => {
    if (!done) return;
    let progress = 0;
    progressBox.current?.measure((_x, _y, _w, h) => (progress = h));
    buttonsBox.current?.measure((_x, _y, _w, h) => setHeights({ progress, buttons: h }));
  }, [done]);
  useLayoutEffect(() => gridSV.set(grid), [grid, gridSV]);
  useLayoutEffect(() => {
    if (!done) return;
    // A linear clock; each card eases its own landing on it (summaryDeal.ts).
    // No spring: an overshoot here used to throw cards past their slots.
    summary.set(
      withDelay(
        DEAL_DELAY_MS,
        withTiming(1, { duration: reduceMotion ? 0 : dealMs, easing: Easing.linear }, (finished) => {
          'worklet';
          if (finished) scheduleOnRN(setDealt, true);
        }),
      ),
    );
  }, [done, summary, reduceMotion, dealMs]);
  useEffect(() => {
    if (!times || !news?.completed) return;
    // The set's last missing item is in: its own beat once the bar is full.
    const timer = setTimeout(() => {
      haptic.pattern([
        { at: 0, kind: 'heavy' },
        { at: 160, kind: 'success' },
      ]);
      sound.celebrate();
      if (!reduceMotion) completeClock.set(withTiming(1, { duration: COMPLETE_MS, easing: Easing.linear }));
    }, times.complete);
    return () => clearTimeout(timer);
  }, [news, times, reduceMotion, completeClock]);

  /** A soft tick per card landing in the grid; the best (last) one gets its rarity's haptic. */
  const handleLand = useCallback(
    (index: number) => {
      if (index === cards.length - 1) haptic.reveal(cards[index].rarity);
      else haptic.tick();
    },
    [cards],
  );

  // Haptic "teeth" while tearing: one tick per ~8% of travel.
  useAnimatedReaction(
    () => Math.floor(progress.value * 12),
    (step, prev) => {
      if (prev !== null && step !== prev && tearing.value) scheduleOnRN(hapticTick);
    },
  );

  // The rip's sound: a grain each time the tear line moves on under the finger (twice
  // as fine as the haptic teeth), so it follows the drag's speed and direction.
  useAnimatedReaction(
    () => Math.floor(progress.value * 24),
    (step, prev) => {
      if (prev !== null && step !== prev && tearing.value) scheduleOnRN(soundTearGrain);
    },
  );

  // Open/closed with hysteresis so the state doesn't flap around the threshold.
  useAnimatedReaction(
    () => (progress.value >= 0.995 ? 2 : progress.value <= 0.5 ? 0 : 1),
    (zone, prev) => {
      if (prev === null || zone === prev) return;
      if (zone === 2) {
        flash.value = withSequence(
          withTiming(1, { duration: 110 }),
          withTiming(0, { duration: 750, easing: Easing.out(Easing.quad) }),
        );
        settled.value = withDelay(500, withTiming(1, { duration: 1500 }));
        scheduleOnRN(handleOpened);
      } else if (prev === 2) {
        settled.value = withTiming(0, { duration: 150 });
      }
      if (zone === 0 && prev !== null) scheduleOnRN(handleClosed);
    },
  );

  // Glitter gushes while tearing, eases to a trickle once open, stops on reveal.
  const glitterPower = useDerivedValue(() =>
    Math.max(0, (1 - reveal.value * 1.6) * (1 - 0.62 * settled.value)),
  );

  // How far the pack slides down so the rising flap never pokes into the header.
  // A pure function of tear progress: it tracks the finger 1:1, springs back with
  // the flap on reseal, and holds once open. Capped so the pack's bottom stays
  // above the hint text.
  const safeTop = topInset + 12;
  const maxDrop = Math.max(0, height - bottomInset - HUD_SPACE - (packTop + geo.height));
  const drop = useDerivedValue(() => {
    return packDrop(packTop + flapTopY(progress.value, geo.width, geo.tearY), safeTop, maxDrop);
  });
  const openFlapTop = packTop + flapTopY(1, geo.width, geo.tearY);
  const fallHeight = packFall(height, openFlapTop + packDrop(openFlapTop, safeTop, maxDrop));

  // ── transforms shared by the pack and the cards inside it ────────────────
  const packStyle = useAnimatedStyle(() => {
    const r = Math.min(1, Math.max(0, reveal.value));
    const hold = 1 - r;
    const fall = (1 - enter.value) * -height * 0.8 + r * fallHeight;
    return {
      opacity: drawn.value,
      transform: [
        { translateY: fall + drop.value + (float.value - 0.5) * 9 * hold },
        { perspective: 800 },
        { rotateX: `${-tiltY.value * MAX_TILT_DEG * hold}deg` },
        { rotateY: `${tiltX.value * MAX_TILT_DEG * hold}deg` },
        { rotateZ: `${(1 - enter.value) * -10 + r * 7}deg` },
      ],
    };
  });

  const cardsStyle = useAnimatedStyle(() => {
    const r = Math.min(1, Math.max(0, reveal.value));
    const hold = 1 - r;
    return {
      opacity: drawn.value,
      transform: [
        {
          translateY:
            ((1 - enter.value) * -height * 0.8 + drop.value + (float.value - 0.5) * 9) * hold,
        },
        { perspective: 800 },
        { rotateX: `${-tiltY.value * MAX_TILT_DEG * hold}deg` },
        { rotateY: `${tiltX.value * MAX_TILT_DEG * hold}deg` },
        { rotateZ: `${(1 - enter.value) * -10 * hold}deg` },
      ],
    };
  });

  // The pack's back wall, visible through the opening behind the cards.
  const backStyle = useAnimatedStyle(() => {
    const r = Math.min(1, Math.max(0, reveal.value));
    return {
      opacity: progress.value > 0.01 ? 1 : 0,
      transform: [{ translateY: r * fallHeight }, { rotateZ: `${r * 7}deg` }],
    };
  });

  const actionsStyle = useAnimatedStyle(() => ({
    opacity: reduceMotion ? 1 : Math.max(0, 1 - ((1 - summary.value) * dealMs) / SUMMARY_FADE_MS),
  }));

  const packLeft = (width - geo.width) / 2;
  // This pack was bought with its set's guarantee due: the sealed pack says so.
  const guarantee = news ? nextPackGuarantee(news.pity.before) : null;
  const best = cards[cards.length - 1].rarity;
  const hasFoil = cards.some((c) => c.foil);
  const current = cards[Math.min(topIndex, cards.length - 1)];
  const cardCount = `Card ${Math.min(topIndex + 1, cards.length)} of ${cards.length}`;
  /** The chips on a small card in the summary, as their card lands. */
  const mw = stack.cardW * grid.scale;
  const mh = mw * CARD_ASPECT;
  // Where the top card of the revealed stack sits (CardStack centres cards on the screen).
  const fxLayout = {
    width,
    height,
    cx: width / 2,
    cy: height / 2 + stack.stackDy,
    cardW: stack.cardW,
    cardH: stack.cardW * CARD_ASPECT,
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      {(phase === 'reveal' || phase === 'done') && (
        <RevealBackdrop values={fxValues} {...fxLayout} reduceMotion={reduceMotion} />
      )}
      {/* cards (and the pack's back wall) sit behind the wrapper front */}
      <Animated.View style={[StyleSheet.absoluteFill, cardsStyle]} pointerEvents="box-none">
        <Animated.View
          pointerEvents="none"
          style={[
            styles.packBack,
            {
              left: packLeft + 2,
              top: packTop + geo.tearY - 5,
              width: geo.width - 4,
              height: geo.height - geo.tearY + 3,
            },
            backStyle,
          ]}
        />
        <ReadableCardsContext value={phase === 'done' ? 'all' : phase === 'reveal' ? topIndex : 'none'}>
          <CardStack
            cards={cards}
            layout={stack}
            values={values}
            newFoils={news?.foil.newFoils}
            foilTotal={set.items.length}
            onPullOut={pullOut}
            onDismiss={handleDismiss}
            onLand={handleLand}
          />
        </ReadableCardsContext>
      </Animated.View>
      {(phase === 'reveal' || phase === 'done') && (
        <RevealOverlay values={fxValues} {...fxLayout} reduceMotion={reduceMotion} />
      )}

      <Animated.View style={[StyleSheet.absoluteFill, packStyle]} pointerEvents="box-none">
        <View style={{ position: 'absolute', left: packLeft, top: packTop }}>
          <BoosterPack
            geo={geo}
            set={set}
            progress={progress}
            tilt={packTilt}
            tearing={tearing}
            enabled={packEnabled}
            onTakeCards={pullOut}
            drawn={drawn}
          />
          {phase === 'sealed' && packShown && <TearGuide width={geo.width} y={geo.tearY} progress={progress} />}
          {phase === 'sealed' && packShown && guarantee && (
            <GuaranteedChip guarantee={guarantee} width={geo.width} progress={progress} />
          )}
        </View>
      </Animated.View>

      <Glitter
        originX={packLeft}
        originY={packTop + geo.tearY}
        originDy={drop}
        span={geo.width}
        progress={progress}
        power={glitterPower}
        rarities={rarityFlags(cards)}
        hasFoil={hasFoil}
        flash={flash}
        flashColor={RARITY_COLOR[best].main}
      />

      {heights !== null &&
        cards.map((_, i) => {
          const isNew = newSlots.includes(i);
          const isNewFoil = news?.foil.newFoils.has(i);
          if (!isNew && !isNewFoil) return null;
          const slot = grid.slots[i];
          return (
            <CardChips
              key={i}
              summary={summary}
              landed={(i * DEAL_STAGGER_MS + DEAL_CARD_MS * 0.7) / dealMs}
              right={width / 2 - slot.x - mw / 2 - CHIP_OVERHANG}
              top={height / 2 + slot.y - mh / 2 - 10}
            >
              {isNew && (
                <View style={styles.newChip} testID={`new-card-${i}`}>
                  <AppText
                    weight="heavy"
                    tone="white"
                    className="text-xs"
                    maxFontSizeMultiplier={mw < CHIP_GROWS_FROM ? 1 : undefined}
                  >
                    NEW
                  </AppText>
                </View>
              )}
              {isNewFoil && <NewFoilChip room={mw + CHIP_OVERHANG} testID={`new-foil-${i}`} />}
            </CardChips>
          );
        })}

      <View style={[styles.hud, { bottom: bottomInset + HUD_BOTTOM }]} pointerEvents="box-none">
        {phase === 'sealed' && packShown && (
          <Animated.View entering={fadeIn()}>
            <AppText tone="soft" className="text-sm text-center" style={styles.hintLines}>
              <AppText weight="strong" className="text-sm">
                Swipe along the top edge, left to right,
              </AppText>{' '}
              to tear it open.{'\n'}Press and drag the pack to tilt it.
            </AppText>
          </Animated.View>
        )}
        {phase === 'opened' && (
          <AppText tone="soft" className="text-sm text-center" style={styles.hintLines}>
            <AppText weight="strong" className="text-sm">
              Tap the pack
            </AppText>{' '}
            to take the cards out.{'\n'}Swipe the top edge back to reseal.
          </AppText>
        )}
        {phase === 'reveal' && (
          <>
            {/* The card itself shows its name, rarity and foil chips, and reads them out (`CardLabel`),
                so this line only counts, in the rarity's colour. */}
            <Animated.Text
              key={topIndex}
              entering={entrance(REVEAL_FX[current.rarity].pop && !reduceMotion ? LABEL_POP : LABEL_FADE)}
              style={[styles.cardCount, { color: RARITY_COLOR[current.rarity].dark }]}
              testID="reveal-card-count"
            >
              {cardCount}
            </Animated.Text>
            <AppText tone="soft" className="text-sm text-center" style={styles.hintLines}>
              Drag to tilt · flick or tap for next
            </AppText>
          </>
        )}
        {phase === 'done' && (
          // Fades in as the last card lands, so the buttons don't compete with the deal.
          <Animated.View style={[styles.actions, { gap: grid.space }, actionsStyle]}>
            {news && (
              <View ref={progressBox} style={styles.progress} testID="pack-set-progress">
                <PackProgress
                  news={news}
                  title={news.completed ? `${set.name} complete!` : undefined}
                  foils={foils}
                  oneCard={grid.oneCard}
                  times={times}
                  onDone={onSummaryDone}
                />
                {news.completed && !reduceMotion && (
                  // In front of the card, and there from the start: a canvas takes too long to draw for its one second.
                  <View style={styles.progressBurst} pointerEvents="none">
                    <ChipBurst t={completeClock} width={260} height={120} palette={CONFETTI} count={22} />
                  </View>
                )}
              </View>
            )}
            <View ref={buttonsBox} style={styles.buttons}>
              {onOpenAnother && (
                // Secondary on purpose: placing the pulls is the main next step, spending again is optional.
                <PillButton
                  label="Open another"
                  variant="outline"
                  price={anotherPrice}
                  icon="refresh-cw"
                  onPress={onOpenAnother}
                  testID="open-another"
                />
              )}
              <PillButton label="Go to my city" icon="check" onPress={onDone} testID="pack-done" />
            </View>
          </Animated.View>
        )}
      </View>
    </View>
  );
});

interface CardChipsProps {
  /** The deal's clock, 0 to 1. */
  summary: SharedValue<number>;
  /** When on that clock this card has landed. */
  landed: number;
  right: number;
  top: number;
  children: React.ReactNode;
}

/** One card's marks in the summary. They pop once the card is there, however late the deal starts. */
function CardChips({ summary, landed, right, top, children }: CardChipsProps) {
  const reduceMotion = useReducedMotion();
  const shown = useSharedValue(0);
  useAnimatedReaction(
    () => summary.value >= landed,
    (is, was) => {
      if (is && !was) shown.value = reduceMotion ? 1 : withSpring(1, SPRING.pop);
    },
  );
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, shown.value),
    transform: [{ scale: 0.9 + 0.1 * shown.value }],
  }));
  return (
    <Animated.View pointerEvents="none" style={[styles.chips, { right, top }, style]}>
      {children}
    </Animated.View>
  );
}

/**
 * A finger-sized guide that glides along the tear line, left to right, when a
 * sealed pack sits untouched for a few seconds: the tear is a gesture with no
 * button, so a new player needs to see where and which way. Gone as soon as a
 * tear starts.
 */
function TearGuide({ width, y, progress }: { width: number; y: number; progress: SharedValue<number> }) {
  const reduceMotion = useReducedMotion();
  const shown = useSharedValue(0);
  const t = useSharedValue(0);
  useEffect(() => {
    const timer = setTimeout(() => {
      shown.set(withTiming(1, { duration: 300 }));
      if (!reduceMotion) {
        t.set(
          withRepeat(
            withSequence(
              withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.cubic) }),
              withDelay(450, withTiming(0, { duration: 0 })),
            ),
            -1,
            false,
          ),
        );
      }
    }, TEAR_HINT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [shown, t, reduceMotion]);
  const style = useAnimatedStyle(() => {
    const travel = reduceMotion ? 0.5 : t.value;
    // Fades in and out at the ends of each glide; hidden once the player starts tearing.
    const ends = reduceMotion ? 1 : Math.min(1, Math.sin(Math.PI * travel) * 2.2);
    return {
      opacity: shown.value * ends * (progress.value > 0.02 ? 0 : 1),
      transform: [{ translateX: 8 + travel * (width - 60) }, { translateY: y - 22 }],
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.tearGuide, style]} testID="tear-guide">
      <Feather name="arrow-right" size={20} color={colors.accent.DEFAULT} />
    </Animated.View>
  );
}

/**
 * Above a sealed pack whose guarantee is due: what this pack is sure to hold. It rides with the
 * pack (so it waits for the wrapper art with it, #115) and steps aside once a tear starts.
 */
function GuaranteedChip({
  guarantee,
  width,
  progress,
}: {
  guarantee: 'legendary' | 'epic';
  width: number;
  progress: SharedValue<number>;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: withTiming(progress.value > 0.02 ? 0 : 1, { duration: 150 }),
  }));
  return (
    <Animated.View pointerEvents="none" style={[styles.guaranteed, { width }, style]}>
      <GlowTag variant={`guaranteed-${guarantee}`} testID="pack-guaranteed" />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  packBack: {
    position: 'absolute',
    backgroundColor: '#B9C9C2',
    borderTopWidth: 2,
    borderColor: '#E3EFEA',
    borderRadius: 4,
  },
  hud: {
    position: 'absolute',
    left: 24,
    right: 24,
    alignItems: 'center',
    minHeight: 64,
    justifyContent: 'flex-end',
  },
  hintLines: {
    lineHeight: 21,
  },
  /** One card's marks, in its top right corner: NEW, and "New foil" under it or in its place. */
  // The gap keeps the lower one clear of the card's name.
  chips: { position: 'absolute', alignItems: 'flex-end', gap: 6 },
  newChip: {
    backgroundColor: colors.accent.DEFAULT,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: 2,
    borderColor: colors.card,
  },
  progress: {
    alignItems: 'center',
  },
  progressBurst: {
    position: 'absolute',
    top: -40,
    width: 260,
    height: 120,
    alignSelf: 'center',
  },
  guaranteed: {
    position: 'absolute',
    top: -36,
    left: 0,
    alignItems: 'center',
  },
  tearGuide: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
    ...cardShadow,
  },
  cardCount: {
    fontFamily: fonts.heavy,
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 4,
  },
  actions: { alignSelf: 'stretch' },
  buttons: { gap: 10 },
});
