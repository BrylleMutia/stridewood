import React, { memo, useEffect, useState, type ComponentProps } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import type { foilSummary } from '../../logic/foilReveal';
import { BAR_MS, CARD_MS, collectionA11yLabel, type SummaryTimes } from '../../logic/packProgress';
import type { PackNews } from '../../state/gameLogic';
import { REDUCE_MOTION, SPRING } from '../../theme/motion';
import { cardShadow, colors } from '../../theme/tokens';
import { PackPityMeter } from '../pity/PackPityMeter';
import { AnimatedCounter } from '../ui/AnimatedCounter';
import { AppText } from '../ui/AppText';
import { MaterialCommunityIcons } from '../ui/icons';
import { WoodIcon } from '../ui/WoodIcon';

/** The rows must fit a small phone; their labels read out the same. */
const MAX_SCALE = 1.2;
const TEXT = 14;
/** The widest digit and the slash at that size, and the log with its gap. Only used to line the two rows up. */
const DIGIT_W = 9;
const SLASH_W = 5;
const LOG_W = 18;
/** How far below its place a card starts, in dp. */
const RISE = 12;

interface Props {
  news: PackNews;
  /** Above the first card, for a pack that finished its set. */
  title?: string;
  /** Null for a pack without foils: no foil card. */
  foils: ReturnType<typeof foilSummary>;
  /** Null while the cards are still being dealt: nothing moves yet. */
  times: SummaryTimes | null;
  /** Nothing in the summary moves any more. Keep it stable. */
  onDone?: () => void;
}

/**
 * What this pack brought, one card after another: the set's collection, its foils and the
 * Legendary meter. The rows are on one grid, so their bars start and end at the same place.
 * Every card has its room from the start, so nothing else moves when one comes in.
 */
export const PackProgress = memo(function PackProgress({ news, title, foils, times, onDone }: Props) {
  const found = news.after - news.before;
  const { fontScale } = useWindowDimensions();
  const scale = Math.min(fontScale, MAX_SCALE);
  const sideW = foils?.wood ? foils.wood.length * DIGIT_W * scale + LOG_W : 0;
  const most = foils ? Math.max(news.after, news.foil.after) : news.after;
  const countW = (`${most}${news.total}`.length * DIGIT_W + SLASH_W) * scale;
  return (
    <View style={styles.cards}>
      <ProgressCard title={title} delayMs={times && times.collection.card}>
        <ProgressRow
          icon="cards-outline"
          iconColor={colors.primary.dark}
          barColor={colors.primary.DEFAULT}
          before={news.before}
          after={news.after}
          total={news.total}
          delayMs={times && times.collection.bar}
          label={collectionA11yLabel(news)}
          countW={countW}
          sideW={sideW}
          testID="pack-collection-progress"
        >
          {found > 0 && (
            <View style={styles.found} testID="pack-new-count">
              <AppText weight="heavy" tone="white" className="text-xs" maxFontSizeMultiplier={MAX_SCALE}>
                +{found}
              </AppText>
            </View>
          )}
        </ProgressRow>
      </ProgressCard>
      {foils && (
        <ProgressCard delayMs={times && times.foils.card}>
          <ProgressRow
            icon="star-four-points"
            iconColor={colors.sky.dark}
            barColor={colors.sky.DEFAULT}
            before={news.foil.before}
            after={news.foil.after}
            total={news.total}
            delayMs={times && times.foils.bar}
            label={foils.a11y}
            countW={countW}
            sideW={sideW}
            testID="pack-foil-progress"
          >
            {foils.wood && (
              <View style={styles.wood} testID="pack-foil-bonus">
                <WoodIcon size={14} />
                <AppText weight="heavy" className="text-sm" numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE}>
                  {foils.wood}
                </AppText>
              </View>
            )}
          </ProgressRow>
        </ProgressCard>
      )}
      <ProgressCard delayMs={times && times.pity.card}>
        <PackPityMeter pity={news.pity} delayMs={times && times.pity.bar} onDone={onDone} testID="pack-pity-meter" />
      </ProgressCard>
    </View>
  );
});

