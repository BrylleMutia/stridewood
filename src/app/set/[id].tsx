import { Circle, Group, LinearGradient, Oval, Path, Rect, vec } from '@shopify/react-native-skia';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Image, ScrollView, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { StillCanvas } from '../../components/effects/StillCanvas';
import { FoilSetCard } from '../../components/foil/FoilSetCard';
import { ItemArt } from '../../components/items/ItemArt';
import { ItemPicture } from '../../components/items/ItemPicture';
import { SetPityCard } from '../../components/pity/SetPityCard';
import { AppText } from '../../components/ui/AppText';
import { GlowTag } from '../../components/ui/GlowTag';
import { Feather, MaterialCommunityIcons } from '../../components/ui/icons';
import { PackThumb } from '../../components/ui/illustrations';
import {
  Card,
  IconButton,
  Meta,
  PillButton,
  SquareButton,
  formatNumber,
} from '../../components/ui/kit';
import { Popover } from '../../components/ui/Popover';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { Tap } from '../../components/ui/Tap';
import { toast } from '../../components/ui/toast';
import { useFitsBeside } from '../../components/ui/useFitsBeside';
import { WoodChip } from '../../components/ui/WoodIcon';
import { RARITY_COLOR, RARITY_LABEL, RARITY_ORDER, RARITY_WEIGHTS, FOIL_CHANCE, FOIL_WOOD } from '../../data/rarity';
import { getListing, type SetListing } from '../../data/sets';
import { PITY, legendaryPackChance, pctLabel, pityOf, type Pity } from '../../logic/pity';
import type { ItemDef } from '../../data/sets/types';
import { buyErrorMessage } from '../../state/messages';
import {
  collectedCount,
  ownedA11yLabel,
  ownedFirst,
  ownedLabel,
  setBadge,
  stepsForWood,
  type Owned,
} from '../../state/gameLogic';
import { useScreenStore } from '../../state/useScreenStore';
import { cardShadow, colors } from '../../theme/tokens';

/** The back button's distance below the status bar: on the picture at rest, and where it stops while scrolling. */
const BACK_TOP = 18;
const BACK_PINNED_TOP = 8;
/** The drop rates tooltip's width at the normal font size; it grows with the text, up to the page's margins. */
const ODDS_WIDTH = 260;
/** An item tile: "Uncommon · 6.8%" fits on one line at the normal font size. */
const TILE_W = 132;
const FOIL_PCT = pctLabel(FOIL_CHANCE);
const FOIL_PAY = `Foils pay ${FOIL_WOOD.common} to ${FOIL_WOOD.legendary} Wood`;

/** Opened straight from a link there is no screen to go back to, so Back leads to the Shop. */
const goBack = () => (router.canGoBack() ? router.back() : router.replace('/shop'));

