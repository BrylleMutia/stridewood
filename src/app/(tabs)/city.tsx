import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView, View, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import Animated, { FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';

import { CityMap, type CityMapHandle, type MapPoint } from '../../components/city/CityMap';
import { CONTROLS_WIDTH, DetailCard, type CardAction } from '../../components/city/DetailCard';
import { ExpandConfirm } from '../../components/city/ExpandConfirm';
import { FootprintShape } from '../../components/city/FootprintShape';
import { PLACE_BUTTONS } from '../../components/city/PlaceButtons';
import { ResidentCount } from '../../components/city/ResidentCount';
import { ItemPicture } from '../../components/items/ItemPicture';
import { AppText } from '../../components/ui/AppText';
import { Feather, MaterialCommunityIcons } from '../../components/ui/icons';
import { Card, Meta, WoodPill } from '../../components/ui/kit';
import { Popover } from '../../components/ui/Popover';
import { Tap } from '../../components/ui/Tap';
import { WalletSpot } from '../../components/ui/WalletSpot';
import { dismissToast, toast } from '../../components/ui/toast';
import { ALL_ITEMS, footprintLabel, itemColor } from '../../data/items';
import type { ItemDef, ItemId } from '../../data/sets/types';
import { haptic } from '../../lib/haptics';
import { sound } from '../../lib/sound';
import {
  hintText,
  next,
  shown,
  START,
  toastText,
  type BuildEvent,
  type BuildToast,
  type CardButton,
  type Shown,
  type Todo,
} from '../../logic/buildMode';
import { cardRowRestarts } from '../../logic/cardRow';
import { ACTION_ROW, actionRows } from '../../logic/detailCard';
import { expandCardHeight } from '../../logic/expandCard';
import { buttonArea, tiles, type Lot } from '../../logic/placePreview';
import { residentsOf, residentsOut } from '../../logic/residents';
import {
  activeCityOf,
  available,
  boundsOf,
  cityDisplayName,
  expandableSides,
  grownSizeLabel,
  inventoryA11yLabel,
  lotsCovered,
  type CitySide,
} from '../../state/gameLogic';
import { expandErrorMessage } from '../../state/messages';
import { useGameStore } from '../../state/useGameStore';
import { useScreenStore } from '../../state/useScreenStore';
import { LAYOUT, riseIn } from '../../theme/motion';
import { cardShadow, colors } from '../../theme/tokens';

const ITEMS: Record<ItemId, ItemDef> = Object.fromEntries(ALL_ITEMS.map((i) => [i.id, i])) as Record<ItemId, ItemDef>;
const RARITY_RANK: Record<ItemDef['rarity'], number> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4 };
/** One inventory tile (58 art + padding + border) plus the gap after it. */
const INVENTORY_STRIDE = 76;
/** The round buttons down the map's right side. Recenter: 12 inset + 3 zoom buttons × 48 + 2 dividers, then a 10 gap. */
const RECENTER_TOP = 12 + 3 * 48 + 2 + 10;
const EXPAND_TOP = RECENTER_TOP + 48 + 10;
/** The detail card with its count and actions, at the normal text size. */
const DETAIL_HEIGHT = 130;
/** `mx-3` of the map and `left-3 right-3` of the card on it. */
const CARD_INSET = 4 * 10.5;
/** `px-6` of the header, and the widest its explanation gets at the normal text size. */
const HEADER_LEFT = 21;
const RESIDENTS_WIDTH = 260;
const RESIDENTS_RULE =
  'One beaver moves in for each lot of a building that touches a path. More come out as you get closer to today’s goal.';
/** How long the Wood pill stays after buying land, so the balance is seen counting down. */
const WOOD_AFTER_BUY_MS = 1600;

/** One toast, replaced by the next building or line put away: Undo is for the last change. */
const UNDO_TOAST = 'city-built';

