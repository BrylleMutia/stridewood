import React from 'react';
import { View, type ViewProps } from 'react-native';

import { cardShadow, colors } from '../../theme/tokens';
import { AnimatedCounter } from './AnimatedCounter';
import { AppText } from './AppText';
import { Tap, type TapProps } from './Tap';
import { WoodChip } from './WoodIcon';
import { Feather } from './icons';

export type FeatherName = React.ComponentProps<typeof Feather>['name'];

/** Screen-reader role and selected state, passed straight to `Tap`. */
type A11yChoice = Pick<TapProps, 'role' | 'selected'>;

/** White rounded surface with the soft green shadow from the reference. */
export function Card({ className = '', style, ...rest }: ViewProps & { className?: string }) {
  return <View {...rest} className={`bg-card rounded-card ${className}`} style={[cardShadow, style]} />;
}

/** White circular icon button (back, bell, search). */
export function IconButton({
  icon,
  onPress,
  dot,
  size = 44,
  flat,
  accessibilityLabel,
  role,
  selected,
  testID,
}: A11yChoice & {
  icon: FeatherName;
  onPress?: () => void;
  /** Small orange notification dot. */
  dot?: boolean;
  size?: number;
  /** Just the icon, for a button on a card: no second surface or shadow there (DESIGN.md §5). */
  flat?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}) {
  return (
    <Tap
      onPress={onPress}
      testID={testID}
      role={role}
      selected={selected}
      accessibilityLabel={accessibilityLabel ?? icon}
      className={`rounded-full items-center justify-center ${flat ? '' : 'bg-card'}`}
      surfaceStyle={[!flat && cardShadow, { width: size, height: size }]}
    >
      <Feather name={icon} size={size * 0.43} color={colors.ink.DEFAULT} />
      {dot && (
        <View
          className="absolute rounded-full bg-accent border-2 border-card"
          style={{ width: 10, height: 10, top: size * 0.24, right: size * 0.26 }}
        />
      )}
    </Tap>
  );
}

/**
 * The big call-to-action ("Book Now" in the reference). One `primary` per
 * screen; a second action next to it uses `outline` so the two never compete.
 */
export function PillButton({
  label,
  onPress,
  disabled,
  variant = 'primary',
  icon,
  price,
  priceBelow,
  style,
  role,
  selected,
  testID,
}: A11yChoice & {
  testID?: string;
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  /** `danger` is for the confirm of a destructive action (it replaces the screen's primary button). */
  variant?: 'primary' | 'accent' | 'soft' | 'outline' | 'danger';
  icon?: FeatherName;
  /** Wood cost shown after the label ("Buy pack · 🪵 200"), so the price is visible at the tap. */
  price?: number;
  /**
   * The price on its own line under the label, for a button too narrow for both: beside a
   * price the label shrinks, and breaks inside a word (#309). Not together with `icon`.
   */
  priceBelow?: boolean;
  style?: ViewProps['style'];
}) {
  const bg = disabled
    ? 'bg-line'
    : variant === 'accent'
      ? 'bg-accent'
      : variant === 'danger'
        ? 'bg-danger'
        : variant === 'soft'
        ? 'bg-primary-soft'
        : variant === 'outline'
          ? 'bg-card border-2 border-primary'
          : 'bg-primary';
  const light = variant === 'soft' || variant === 'outline';
  // Disabled buttons often carry the message ("~3,000 more steps to go"), so their text stays readable.
  const tone = disabled ? 'soft' : light ? 'primary' : 'white';
  const iconColor = disabled ? colors.ink.soft : light ? colors.primary.dark : colors.card;
  const cost = price !== undefined && (
    <>
      <WoodChip className="mr-1.5" />
      <AppText weight="strong" tone={tone} className="text-base">
        {formatNumber(price)}
      </AppText>
    </>
  );
  return (
    <Tap
      onPress={onPress}
      disabled={disabled}
      haptics="medium"
      style={style}
      testID={testID}
      role={role}
      selected={selected}
      accessibilityLabel={price === undefined ? undefined : `${label}, ${formatNumber(price)} Wood`}
      className={`min-h-[56px] py-2 px-6 rounded-tile items-center justify-center ${priceBelow ? '' : 'flex-row'} ${bg}`}
    >
      {icon && <Feather name={icon} size={18} color={iconColor} style={{ marginRight: 8 }} />}
      <AppText weight="strong" tone={tone} className="text-base text-center shrink">
        {label}
      </AppText>
      {cost && priceBelow && <View className="flex-row items-center">{cost}</View>}
      {cost && !priceBelow && (
        <>
          <AppText weight="strong" tone={tone} className="text-base mx-2">
            ·
          </AppText>
          {cost}
        </>
      )}
    </Tap>
  );
}