export default function SetDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const listing = getListing(id);
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const priceBeside = useFitsBeside();
  // The pack screen covers this page next: a purchase must not re-render it first (#231).
  const [buying, setBuying] = useState(false);
  // A tap made while the phone is busy arrives late: after the purchase, but before the pack screen
  // covers the button. It would buy another pack, so none counts until the player is back here (#413).
  const opening = useRef(false);
  useFocusEffect(
    useCallback(() => {
      opening.current = false;
    }, []),
  );
  const balance = useScreenStore((s) => s.balance, buying);
  const collection = useScreenStore((s) => s.collection, buying);
  const collected = listing?.set ? collectedCount({ collection }, listing.set) : 0;
  const badge = listing?.set ? setBadge({ collection }, listing.set) : null;
  const pity = pityOf(useScreenStore((s) => s.pity, buying), id);
  const buyPack = useScreenStore((s) => s.buyPack);
  const cloud = useScreenStore((s) => s.cloud, buying);
  const [showOdds, setShowOdds] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // Stable, so the popover's back-button listener isn't re-added on every render.
  const closeOdds = useCallback(() => setShowOdds(false), []);
  // Where the % button really is (in the bar, which spans the screen), so the
  // tooltip's caret points at its centre.
  const [oddsAnchor, setOddsAnchor] = useState({ x: 24, y: 12, width: 56 });
  // Measured too: a large font size wraps the Buy button's label, and the % button is centred beside it.
  const [barH, setBarH] = useState(0);
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });
  // Scrolls up with the picture, then stays put below the status bar.
  const backStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.min(scrollY.value, BACK_TOP - BACK_PINNED_TOP) }],
  }));

  if (!listing) {
    return (
      <View className="flex-1 bg-canvas items-center justify-center px-10">
        <AppText weight="strong" className="text-base text-center">
          This set isn’t in the shop any more
        </AppText>
        <PillButton
          label="Back to the shop"
          onPress={goBack}
          style={{ marginTop: 16, alignSelf: 'stretch' }}
        />
      </View>
    );
  }

  const live = !!listing.set;
  const barPad = Math.max(insets.bottom, 14) + 6;
  const short = Math.max(0, listing.price - balance);
  const heroH = Math.round(width * 0.92);

  const buy = async () => {
    if (!live || buying || opening.current) return;
    setBuying(true);
    // The server takes the Wood and rolls the cards, so this needs a connection.
    const result = await buyPack(listing.id);
    // A second tap before the button turned grey: the first one is on its way.
    if (!result.ok && result.reason === 'already_buying') return;
    setBuying(false);
    // Signed in or out meanwhile: it's not this player's purchase.
    if (!result.ok && result.reason === 'account_changed') return;
    if (result.ok) {
      opening.current = true;
      router.push('/open-pack');
    } else if (result.reason === 'delivered_late') {
      toast.success('Pack bought', { id: 'buy-error', description: buyErrorMessage(result.reason) });
    } else {
      // Same id: tapping Buy again updates the toast instead of stacking copies.
      toast.error('Couldn’t buy pack', { id: 'buy-error', description: buyErrorMessage(result.reason) });
    }
  };
  const offline = cloud === 'offline' || cloud === 'signin_disabled';

  return (
    <View className="flex-1 bg-canvas">
      <Animated.ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 130 }}
        onScroll={onScroll}
        scrollEventThrottle={16}
      >
        {/* illustrated header */}
        <View className="mx-3 rounded-card overflow-hidden" style={{ marginTop: insets.top + 4, height: heroH }}>
          <SetScene listing={listing} width={width - 24} height={heroH} />
          {badge && (
            // Level with the back button's centre at rest (44 tall, 14 below the picture's top; the tag is 22).
            <View className="absolute right-4" style={{ top: 25 }}>
              <GlowTag variant={badge} testID={`set-${badge}`} />
            </View>
          )}
        </View>

        {/* name card overlapping the picture. The price is highlighted but must not look tappable (soft tint,
            no shadow): Buy pack is the one button, and it hides the price while it counts steps instead. */}
        <View className="px-6 -mt-14">
          <Card
            className={`px-5 py-4 rounded-tile ${priceBeside ? 'flex-row items-center' : 'items-start'}`}
            style={{ gap: 12 }}
          >
            <View className={priceBeside ? 'flex-1' : ''}>
              <AppText weight="heavy" className="text-xl" accessibilityRole="header">
                {listing.name}
              </AppText>
              <View className="flex-row mt-1.5">
                <Meta icon="layers" label={listing.tagline} />
              </View>
              {!live && (
                <AppText tone="soft" className="text-xs mt-1.5" accessible testID="set-price">
                  Coming soon
                </AppText>
              )}
            </View>
            {live && <PackPrice price={listing.price} />}
          </Card>
        </View>

        <View className="px-6 mt-6">
          <AppText weight="heavy" className="text-base">
            About this set
          </AppText>
          <AppText tone="soft" className="text-sm mt-2 leading-6" numberOfLines={expanded ? undefined : 3}>
            {listing.blurb}{' '}
            {live
              ? `Each pack holds 5 cards. Every card is a street, prop or building for your city, and any card has a ${FOIL_PCT} chance to be foil.`
              : 'This set is still being built. Keep walking and save up Wood for it.'}
          </AppText>
          <Tap onPress={() => setExpanded((v) => !v)} haptics="tick" style={{ alignSelf: 'flex-start' }}>
            <AppText weight="strong" tone="primary" className="text-sm mt-1">
              {expanded ? 'Show less' : 'Show more'}
            </AppText>
          </Tap>
        </View>

        {live && listing.set && (
          <View className="px-6 mt-6">
            <SetPityCard set={listing.set} pity={pity} collection={collection} />
          </View>
        )}

        {live && listing.set && (
          <View className="mt-6">
            <View className="px-6 mb-3">
              <View className="flex-row items-center justify-between">
                <AppText weight="heavy" className="text-base">
                  In this set
                </AppText>
                <AppText tone="soft" className="text-xs" testID="set-collected-count">
                  {collected} of {listing.set.items.length} collected
                </AppText>
              </View>
              <ProgressBar pct={collected / listing.set.items.length} className="mt-2" />
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 16, gap: 12 }}
            >
              {ownedFirst(listing.set.items, collection).map((item) => (
                <ItemTile
                  key={item.id}
                  item={item}
                  owned={collection[item.id]}
                  poolSize={listing.set!.items.filter((i) => i.rarity === item.rarity).length}
                />
              ))}
            </ScrollView>
            <View className="px-6">
              <FoilSetCard set={listing.set} collection={collection} />
            </View>
          </View>
        )}
      </Animated.ScrollView>

      {/* Opaque strip behind the status bar (as in Screen), so the page doesn't show around the clock. */}
      <View className="absolute top-0 left-0 right-0 bg-canvas" style={{ height: insets.top }} pointerEvents="none" />

      <Animated.View style={[{ position: 'absolute', left: 28, top: insets.top + BACK_TOP }, backStyle]}>
        <IconButton icon="chevron-left" onPress={goBack} accessibilityLabel="Back" testID="set-back" />
      </Animated.View>

      {/* sticky actions, like "🔖 Book Now" */}
      <View
        className="absolute left-0 right-0 bottom-0 px-6 pt-3 bg-canvas flex-row items-center"
        style={{ paddingBottom: barPad, gap: 12 }}
        onLayout={(e) => setBarH(e.nativeEvent.layout.height)}
      >
        <View onLayout={(e) => setOddsAnchor(e.nativeEvent.layout)}>
          <SquareButton
            icon="percent"
            outline
            active={showOdds}
            testID="toggle-odds"
            onPress={() => setShowOdds((v) => !v)}
            accessibilityLabel={showOdds ? 'Hide drop rates' : 'Show drop rates'}
          />
        </View>
        <View className="flex-1">
          {live ? (
            <PillButton
              label={
                short > 0
                  ? `~${formatNumber(stepsForWood(short))} more steps to go`
                  : buying
                    ? 'Buying…'
                    : offline
                      ? 'Offline · tap to retry'
                      : 'Buy pack'
              }
              icon={short > 0 ? 'lock' : offline ? 'wifi-off' : 'shopping-bag'}
              // The cost sits on the button only while it actually says "Buy pack".
              price={short > 0 || buying || offline ? undefined : listing.price}
              disabled={short > 0 || buying}
              onPress={buy}
              testID="buy-pack"
            />
          ) : (
            <PillButton label="Coming soon" disabled />
          )}
        </View>
      </View>

      {/* Drop rates: a tooltip above the % button, its caret on the button's centre. */}
      <Popover
        open={live && showOdds}
        onClose={closeOdds}
        area={{
          left: oddsAnchor.x,
          width: Math.min(width - oddsAnchor.x * 2, ODDS_WIDTH * fontScale),
          top: insets.top + 8,
          bottom: barH - oddsAnchor.y + 9,
        }}
        caretX={oddsAnchor.width / 2}
        testID="odds-popover"
      >
        <OddsTable pity={pity} />
      </Popover>
    </View>
  );
}

