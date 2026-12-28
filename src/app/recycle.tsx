import { router, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView, View, type ScrollViewInstance, type ViewInstance } from 'react-native';
import Animated, { Easing, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';

import { ChipBurst } from '../components/effects/ChipBurst';
import { RecycleModal } from '../components/recycle/RecycleModal';
import { SpareRow } from '../components/recycle/SpareRow';
import { AppText } from '../components/ui/AppText';
import { MaterialCommunityIcons } from '../components/ui/icons';
import { Card, IconButton, PillButton, WoodPill } from '../components/ui/kit';
import { PineScene } from '../components/ui/PineScene';
import { Tap } from '../components/ui/Tap';
import { toast } from '../components/ui/toast';
import { useFitsBeside } from '../components/ui/useFitsBeside';
import { getItem } from '../data/items';
import type { ItemId } from '../data/sets/types';
import { haptic } from '../lib/haptics';
import { sound } from '../lib/sound';
import {
  fittingPicks,
  pickedCards,
  recycleLabel,
  spareSections,
  stepPick,
  withQuickPicks,
  type Wanted,
} from '../logic/recycle';
import { quickPicks, recycleWood, type RecyclePick } from '../state/gameLogic';
import { recycleErrorMessage } from '../state/messages';
import { useGameStore } from '../state/useGameStore';
import { REDUCE_MOTION, fadeIn, riseIn } from '../theme/motion';
import { colors } from '../theme/tokens';

const BURST = 240;
const BURST_MS = 900;
const WOOD_CHIPS = [colors.wood.DEFAULT, colors.wood.light, colors.wood.grain, colors.wood.dark];

/** Opened straight from a link there is no screen to go back to. */
const goBack = () => (router.canGoBack() ? router.back() : router.replace('/city'));

/**
 * Recycle spare cards for Wood (#203; from the City's detail card and Profile's
 * Collection). A normal page, not a form sheet: Android would put a sheet's
 * pinned button off-screen. The server decides (`recycleCards`), and a lost
 * answer is checked by the store: this page never sends anything twice.
 */
export default function RecycleScreen() {
  const insets = useSafeAreaInsets();
  const balanceBeside = useFitsBeside();
  const reduceMotion = useReducedMotion();
  const cards = useGameStore(
    useShallow((s) => ({ collection: s.collection, city: s.city, placedElsewhere: s.placedElsewhere })),
  );
  const balance = useGameStore((s) => s.balance);
  const recycleCards = useGameStore((s) => s.recycleCards);
  const { item: linked } = useLocalSearchParams<{ item?: string }>();

  const sections = useMemo(() => spareSections(cards), [cards]);
  const [wanted, setWanted] = useState<Wanted>({});
  const picks = useMemo(() => fittingPicks(sections, wanted), [sections, wanted]);
  const picked = useMemo(() => new Map(picks.map((p) => [p.itemId, p.cards])), [picks]);
  const total = pickedCards(picks);
  const canSelect = quickPicks(cards).length > 0;

  const [confirming, setConfirming] = useState<RecyclePick[] | null>(null);
  const [busy, setBusy] = useState(false);
  const burst = useSharedValue(0);

  // From the City: bring that item's row to the top, once.
  const scroll = useRef<ScrollViewInstance>(null);
  const content = useRef<ViewInstance>(null);
  const linkedRow = useRef<ViewInstance>(null);
  const top = insets.top + 12;
  useEffect(() => {
    if (!linked) return;
    const frame = requestAnimationFrame(() => {
      if (!content.current) return;
      linkedRow.current?.measureLayout(content.current, (_x, y) => {
        scroll.current?.scrollTo({ y: Math.max(0, y - top), animated: !REDUCE_MOTION });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [linked, top]);

  // A screen reader stays on the button it tapped and wouldn't say the new count.
  const announce = (id: ItemId, n: number, spare: number) =>
    AccessibilityInfo.announceForAccessibility(`${n} of ${spare} ${getItem(id)?.name}`);
  const step = useCallback(
    (id: ItemId, spare: number, by: 1 | -1) => {
      const next = stepPick(wanted, id, spare, by);
      setWanted(next);
      announce(id, next[id] ?? 0, spare);
    },
    [wanted],
  );
  const pickAll = useCallback((id: ItemId, spare: number) => {
    setWanted((cur) => ({ ...cur, [id]: spare }));
    announce(id, spare, spare);
  }, []);

  const confirm = async () => {
    if (!confirming || busy) return;
    setBusy(true);
    const res = await recycleCards(confirming);
    setBusy(false);
    setConfirming(null);
    // Signed in or out meanwhile: it's not this player's purchase.
    if (!res.ok && res.reason === 'account_changed') return;
    if (!res.ok) {
      haptic.warning();
      // No title of its own: after a lost answer nobody knows yet whether it failed.
      toast.warning(recycleErrorMessage(res.reason), { id: 'recycle' });
      return;
    }
    setWanted({});
    haptic.success();
    sound.celebrate();
    burst.set(0);
    burst.set(withTiming(1, { duration: BURST_MS, easing: Easing.linear }));
    if (res.late) {
      toast.success('Cards recycled', { id: 'recycle', description: 'The connection dropped, but your Wood is here.' });
    }
  };

  const wood = (
    <View className={balanceBeside ? '' : 'self-start mt-3'}>
      {!reduceMotion && (
        <View
          pointerEvents="none"
          className="absolute items-center justify-center"
          style={{ left: '50%', top: '50%', marginLeft: -BURST / 2, marginTop: -BURST / 2, width: BURST, height: BURST }}
        >
          <ChipBurst t={burst} width={BURST} height={BURST} palette={WOOD_CHIPS} />
        </View>
      )}
      <WoodPill balance={balance} compact />
    </View>
  );

  return (
    <View className="flex-1 bg-canvas">
      <ScrollView
        ref={scroll}
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 24 }}
        showsVerticalScrollIndicator={false}
      >
        <View ref={content} collapsable={false} className="px-6" style={{ paddingTop: top }}>
          <View className="flex-row items-center">
            <IconButton icon="chevron-left" onPress={goBack} accessibilityLabel="Back" testID="recycle-back" />
            <AppText weight="heavy" className="text-2xl flex-1 ml-3" accessible accessibilityRole="header">
              Recycle
            </AppText>
            {balanceBeside && wood}
          </View>
          {!balanceBeside && wood}

          {sections.length === 0 ? (
            <Animated.View entering={fadeIn()} className="mt-5">
              <EmptyState />
            </Animated.View>
          ) : (
            <>
              <AppText tone="soft" className="text-sm mt-4" accessible>
                Turn spare cards into Wood. You keep one of each, all your foils and everything you’ve built.
              </AppText>
              <View className="flex-row flex-wrap mt-4" style={{ gap: 8 }}>
                {canSelect && (
                  <SmallButton
                    label="Select spares"
                    a11yLabel="Select common to rare spares"
                    onPress={() => setWanted((cur) => withQuickPicks(cards, cur))}
                    testID="recycle-select"
                  />
                )}
                {total > 0 && <SmallButton label="Clear" onPress={() => setWanted({})} testID="recycle-clear" />}
              </View>
              {sections.map(({ set, rows }, i) => (
                <Animated.View key={set.id} entering={riseIn(i * 60)} className="mt-5">
                  <AppText weight="heavy" className="text-base mb-2" accessible accessibilityRole="header">
                    {set.name}
                  </AppText>
                  <Card className="px-2 py-1">
                    {rows.map((row, r) => (
                      <View key={row.item.id} className={r > 0 ? 'border-t border-line' : ''}>
                        <SpareRow
                          ref={row.item.id === linked ? linkedRow : undefined}
                          row={row}
                          picked={picked.get(row.item.id) ?? 0}
                          highlighted={row.item.id === linked}
                          onStep={step}
                          onAll={pickAll}
                        />
                      </View>
                    ))}
                  </Card>
                </Animated.View>
              ))}
            </>
          )}
        </View>
      </ScrollView>
      {/* Opaque strip behind the status bar, as in Screen. */}
      <View className="absolute top-0 left-0 right-0 bg-canvas" style={{ height: insets.top }} pointerEvents="none" />

      {sections.length > 0 && (
        <View className="px-6 pt-3 bg-canvas" style={{ paddingBottom: Math.max(insets.bottom, 14) + 6 }}>
          <PillButton
            label={recycleLabel(total, recycleWood(picks))}
            disabled={total === 0 || busy}
            onPress={() => setConfirming(picks)}
            testID="recycle-submit"
          />
        </View>
      )}

      <RecycleModal picks={confirming} busy={busy} onConfirm={() => void confirm()} onCancel={() => setConfirming(null)} />
    </View>
  );
}

function SmallButton({
  label,
  a11yLabel,
  onPress,
  testID,
}: {
  label: string;
  a11yLabel?: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Tap
      onPress={onPress}
      haptics="tick"
      hitSlop={6}
      accessibilityLabel={a11yLabel}
      testID={testID}
      className="rounded-full px-4 py-2 border-2 bg-card border-line"
    >
      <AppText weight="strong" tone="primary" className="text-sm">
        {label}
      </AppText>
    </Tap>
  );
}

function EmptyState() {
  return (
    <Card className="px-2.5 pt-2.5 pb-6 items-center" testID="recycle-empty">
      <PineScene>
        <MaterialCommunityIcons name="recycle" size={30} color={colors.accent.dark} />
      </PineScene>
      <AppText weight="heavy" className="text-lg mt-3 px-2.5 text-center" accessible>
        No spare cards yet
      </AppText>
      <AppText tone="soft" className="text-sm mt-1 px-2.5 text-center" accessible>
        A spare is an extra copy that isn’t a foil and isn’t built in a city.
      </AppText>
    </Card>
  );
}