function showToast(what: BuildToast, act: (event: BuildEvent) => void) {
  const { title, description } = toastText(what);
  if (what.about === 'noRoom') {
    toast.warning(title, { id: 'city-fit', description });
    return;
  }
  const undo: BuildEvent = what.about === 'built' ? { type: 'undo', built: what.built } : { type: 'putBack', taken: what.taken };
  toast.success(title, { id: UNDO_TOAST, description, action: { label: 'Undo', onPress: () => act(undo) } });
  AccessibilityInfo.announceForAccessibility(description ? `${title}. ${description}` : title);
}

/** Does one thing build mode asked for. */
function carryOut(todo: Todo, map: CityMapHandle | null, act: (event: BuildEvent) => void) {
  const s = useGameStore.getState();
  switch (todo.do) {
    case 'welcome':
      return map?.welcome(todo.homes);
    case 'place':
      return void s.placeItems(todo.itemId, todo.lots);
    case 'move':
      return void s.moveItem(todo.from.x, todo.from.y, todo.to.x, todo.to.y);
    case 'putAway':
      return todo.lots.forEach(({ x, y }) => s.removeAt(x, y));
    case 'endFirstHint':
      return s.cityHintSeen ? undefined : s.markCityHintSeen();
    case 'vibrate':
      return haptic[todo.kind]();
    case 'playBuild':
      return sound.build();
    case 'playTiles':
      return sound.tiles(todo.count);
    case 'prepareExpand':
      return sound.prepareExpand();
    case 'playExpand':
      return sound.expand();
    case 'say':
      return AccessibilityInfo.announceForAccessibility(hintText(todo.hint));
    case 'toast':
      return showToast(todo.toast, act);
    case 'closeUndo':
      return dismissToast(UNDO_TOAST);
    case 'zoomToBuild':
      return map?.zoomToBuild(todo.at);
    case 'recenter':
      return map?.recenter();
  }
}