/** What one pack costs, as a tinted tile: a fact to notice, not a control. */
function PackPrice({ price }: { price: number }) {
  return (
    <View
      className="bg-accent-soft rounded-chip px-3 py-2 items-center"
      accessible
      accessibilityLabel={`${formatNumber(price)} Wood per pack`}
      testID="set-price"
    >
      <View className="flex-row items-center">
        <WoodChip tone="card" size={18} className="mr-1.5" />
        <AppText weight="heavy" className="text-xl">
          {formatNumber(price)}
        </AppText>
      </View>
      <AppText tone="soft" className="text-xs">
        per pack
      </AppText>
    </View>
  );
}

function OddsTable({ pity }: { pity: Pity }) {
  return (
    <View>
      <AppText weight="strong" className="text-sm mb-2">
        Drop rates per card
      </AppText>
      {RARITY_ORDER.map((r) => (
        <View key={r} className="flex-row items-center py-1">
          <View className="w-2.5 h-2.5 rounded-full mr-2" style={{ backgroundColor: RARITY_COLOR[r].dark }} />
          <AppText className="text-sm flex-1">{RARITY_LABEL[r]}</AppText>
          <AppText weight="strong" className="text-sm">
            {Math.round(RARITY_WEIGHTS[r] * 100)}%
          </AppText>
        </View>
      ))}
      <View className="flex-row items-center pt-2 mt-1 border-t border-line">
        <AppText className="text-sm flex-1">Foil (any card)</AppText>
        <AppText weight="strong" className="text-sm">
          {FOIL_PCT}
        </AppText>
      </View>
      <AppText tone="soft" className="text-xs leading-5" testID="odds-foil-pay">
        {FOIL_PAY}
      </AppText>
      {/* This player's odds and the rules behind them, before and after they kick in. */}
      <AppText weight="strong" className="text-sm mt-3 mb-1">
        Guarantees
      </AppText>
      {/* Wraps: at a large font size the odds go under the label instead of squeezing it. */}
      <View className="flex-row flex-wrap items-center py-1" testID="odds-next-pack">
        <View className="w-2.5 h-2.5 rounded-full mr-2" style={{ backgroundColor: RARITY_COLOR.legendary.dark }} />
        <AppText className="text-sm mr-2">Your next pack</AppText>
        <AppText weight="strong" className="text-sm ml-auto">
          {pctLabel(legendaryPackChance(pity.sinceLegendary), 1)} Legendary
        </AppText>
      </View>
      {[
        `Legendary odds rise from the ${PITY.softStart}th pack`,
        `Legendary guaranteed by the ${PITY.hard}th pack`,
        `Epic or better every ${PITY.epicFloor} packs`,
      ].map((rule) => (
        <AppText key={rule} tone="soft" className="text-xs leading-5">
          {rule}
        </AppText>
      ))}
    </View>
  );
}