interface CardProps {
  title?: string;
  /** When the card rises in, from the moment this isn't null. */
  delayMs: number | null;
  children: React.ReactNode;
}

function ProgressCard({ title, delayMs, children }: CardProps) {
  const risen = useSharedValue(REDUCE_MOTION ? 1 : 0);
  useEffect(() => {
    if (REDUCE_MOTION || delayMs === null) return;
    const timer = setTimeout(
      () => risen.set(withTiming(1, { duration: CARD_MS, easing: Easing.out(Easing.cubic) })),
      delayMs,
    );
    return () => clearTimeout(timer);
  }, [delayMs, risen]);
  const style = useAnimatedStyle(() => ({
    opacity: risen.value,
    transform: [{ translateY: (1 - risen.value) * RISE }],
  }));
  return (
    <Animated.View style={[styles.part, style]}>
      {title && (
        <AppText weight="heavy" tone="accent" className="text-base text-center">
          {title}
        </AppText>
      )}
      <View style={[styles.card, cardShadow]}>{children}</View>
    </Animated.View>
  );
}

interface RowProps {
  icon: ComponentProps<typeof MaterialCommunityIcons>['name'];
  iconColor: string;
  barColor: string;
  before: number;
  after: number;
  total: number;
  /** When the bar starts to fill, from the moment this isn't null. */
  delayMs: number | null;
  /** The whole row in one sentence. */
  label: string;
  /** Least width of the count and of what stands right of it, the same in both rows. */
  countW: number;
  sideW: number;
  testID: string;
  /** What the pack brought, on the right. Pops in as the bar starts to fill. */
  children?: React.ReactNode;
}

function ProgressRow({ icon, iconColor, barColor, before, after, total, delayMs, label, countW, sideW, testID, children }: RowProps) {
  const rests = REDUCE_MOTION || after === before;
  const { fontScale } = useWindowDimensions();
  const scale = Math.min(fontScale, MAX_SCALE);
  const [count, setCount] = useState(rests ? after : before);
  const fill = useSharedValue(count);
  const shown = useSharedValue(rests ? 1 : 0);
  useEffect(() => {
    if (rests || delayMs === null) return;
    const timer = setTimeout(() => {
      setCount(after);
      fill.set(withTiming(after, { duration: BAR_MS, easing: Easing.inOut(Easing.cubic) }));
      shown.set(withSpring(1, SPRING.pop));
    }, delayMs);
    return () => clearTimeout(timer);
  }, [rests, after, delayMs, fill, shown]);
  const fillStyle = useAnimatedStyle(() => ({ width: `${(100 * fill.value) / total}%` }));
  const sideStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, shown.value),
    transform: [{ scale: 0.9 + 0.1 * shown.value }],
  }));
  return (
    <View style={styles.row} accessible accessibilityLabel={label} testID={testID}>
      <MaterialCommunityIcons name={icon} size={16} color={iconColor} />
      <View style={styles.track}>
        <Animated.View style={[styles.fill, { backgroundColor: barColor }, fillStyle]} />
      </View>
      <View style={[styles.count, { minWidth: countW }]}>
        {/* The counter grows with the phone's font size without a limit, so its own size makes up for it. */}
        <AnimatedCounter
          value={count}
          suffix={`/${total}`}
          size={(TEXT * scale) / fontScale}
          weight="heavy"
          accessible={false}
        />
      </View>
      {(children || sideW > 0) && (
        <Animated.View style={[styles.side, { minWidth: sideW }, sideStyle]}>{children}</Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  cards: { alignSelf: 'stretch', gap: 8 },
  part: { gap: 6 },
  card: { backgroundColor: colors.card, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  track: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.line, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  count: { alignItems: 'flex-end' },
  side: { alignItems: 'flex-end' },
  found: { backgroundColor: colors.accent.DEFAULT, borderRadius: 999, paddingHorizontal: 7 },
  wood: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