export default function CityScreen() {
  const insets = useSafeAreaInsets();
  const map = useRef<CityMapHandle>(null);
  // City and inventory only: step syncs and other store changes don't touch
  // this screen (the Skia map is its most expensive render).
  const state = useScreenStore(
    useShallow((s) => ({ city: s.city, collection: s.collection, placedElsewhere: s.placedElsewhere })),
  );
  const cityName = useScreenStore((s) => cityDisplayName(s.cities, activeCityOf(s), s.displayName));
  const activeCity = useScreenStore(activeCityOf);
  // The same object until the lawn changes (it lives on the city summary).
  const bounds = useScreenStore(boundsOf);
  /** This phone hasn't got the city's buildings yet, but the server said it has some. */
  const townComing = useScreenStore((s) => s.city.length === 0 && s.cities.some((c) => c.id === activeCityOf(s) && c.lots > 0));
  const hintSeen = useScreenStore((s) => s.cityHintSeen);
  const markCityHintSeen = useScreenStore((s) => s.markCityHintSeen);
  const [build, setBuild] = useState(START);
  const { mode, view } = build;
  /** Build mode as of the last event: two can come before the screen has drawn the first. */
  const buildNow = useRef(build);
  useLayoutEffect(() => {
    buildNow.current = build;
  }, [build]);
  /** Everything about building goes through here: build mode decides, from the store as it is now. */
  const act = useCallback(function act(event: BuildEvent) {
    const decision = next(buildNow.current, useGameStore.getState(), event);
    buildNow.current = decision.state;
    setBuild(decision.state);
    for (const todo of decision.todo) carryOut(todo, map.current, act);
  }, []);
  // Read live: another phone may build there, tiles may arrive or the lawn may grow, and the
  // same render must show it. As a string, so the selector's result compares by value.
  const shownKey = useScreenStore((s) => JSON.stringify(shown(build, s)));
  const { ghost, hint, lot: selectedLot, marked, card, expand, firstHint } = useMemo(() => JSON.parse(shownKey) as Shown, [shownKey]);
  // Its own key: the map must not see a new ghost when only the card's count changes.
  const ghostKey = JSON.stringify(ghost);
  const placing = useMemo(() => JSON.parse(ghostKey) as Shown['ghost'], [ghostKey]);
  /** The hint's bottom edge in the map view, and the detail card's height: the ghost's buttons stay between them. */
  const [hintBottom, setHintBottom] = useState(0);
  const [cardHeight, setCardHeight] = useState(0);
  const [mapHeight, setMapHeight] = useState(0);
  const [buyingLand, setBuyingLand] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const [woodShown, setWoodShown] = useState(false);
  const sides = useMemo(() => expandableSides({ bounds }), [bounds]);
  const expansions = useScreenStore((s) => s.cities.find((c) => c.id === activeCityOf(s))?.expansions ?? 0);
  // Only while expanding: the balance changes on every step sync.
  const balance = useScreenStore((s) => (expand || woodShown ? s.balance : 0));
  const inventoryScroll = useRef<ScrollViewInstance>(null);
  /** From "Go to my city" after a pack: the pack's best building, ready to place. */
  const { focus } = useLocalSearchParams<{ focus?: string }>();

  const inventory = useMemo(
    () =>
      // Every set's items: paths first (what you place most), then buildings and props, rarest first.
      [...ALL_ITEMS]
        .sort(
          (a, b) =>
            Number(b.kind === 'path') - Number(a.kind === 'path') || RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity],
        )
        .filter((i) => (state.collection[i.id]?.count ?? 0) > 0)
        .map((i) => ({ item: i, free: available(state, i.id) })),
    [state],
  );

  // Android keeps a horizontal row's offset when its content gets shorter, which
  // left it blank past its last card. Before the pack's scroll below, which wins.
  const shownCards = useRef(inventory.length);
  useEffect(() => {
    if (cardRowRestarts(shownCards.current, inventory.length)) {
      inventoryScroll.current?.scrollTo({ x: 0, animated: false });
    }
    shownCards.current = inventory.length;
  }, [inventory.length]);

  // Arriving from a pack: select its best building and bring it into view in
  // the inventory, so placing the new pull is one tap on the lawn away. The
  // selection is set while rendering (once per arrival), the scroll after it.
  const focusIndex = focus ? inventory.findIndex((e) => e.item.id === focus && e.free > 0) : -1;
  const [handledFocus, setHandledFocus] = useState<string | undefined>(undefined);
  if (focus !== handledFocus) {
    setHandledFocus(focus);
    // Not in an effect: the first-visit hint would show for a moment and fade out.
    if (focusIndex >= 0) setBuild(next(build, useGameStore.getState(), { type: 'arrive', itemId: inventory[focusIndex].item.id }).state);
  }
  useEffect(() => {
    if (!focus) return;
    // Consumed: coming back to the tab later must not select it again.
    router.setParams({ focus: undefined });
    if (focusIndex < 0) return;
    // Keep the previous tile peeking in from the left.
    requestAnimationFrame(() =>
      inventoryScroll.current?.scrollTo({ x: Math.max(0, focusIndex * INVENTORY_STRIDE - 40), animated: true }),
    );
  }, [focus, focusIndex]);

  // A card picked (from the inventory or a pack): load the build sounds now, so
  // the first one doesn't wait for its player on the JS thread.
  const cardPicked = mode.kind === 'picked';
  useEffect(() => {
    if (cardPicked) sound.prepareBuild();
  }, [cardPicked]);

  // Big buildings cover several lots each.
  const lotsBuilt = useMemo(() => lotsCovered(state.city), [state.city]);
  const residents = useMemo(() => residentsOf({ city: state.city }).total, [state.city]);
  // As a number of beavers, so that most step syncs don't reach the map.
  const out = useScreenStore((s) => residentsOut(residents, s.stepsToday, s.goal));
  /** Its place in the header, for the explanation under it. */
  const [countBox, setCountBox] = useState({ width: 0, bottom: 0 });
  const [explaining, setExplaining] = useState(false);
  const closeExplanation = useCallback(() => setExplaining(false), []);
  const explain = () => {
    setExplaining(true);
    AccessibilityInfo.announceForAccessibility(RESIDENTS_RULE);
  };

  // A new city: drop any selection from the old one. (The map stays mounted and only its
  // objects and camera change, so switching is one re-render, not a new Skia canvas.)
  const shownCity = useRef(activeCity);
  useEffect(() => {
    if (shownCity.current === activeCity) return;
    shownCity.current = activeCity;
    act({ type: 'city' });
  }, [activeCity, act]);

  // A building that is gone is no longer drawn as selected; this makes build mode forget it too,
  // or it would be selected again when it's put back on that lot.
  useEffect(() => act({ type: 'townChanged' }), [state.city, act]);

  // Leaving the tab ends expand mode and takes the ghost away (the card stays picked,
  // unless its last free copies were recycled meanwhile).
  useFocusEffect(
    useCallback(() => {
      act({ type: 'return' });
      return () => {
        act({ type: 'leave' });
        setExplaining(false);
      };
    }, [act]),
  );
  useEffect(() => {
    if (!woodShown) return;
    const t = setTimeout(() => setWoodShown(false), WOOD_AFTER_BUY_MS);
    return () => clearTimeout(t);
  }, [woodShown]);

  const onTileTap = useCallback((lot: Lot | null, at: MapPoint) => act({ type: 'tap', lot, at }), [act]);
  const onPlaceCarry = useCallback((lot: Lot) => act({ type: 'drop', lot }), [act]);
  const confirmGhost = useCallback(() => act({ type: 'confirm' }), [act]);
  const removeGhost = useCallback(() => act({ type: 'removeGhost' }), [act]);
  /** Drag-and-drop in the top view (a taken lot swaps the two objects). */
  const onMove = useCallback(
    (fx: number, fy: number, tx: number, ty: number) => act({ type: 'drag', from: { x: fx, y: fy }, to: { x: tx, y: ty } }),
    [act],
  );

  const pickSide = useCallback((side: CitySide | null) => act({ type: 'pickSide', side }), [act]);

  const buyLand = async () => {
    const side = expand?.side;
    if (!side || buyingLand) return;
    setBuyingLand(true);
    const res = await useGameStore.getState().expandCity(side);
    setBuyingLand(false);
    // Signed in or out meanwhile: it's not this player's purchase.
    if (!res.ok && res.reason === 'account_changed') return;
    if (res.ok) {
      setWoodShown(true);
      act({ type: 'bought' });
      // Same id: it replaces the warning an earlier try may have left up.
      if (res.late) {
        toast.success('Land bought', { id: 'city-expand', description: 'The connection dropped, but your new lots are here.' });
      }
    } else {
      haptic.warning();
      toast.warning(expandErrorMessage(res.reason), { id: 'city-expand' });
    }
  };

  const focusItem = card ? ITEMS[card.itemId] : undefined;

  // Large text on a small phone can leave no room between the hint and the card. The card is only hidden,
  // not taken away: without its height there would seem to be room again.
  const area = buttonArea({ w: width, h: mapHeight }, hintBottom, cardHeight + 12);
  const hideCard = !!placing && area.bottom - area.top < PLACE_BUTTONS.h;

  const cardActions: Record<CardButton, CardAction> = {
    recycle: { icon: 'refresh-cw', label: 'Recycle', onPress: () => router.push(`/recycle?item=${card?.itemId}`), testID: 'city-recycle' },
    move: { icon: 'move', label: 'Move', onPress: () => act({ type: 'move' }), testID: 'move-building' },
    putAway: { icon: 'corner-up-left', label: 'Put away', onPress: () => act({ type: 'putAway' }), testID: 'remove-building' },
    markLine: { icon: 'more-horizontal', label: 'Put away line', onPress: () => act({ type: 'markLine' }), testID: 'mark-line' },
    putAwayLine: {
      icon: 'corner-up-left',
      label: `Put away ${tiles(marked?.length ?? 0)}`,
      onPress: () => act({ type: 'putAway' }),
      testID: 'remove-line',
    },
    cancelMove: { icon: 'x', label: 'Cancel move', onPress: () => act({ type: 'cancelMove' }), testID: 'cancel-move' },
    cancelLine: { icon: 'x', label: 'Cancel', onPress: () => act({ type: 'cancelLine' }), testID: 'cancel-line' },
  };

  // From the map's height, not the card's: that one is only known a frame later, and the pills would jump.
  const controlsBottom = (sides.length > 0 ? EXPAND_TOP : RECENTER_TOP) + 48;
  const actions = card ? card.buttons.map((b) => cardActions[b]) : [];
  const moreRows = Math.max(0, actionRows(actions, width - CARD_INSET, fontScale).length - 1);
  const shortMap = mapHeight - 12 - DETAIL_HEIGHT * fontScale - moreRows * ACTION_ROW < controlsBottom;

  return (
    <View className="flex-1 bg-canvas">
      {/* header, like "My Route · Eco Camping · Patagonia" */}
      <View className="flex-row items-center px-6" style={{ paddingTop: insets.top + 12 }}>
        <View
          onLayout={({ nativeEvent: { layout } }) => setCountBox({ width: layout.width, bottom: layout.y + layout.height })}
        >
          {/* Its own number per city: another city's just stands there. */}
          <ResidentCount key={activeCity} count={residents} onPress={explain} />
        </View>
        <View className="flex-1 ml-3">
          {/* The heading is the caption: the town name below is the switcher button, and can't be both. */}
          <AppText tone="soft" className="text-xs" accessibilityRole="header">
            My city
          </AppText>
          {/* The town name is the switcher: every city, new ones, rename, delete. */}
          <Tap
            onPress={() => router.push('/cities')}
            testID="city-switcher"
            accessibilityLabel={`${cityName}, switch city`}
            haptics="tick"
            className="flex-row items-center self-start"
          >
            <AppText weight="heavy" className="text-xl shrink" numberOfLines={1} testID="city-name">
              {cityName}
            </AppText>
            <View className="ml-1.5 w-6 h-6 rounded-full bg-primary-soft items-center justify-center">
              <Feather name="chevron-down" size={16} color={colors.primary.dark} />
            </View>
          </Tap>
          <Meta
            icon="grid"
            label={`${lotsBuilt} of ${bounds.w * bounds.h} lots built${grownSizeLabel(bounds) ? ` · ${grownSizeLabel(bounds)}` : ''}`}
            testID="city-size"
          />
        </View>
        {(expand || woodShown) && (
          <Animated.View entering={riseIn()} exiting={FadeOutDown.duration(150)}>
            <WalletSpot compact>
              <WoodPill balance={balance} compact />
            </WalletSpot>
          </Animated.View>
        )}
      </View>

      {/* map */}
      <View
        className="flex-1 mt-4 mx-3 rounded-card overflow-hidden bg-mint-soft"
        onLayout={(e) => setMapHeight(Math.round(e.nativeEvent.layout.height))}
      >
        <CityMap
          ref={map}
          placed={state.city}
          bounds={bounds}
          selected={selectedLot}
          marked={marked}
          view={view}
          onTileTap={onTileTap}
          onMove={onMove}
          placing={placing}
          onPlaceRemove={removeGhost}
          onPlaceConfirm={confirmGhost}
          onPlaceCarry={onPlaceCarry}
          coverTop={hintBottom}
          coverBottom={hideCard ? 0 : cardHeight + 12}
          cityId={activeCity}
          residentsOut={out}
          townComing={townComing}
          ghosts={expand ? sides : undefined}
          picked={expand?.side ?? null}
          onGhostTap={pickSide}
          insetBottom={expandCardHeight(width, fontScale, sides.length) + 12}
        />

        {/* zoom control */}
        <View
          className="absolute right-3 top-3 bg-card rounded-chip overflow-hidden"
          style={cardShadow}
        >
          <Tap
            onPress={() => act({ type: 'switchView' })}
            testID="city-view-toggle"
            accessibilityLabel={view === 'iso' ? 'Top-down view' : '3D view'}
            className="w-12 h-12 items-center justify-center"
          >
            <MaterialCommunityIcons
              name={view === 'iso' ? 'view-grid-outline' : 'cube-outline'}
              size={21}
              color={colors.primary.dark}
            />
          </Tap>
          <View className="h-px bg-line mx-2" />
          <Tap
            onPress={() => map.current?.zoomBy(1.3)}
            testID="city-zoom-in"
            accessibilityLabel="Zoom in"
            haptics="tick"
            className="w-12 h-12 items-center justify-center"
          >
            <Feather name="plus" size={20} color={colors.ink.DEFAULT} />
          </Tap>
          <View className="h-px bg-line mx-2" />
          <Tap
            onPress={() => map.current?.zoomBy(1 / 1.3)}
            testID="city-zoom-out"
            accessibilityLabel="Zoom out"
            haptics="tick"
            className="w-12 h-12 items-center justify-center"
          >
            <Feather name="minus" size={20} color={colors.ink.DEFAULT} />
          </Tap>
        </View>

        {/* recenter: back to the whole lawn, centred, at the default zoom (map-app style) */}
        <Tap
          onPress={() => map.current?.recenter()}
          testID="city-recenter"
          accessibilityLabel="Recenter the city"
          haptics="tick"
          style={{ position: 'absolute', right: 12, top: RECENTER_TOP }}
          className="bg-card rounded-full w-12 h-12 items-center justify-center"
          surfaceStyle={cardShadow}
        >
          <Feather name="crosshair" size={20} color={colors.primary.dark} />
        </Tap>

        {/* Expand: buy a strip of land, while any side can still grow. On a short map the detail card lies over it. */}
        {sides.length > 0 && !expand && !(shortMap && focusItem) && (
          <Tap
            onPress={() => act({ type: 'expand' })}
            testID="city-expand"
            accessibilityLabel="Expand the city"
            haptics="medium"
            style={{ position: 'absolute', right: 12, top: EXPAND_TOP }}
            className="bg-card rounded-full w-12 h-12 items-center justify-center"
            surfaceStyle={cardShadow}
          >
            <MaterialCommunityIcons name="arrow-expand-all" size={20} color={colors.primary.dark} />
          </Tap>
        )}

        {/* First visit with something to build: how placing works, until the first placement or "Got it". */}
        {!hintSeen && firstHint && inventory.length > 0 && (
          <Animated.View
            entering={riseIn()}
            exiting={FadeOutDown.duration(150)}
            className="absolute left-3 top-3 bg-card rounded-chip pl-3 pr-1 py-1 flex-row items-center"
            style={[cardShadow, { maxWidth: '78%' }]}
            testID="city-first-hint"
          >
            <AppText weight="semi" className="text-xs flex-1">
              Tap a building below, then tap the lawn to build it
            </AppText>
            <Tap onPress={markCityHintSeen} haptics="tick" testID="city-hint-close" className="px-2.5 py-2">
              <AppText weight="strong" tone="primary" className="text-xs">
                Got it
              </AppText>
            </Tap>
          </Animated.View>
        )}

        {expand && (
          <Animated.View
            entering={riseIn()}
            exiting={FadeOutDown.duration(150)}
            className="absolute left-3 top-3 bg-card rounded-chip px-3 py-2"
            style={[cardShadow, { maxWidth: '78%' }]}
            testID="city-expand-hint-bubble"
          >
            <AppText weight="semi" className="text-xs">
              Tap a strip to add 5 rows of land
            </AppText>
          </Animated.View>
        )}

        {/* "You" style hint bubble */}
        {hint && (
          <Animated.View
            entering={riseIn()}
            exiting={FadeOutDown.duration(150)}
            className="absolute left-3 top-3 bg-card rounded-chip px-3 py-2"
            style={[cardShadow, { maxWidth: '78%' }]}
            onLayout={(e) => setHintBottom(Math.ceil(e.nativeEvent.layout.y + e.nativeEvent.layout.height))}
          >
            <AppText weight="semi" className="text-xs">
              {hintText(hint)}
            </AppText>
          </Animated.View>
        )}

        {/* floating detail card, like the "Eco Camping" card */}
        <View
          className="absolute left-3 right-3 bottom-3"
          style={{ opacity: hideCard ? 0 : 1 }}
          pointerEvents={hideCard ? 'none' : 'box-none'}
          accessibilityElementsHidden={hideCard}
          importantForAccessibility={hideCard ? 'no-hide-descendants' : 'auto'}
          testID="city-detail"
          onLayout={(e) => setCardHeight(Math.round(e.nativeEvent.layout.height))}
        >
          {expand ? (
            <ExpandConfirm
              city={{ bounds, expansions }}
              sides={sides}
              picked={expand.side}
              balance={balance}
              busy={buyingLand}
              onPick={pickSide}
              onBuy={() => void buyLand()}
              onCancel={() => act({ type: 'cancelExpand' })}
            />
          ) : card && focusItem ? (
            <Animated.View
              key={selectedLot ? `t${selectedLot.x}-${selectedLot.y}` : `i${focusItem.id}`}
              entering={riseIn()}
              layout={LAYOUT}
              pointerEvents="box-none"
            >
              <DetailCard
                item={focusItem}
                left={card.left}
                onPutDown={() => act({ type: 'putDown' })}
                actions={actionRows(actions, width - CARD_INSET - (shortMap ? CONTROLS_WIDTH : 0), fontScale)}
                clearOfControls={shortMap}
              />
            </Animated.View>
          ) : inventory.length === 0 ? (
            <Card className="p-4 flex-row items-center">
              <View className="flex-1">
                <AppText weight="strong" className="text-base">
                  An empty lawn, for now
                </AppText>
                <AppText tone="soft" className="text-xs mt-0.5">
                  Open a booster pack to get your first buildings.
                </AppText>
              </View>
              <Chip icon="shopping-bag" label="Shop" onPress={() => router.navigate('/shop')} />
            </Card>
          ) : null}
        </View>
      </View>

      {/* inventory */}
      {inventory.length > 0 && (
        <ScrollView
          ref={inventoryScroll}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 12, gap: 10 }}
        >
          {inventory.map(({ item, free }) => {
            const active = mode.kind === 'picked' && mode.itemId === item.id;
            return (
              <Tap
                key={item.id}
                testID={`inventory-${item.id}`}
                accessibilityLabel={inventoryA11yLabel(item, free)}
                haptics="tick"
                disabled={free <= 0}
                selected={active}
                onPress={() => act({ type: 'card', itemId: item.id })}
                className={`rounded-tile bg-card p-1 border-2 ${active ? 'border-primary' : 'border-card'}`}
                surfaceStyle={[cardShadow, { opacity: free > 0 ? 1 : 0.45 }]}
              >
                <ItemPicture id={item.id} width={58} height={58} pad={2} />
                <View
                  className="absolute -top-1 -right-1 rounded-full px-1.5 border-2 border-card"
                  style={{ backgroundColor: free > 0 ? itemColor(item.id).dark : colors.muted }}
                >
                  <AppText weight="heavy" tone="white" className="text-xs">
                    {free}
                  </AppText>
                </View>
                {footprintLabel(item.id) && (
                  <View className="absolute bottom-1 left-1">
                    <FootprintShape itemId={item.id} />
                  </View>
                )}
              </Tap>
            );
          })}
        </ScrollView>
      )}

      <Popover
        open={explaining}
        onClose={closeExplanation}
        side="below"
        area={{ left: HEADER_LEFT, width: Math.min(width - 2 * HEADER_LEFT, RESIDENTS_WIDTH * fontScale), top: countBox.bottom + 9, bottom: 12 }}
        caretX={countBox.width / 2}
        testID="residents-popover"
      >
        <AppText weight="semi" className="text-sm" accessible>
          {RESIDENTS_RULE}
        </AppText>
      </Popover>
    </View>
  );
}

/** Orange outline chip from the reference ("◎ Set Location"). */
function Chip({
  icon,
  label,
  onPress,
}: {
  icon: React.ComponentProps<typeof Feather>['name'];
  label: string;
  onPress?: () => void;
}) {
  return (
    <Tap
      onPress={onPress}
      haptics="tick"
      className="flex-row items-center bg-accent-soft rounded-chip px-3 py-1.5"
    >
      <Feather name={icon} size={13} color={colors.accent.DEFAULT} />
      <AppText weight="strong" className="text-xs ml-1.5">
        {label}
      </AppText>
    </Tap>
  );
}