function ItemTile({ item, owned, poolSize }: { item: ItemDef; owned: Owned | undefined; poolSize: number }) {
  const c = RARITY_COLOR[item.rarity];
  const chance = (RARITY_WEIGHTS[item.rarity] / poolSize) * 100;
  const badge = ownedLabel(owned);
  const foils = owned?.foil ?? 0;
  return (
    <View
      className="bg-card rounded-tile"
      style={[cardShadow, { width: TILE_W }]}
      accessible
      accessibilityLabel={ownedA11yLabel(item, owned)}
      testID={`set-item-${item.id}`}
    >
      {/* A missing item keeps its art in view (it's what the next pack could bring) but faded on plain
          grey, so the gaps stand out from the tinted, owned tiles at a glance.
          The picture is clipped, not the tile: clipping the tile would cut off its shadow. */}
      <View
        className="rounded-t-tile overflow-hidden"
        style={{ height: 112, backgroundColor: badge ? c.light + '66' : colors.line }}
      >
        <ItemPicture id={item.id} width={TILE_W} height={112} pad={6} padX={8} opacity={badge ? 1 : 0.4} />
        {badge ? (
          <View className="absolute top-2 right-2 bg-primary rounded-full pl-1 pr-1.5 py-0.5 flex-row items-center">
            <Feather name="check" size={10} color={colors.card} style={{ marginRight: 2 }} />
            <AppText weight="heavy" tone="white" className="text-xs">
              {badge}
            </AppText>
          </View>
        ) : (
          <View className="absolute top-2 right-2 bg-card rounded-full px-1.5 py-0.5">
            <AppText weight="strong" tone="soft" className="text-xs">
              Not yet
            </AppText>
          </View>
        )}
        {foils > 0 && (
          <View className="absolute top-2 left-2 bg-card rounded-full w-5 h-5 items-center justify-center">
            <MaterialCommunityIcons name="star-four-points" size={11} color={colors.sky.dark} />
          </View>
        )}
      </View>
      <View className="p-2">
        <AppText weight="strong" className="text-xs" numberOfLines={2}>
          {item.name}
        </AppText>
        <View className="flex-row items-center mt-0.5">
          <View className="w-2 h-2 rounded-full mr-1" style={{ backgroundColor: c.dark }} />
          {/* Capped: the tile's width is fixed, and past this "Uncommon" breaks mid-word. */}
          <AppText tone="soft" className="text-xs flex-1" maxFontSizeMultiplier={1.5}>
            {RARITY_LABEL[item.rarity]} · {chance < 1 ? chance.toFixed(1) : Math.round(chance)}%
          </AppText>
        </View>
      </View>
    </View>
  );
}