/** A low-emphasis action under a screen's main button ("Skip for now"). Same height as PillButton. */
export function TextButton({
  label,
  icon,
  onPress,
  role,
  selected,
  testID,
}: A11yChoice & {
  label: string;
  /** Optional Feather icon before the label ("Paste code"). */
  icon?: FeatherName;
  onPress?: () => void;
  testID?: string;
}) {
  return (
    <Tap
      onPress={onPress}
      haptics="tick"
      testID={testID}
      role={role}
      selected={selected}
      className="h-14 flex-row items-center justify-center"
    >
      {icon ? <Feather name={icon} size={16} color={colors.ink.soft} style={{ marginRight: 8 }} /> : null}
      <AppText weight="strong" tone="soft" className="text-base">
        {label}
      </AppText>
    </Tap>
  );
}

/** Square companion button next to a PillButton (the bookmark in the reference). */
export function SquareButton({
  icon,
  onPress,
  active,
  outline,
  accessibilityLabel,
  role,
  selected,
  testID,
}: A11yChoice & {
  icon: FeatherName;
  onPress?: () => void;
  active?: boolean;
  /** Next to a filled main button: keeps "one filled button per screen". */
  outline?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const bg = outline
    ? active
      ? 'bg-primary-soft border-2 border-primary'
      : 'bg-card border-2 border-primary'
    : active
      ? 'bg-primary-dark'
      : 'bg-primary';
  return (
    <Tap
      onPress={onPress}
      testID={testID}
      role={role}
      selected={selected}
      accessibilityLabel={accessibilityLabel ?? icon}
      className={`w-14 h-14 rounded-tile items-center justify-center ${bg}`}
    >
      <Feather name={icon} size={20} color={outline ? colors.primary.dark : colors.card} />
    </Tap>
  );
}

/** "Popular Now ····· View All" */
export function SectionHeader({
  title,
  action,
  onAction,
  right,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
  /** Custom content in the action's place (e.g. a status chip). Wins over `action`. */
  right?: React.ReactNode;
}) {
  return (
    <View className="flex-row flex-wrap items-center justify-between mb-4" style={{ columnGap: 8, rowGap: 4 }}>
      {/* `accessible`: an Android Text is only its own stop when focusable; otherwise TalkBack
          folds the heading into the whole section when that section is a scroll-view child (#162). */}
      <AppText weight="heavy" className="text-xl" accessible accessibilityRole="header">
        {title}
      </AppText>
      {right}
      {!right && action && onAction && (
        <Tap onPress={onAction} haptics="tick" hitSlop={10}>
          <AppText weight="semi" tone="soft" className="text-sm">
            {action}
          </AppText>
        </Tap>
      )}
      {/* Without a handler it's a label, not a control: no press feedback. */}
      {!right && action && !onAction && (
        <AppText weight="semi" tone="soft" className="text-sm">
          {action}
        </AppText>
      )}
    </View>
  );
}

/** The orange price badge that overlaps card corners. `wood` puts the Wood coin before the amount ("🪵 200"). */
export function PriceTag({ label, wood }: { label: string; wood?: boolean }) {
  return (
    <View
      className={`flex-row items-center bg-accent rounded-chip py-2 border-[3px] border-card ${wood ? 'pl-1.5 pr-3' : 'px-3'}`}
      style={{ boxShadow: '0px 4px 8px rgba(255, 138, 60, 0.3)' }}
    >
      {wood && (
        // White chip, like the balance pill's: keeps the brown log readable on orange.
        <WoodChip tone="card" size={18} className="mr-1.5" />
      )}
      <AppText weight="heavy" tone="white" className="text-base">
        {label}
      </AppText>
    </View>
  );
}

/** Location-pin + rating style meta row ("📍 Greenland ☆ 4,8"). */
export function Meta({ icon, label, color, testID }: { icon: FeatherName; label: string; color?: string; testID?: string }) {
  return (
    <View className="flex-row items-center">
      <Feather name={icon} size={13} color={color ?? colors.accent.DEFAULT} />
      <AppText tone="soft" className="text-xs ml-1 shrink" testID={testID}>
        {label}
      </AppText>
    </View>
  );
}

/**
 * Spendable Wood balance. Tappable when given `onPress`; `canBuy` adds a shopping-bag cue.
 * One screen-reader stop that says what the number is ("300 Wood").
 */
export function WoodPill({
  balance,
  prefix,
  compact,
  canBuy,
  onPress,
  testID,
  accessibilityLabel = `${prefix ?? ''}${formatNumber(balance)} Wood`,
  role,
  selected,
  rollMs,
}: A11yChoice & {
  /** How long a digit takes to settle; shorter while the number climbs fast. */
  rollMs?: number;
  balance: number;
  /** "+" when the number is Wood just won, not the balance. */
  prefix?: string;
  compact?: boolean;
  canBuy?: boolean;
  onPress?: () => void;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const className = `flex-row items-center bg-card rounded-full ${compact ? 'px-3 py-1.5' : 'px-4 py-2'}`;
  const content = (
    <>
      <WoodChip className="mr-1.5" />
      {/* Rolls on every change, so spending and earning Wood are felt, not just shown. */}
      <AnimatedCounter
        value={balance}
        prefix={prefix}
        size={compact ? 14 : 16}
        duration={rollMs}
        accessible={false}
        testID="wood-balance"
      />
      {canBuy && (
        <View className="ml-1.5">
          <Feather name="shopping-bag" size={13} color={colors.accent.DEFAULT} />
        </View>
      )}
    </>
  );
  if (!onPress) {
    return (
      <View className={className} style={cardShadow} accessible accessibilityLabel={accessibilityLabel}>
        {content}
      </View>
    );
  }
  return (
    <Tap
      onPress={onPress}
      testID={testID}
      role={role}
      selected={selected}
      accessibilityLabel={accessibilityLabel}
      className={className}
      surfaceStyle={cardShadow}
    >
      {content}
    </Tap>
  );
}

const STAT_TINT = {
  primary: { bg: 'bg-primary-soft', icon: colors.primary.dark },
  accent: { bg: 'bg-accent-soft', icon: colors.accent.DEFAULT },
  sky: { bg: 'bg-sky-soft', icon: colors.sky.dark },
} as const;

export interface Stat {
  icon: FeatherName;
  /** "≈" in front of a number that is estimated, not measured. */
  prefix?: string;
  value: string;
  unit: string;
  label: string;
  /** The whole tile in words, for screen readers. */
  spoken: string;
  tint: keyof typeof STAT_TINT;
}

/**
 * Number with its unit on the same baseline ("≈ 2.3 km"). With large text the unit wraps
 * under the number. It fills the tile's width: Android can measure a shrink-wrapped text
 * a hair too narrow, which would wrap it at any size.
 *
 * `leading-7` on the prefix is the number's line height (`text-xl`): Android gives every line
 * the height of the text's first piece, so the prefix's own one cut the number off (#273).
 */
function StatValue({ prefix, value, unit }: Pick<Stat, 'prefix' | 'value' | 'unit'>) {
  return (
    <AppText weight="heavy" className="text-xl mt-2 self-stretch text-center">
      {prefix && (
        <AppText weight="semi" tone="soft" className="text-xs leading-7">
          {`${prefix}\u00A0`}
        </AppText>
      )}
      {value}
      <AppText weight="semi" tone="soft" className="text-xs">
        {` ${unit}`}
      </AppText>
    </AppText>
  );
}

/** One stat on its own soft brand tint, centred. One screen-reader stop that reads `spoken`. */
export function StatTile({ icon, prefix, value, unit, label, spoken, tint }: Stat) {
  const t = STAT_TINT[tint];
  // A plain View, not Card: Card sets bg-card, and two bg classes on one element have no reliable winner.
  return (
    <View className={`flex-1 rounded-tile items-center px-2 py-3 ${t.bg}`} accessible accessibilityLabel={spoken}>
      <View className="w-9 h-9 rounded-full items-center justify-center bg-card">
        <Feather name={icon} size={17} color={t.icon} />
      </View>
      <StatValue prefix={prefix} value={value} unit={unit} />
      <AppText tone="soft" className="text-xs">
        {label}
      </AppText>
    </View>
  );
}

export const formatNumber = (n: number) => Math.round(n).toLocaleString('en-US');
