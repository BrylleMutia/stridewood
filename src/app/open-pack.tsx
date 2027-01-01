import { router } from 'expo-router';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PackWood, type Payout } from '../components/card/PackWood';
import { FoilSetUnlockedModal } from '../components/foil/FoilSetUnlockedModal';
import { AppText } from '../components/ui/AppText';
import { IconButton, PillButton } from '../components/ui/kit';
import { toast } from '../components/ui/toast';
import { useFitsBeside } from '../components/ui/useFitsBeside';
import { getListing } from '../data/sets';
import { bestToPlace, hiddenFoilWood, type FoilsShown } from '../logic/foilReveal';
import { PackSession, type Phase } from '../screens/PackSession';
import { buyErrorMessage } from '../state/messages';
import { useGameStore } from '../state/useGameStore';

/**
 * Full-screen pack opening. The pack was already paid for and its cards
 * already added to the collection by the server in `buyPack`, so closing early
 * loses nothing.
 */
/** Close button / title / balance row, plus its top margin. */
const HEADER_HEIGHT = 64;
const HEADER_SIDE = 24;
const HEADER_TOP = 10;
/** The close button; with large text the title is taller. */
const HEADER_ROW = 44;

export default function OpenPackScreen() {
  const insets = useSafeAreaInsets();
  const fitsBeside = useFitsBeside();
  const pending = useGameStore((s) => s.pendingPack);
  const balance = useGameStore((s) => s.balance);
  const buyPack = useGameStore((s) => s.buyPack);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);

  const [headerRow, setHeaderRow] = useState(HEADER_ROW);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((prev) => (prev && prev.width === width && prev.height === height ? prev : { width, height }));
  }, []);

  const listing = getListing(pending?.setId);
  // Where the session is: closing before the summary skips the reveal, so say the cards are safe.
  const phase = useRef<Phase>('sealed');
  const onPhase = useCallback((p: Phase) => {
    phase.current = p;
  }, []);
  // Whose foil Wood the header may show, for one purchase: "Open another" brings a new
  // pack and its balance in one render, and that one starts with every foil hidden.
  const nonce = pending?.nonce;
  const [foils, setFoils] = useState<{ nonce?: number; shown: FoilsShown; payout?: Payout }>({ shown: 0 });
  const onFoilsShown = useCallback((shown: FoilsShown) => setFoils({ nonce, shown }), [nonce]);
  const closing = useRef(false);
  const onFoilPayout = useCallback((payout: Payout) => {
    if (!closing.current) setFoils((f) => ({ ...f, payout }));
  }, []);
  // This pack finished its foil set: the celebration opens once the summary is over, and
  // `done` keeps it from playing again. Per purchase, like the foils above.
  const reward = pending?.news.foil.reward ?? null;
  const [unlock, setUnlock] = useState<{ nonce?: number; stage: 'open' | 'done' } | null>(null);
  const stage = unlock?.nonce === nonce ? unlock?.stage : undefined;
  const showUnlock = useCallback(() => {
    if (reward && !closing.current) setUnlock((u) => (u?.nonce === nonce ? u : { nonce, stage: 'open' }));
  }, [reward, nonce]);
  const endUnlock = useCallback(() => setUnlock({ nonce, stage: 'done' }), [nonce]);
  const close = useCallback(() => {
    // The screen slides out for a moment: a payout stops now, on its final number.
    closing.current = true;
    setFoils((f) => (f.payout && typeof f.shown === 'number' ? { nonce: f.nonce, shown: f.shown + 1 } : f));
    if (phase.current !== 'done') {
      toast.success('Your cards are safe', {
        id: 'pack-closed',
        description: 'They’re already in your collection, ready to build.',
        // A title and a full sentence take longer to read than the default 4 s.
        duration: 6000,
      });
    }
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, []);

  // Stable props for PackSession, so its memo holds: a foil's Wood arriving in the header
  // must not re-render the whole pack scene, or the number and the chip trail their beat.
  const cards = pending?.cards;
  const goToCity = useCallback(() => {
    // Close the pack screen (and the set page under it) first, then switch
    // tabs. Navigating straight to /city would stack a second copy of the
    // tabs on top of this modal. The City selects the building just won, or the
    // pack's best building or prop, so the player can place it straight away.
    closing.current = true;
    if (router.canDismiss()) router.dismissAll();
    const focus = cards && bestToPlace(cards, reward);
    router.navigate(focus ? { pathname: '/city', params: { focus } } : '/city');
  }, [cards, reward]);
  const placeReward = useCallback(() => {
    endUnlock();
    goToCity();
  }, [endUnlock, goToCity]);
  const listingId = listing?.id;
  const origin = useMemo(() => ({ x: HEADER_SIDE, y: insets.top + HEADER_TOP }), [insets.top]);
  const openAnother = useCallback(async () => {
    if (!listingId) return;
    // Tapped before the prize has been shown: it comes first, the next pack can wait.
    if (reward && !stage) {
      showUnlock();
      return;
    }
    // A quick second tap can reach this only after the next pack is there, when the phone is busy.
    if (useGameStore.getState().pendingPack?.nonce !== nonce) return;
    const result = await buyPack(listingId);
    // Signed in or out meanwhile: it's not this player's purchase. A second tap: the first one is on its way.
    if (!result.ok && (result.reason === 'account_changed' || result.reason === 'already_buying')) return;
    if (!result.ok && result.reason === 'delivered_late') {
      toast.success('Pack bought', { id: 'buy-error', description: buyErrorMessage(result.reason) });
    } else if (!result.ok) {
      toast.error('Couldn’t open another', { id: 'buy-error', description: buyErrorMessage(result.reason) });
    }
  }, [buyPack, listingId, nonce, reward, stage, showUnlock]);

  if (!pending || !listing?.set) {
    return (
      <View className="flex-1 bg-mint-soft items-center justify-center px-10">
        <AppText weight="strong" className="text-base text-center">
          No pack to open
        </AppText>
        <PillButton label="Back to the shop" onPress={close} style={{ marginTop: 16, alignSelf: 'stretch' }} />
      </View>
    );
  }

  const canAfford = balance >= listing.price;
  const current = foils.nonce === nonce ? foils : null;
  const hidden = hiddenFoilWood(pending.cards, reward, stage === 'done' ? 'all' : (current?.shown ?? 0));

  return (
    <View className="flex-1 bg-mint-soft" onLayout={onLayout}>
      {size && (
        <PackSession
          // A new key per purchase remounts the session and resets every animation.
          key={pending.nonce}
          set={listing.set}
          cards={pending.cards}
          width={size.width}
          height={size.height}
          bottomInset={insets.bottom}
          topInset={insets.top + HEADER_HEIGHT}
          headerBottom={origin.y + headerRow}
          onDone={goToCity}
          news={pending.news}
          onPhase={onPhase}
          onFoilsShown={onFoilsShown}
          onFoilPayout={onFoilPayout}
          onSummaryDone={showUnlock}
          onOpenAnother={canAfford ? openAnother : undefined}
          anotherPrice={listing.price}
        />
      )}

      <View
        className="absolute flex-row items-center"
        style={{ left: HEADER_SIDE, right: HEADER_SIDE, top: origin.y }}
        onLayout={(e) => setHeaderRow(e.nativeEvent.layout.height)}
        pointerEvents="box-none"
      >
        <IconButton icon="x" onPress={close} accessibilityLabel="Close" testID="close-pack" />
        <View className="flex-1 items-center" pointerEvents="none">
          <AppText tone="soft" className="text-xs">
            Booster pack
          </AppText>
          {/* One line: a second one would lie over the pack and the cards. So it hardly grows, and
              not at all where "Blossom Gardens" would be cut off beside the balance. */}
          <AppText
            weight="heavy"
            className={fitsBeside ? 'text-lg' : 'text-base'}
            numberOfLines={1}
            maxFontSizeMultiplier={fitsBeside ? 1.2 : 1}
            accessibilityRole="header"
          >
            {listing.name}
          </AppText>
        </View>
        <PackWood
          balance={balance - hidden}
          payout={current?.payout ?? null}
          hasFoil={pending.cards.some((c) => c.foilWood > 0)}
          origin={origin}
          width={size?.width ?? 0}
          // The header's logs never fly below the middle of the screen.
          height={(size?.height ?? 0) / 2}
        />
      </View>

      {reward && (
        <FoilSetUnlockedModal
          visible={stage === 'open'}
          set={listing.set}
          wood={reward.wood}
          onPlace={placeReward}
          onClose={endUnlock}
        />
      )}
    </View>
  );
}