/**
 * Header picture. A set with banner art shows that (it's a whole scene, so no pack on top: it would
 * cover the scene's focal point). Otherwise: sky, hills and a few of the set's buildings, with the pack in front.
 */
function SetScene({ listing, width, height }: { listing: SetListing; width: number; height: number }) {
  if (listing.banner) {
    // Explicit height: a required image otherwise defaults to its file's pixel size. Width is 100% of
    // the hero box: the window width can be a few dp off the laid-out box, which left a gap on the right.
    // The name card overlaps the bottom ~56 dp, which is plain ground in the art.
    return (
      <Image source={listing.banner} resizeMode="cover" style={{ width: '100%', height }} accessibilityIgnoresInvertColors />
    );
  }
  return <DrawnScene listing={listing} width={width} height={height} />;
}

function DrawnScene({ listing, width, height }: { listing: SetListing; width: number; height: number }) {
  const showcase = useMemo(() => {
    const items = listing.set?.items ?? [];
    const pick = (id: string) => items.find((i) => i.id === id);
    return [pick('bakery'), pick('clock-tower'), pick('grand-theater')].filter(Boolean) as ItemDef[];
  }, [listing]);
  const w = width;
  const h = height;
  const ground = h * 0.66;
  return (
    <View style={{ width, height }}>
      <StillCanvas style={{ width, height }}>
        <Rect x={0} y={0} width={w} height={h}>
          <LinearGradient start={vec(0, 0)} end={vec(0, h)} colors={['#58B9F2', '#BDE8FF', '#E6F8F0']} />
        </Rect>
        <Circle cx={w * 0.8} cy={h * 0.18} r={w * 0.07} color={colors.sun} />
        {[
          [0.12, 0.2, 1],
          [0.62, 0.3, 0.8],
        ].map(([x, y, s], i) => (
          <Group key={i} transform={[{ translateX: w * x }, { translateY: h * y }, { scale: s }]}>
            <Oval x={0} y={10} width={70} height={22} color="#FFFFFF" />
            <Circle cx={24} cy={12} r={14} color="#FFFFFF" />
            <Circle cx={44} cy={8} r={17} color="#FFFFFF" />
          </Group>
        ))}
        <Path
          path={`M0 ${ground} Q${w * 0.3} ${ground - h * 0.16} ${w * 0.55} ${ground - h * 0.05} Q${w * 0.8} ${ground - h * 0.14} ${w} ${ground - h * 0.04} L${w} ${h} L0 ${h} Z`}
          color="#8CCB6A"
        />
        {showcase.map((item, i) => {
          const bw = w * (i === 1 ? 0.34 : 0.3);
          const bh = h * (i === 1 ? 0.5 : 0.36);
          const x = [w * 0.02, w * 0.33, w * 0.66][i];
          const y = ground - bh * 0.78 - (i === 1 ? h * 0.06 : 0);
          return <ItemArt key={item.id} id={item.id} x={x} y={y} width={bw} height={bh} />;
        })}
        <Path
          path={`M0 ${h * 0.86} Q${w * 0.5} ${h * 0.76} ${w} ${h * 0.86} L${w} ${h} L0 ${h} Z`}
          color="#62B86B"
        />
      </StillCanvas>
      <View
        className="absolute"
        style={{ left: w * 0.5 - w * 0.12, top: h * 0.5, transform: [{ rotate: '-7deg' }] }}
      >
        <PackThumb listing={listing} width={w * 0.24} />
      </View>
    </View>
  );
}
