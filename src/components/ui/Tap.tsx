import React from 'react';
import { Pressable, View, type AccessibilityRole, type Insets, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { haptic } from '../../lib/haptics';
import { SPRING } from '../../theme/motion';

export interface TapProps {
  onPress?: () => void;
  disabled?: boolean;
  /** Classes for the visible surface. */
  className?: string;
  /** Inline style for the visible surface (shadows, dynamic colours). */
  surfaceStyle?: StyleProp<ViewStyle>;
  /** Style for the outer touch target (layout in the parent: flex, margins). */
  style?: StyleProp<ViewStyle>;
  haptics?: 'tick' | 'light' | 'medium' | false;
  /** How far the surface sinks while pressed. */
  scaleTo?: number;
  /** Extra touch area. Margins in `className` already count as touch area; the slop starts outside them. */
  hitSlop?: number | Insets;
  accessibilityLabel?: string;
  /** What a screen reader calls it ("tab", "radio"…); a button unless said otherwise. */
  role?: AccessibilityRole;
  /**
   * The chosen one of a set (tab, filter chip, range). Screen readers say
   * "selected", so never add it to the label text.
   */
  selected?: boolean;
  /** Stable id for end-to-end tests (Android view id). */
  testID?: string;
  children?: React.ReactNode;
}

/**
 * Every tappable thing in the app goes through this: it sinks on touch-down
 * and springs back on release, plus a haptic tick. Press-in is quick with no
 * overshoot; the release settles with one small swell (SPRING.release).
 */
export function Tap({
  onPress,
  disabled,
  className = '',
  surfaceStyle,
  style,
  haptics = 'light',
  scaleTo = 0.95,
  hitSlop,
  accessibilityLabel,
  role = 'button',
  selected,
  testID,
  children,
}: TapProps) {
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <Pressable
      disabled={disabled}
      hitSlop={hitSlop}
      testID={testID}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled, selected }}
      style={style}
      onPressIn={() => {
        scale.set(withSpring(scaleTo, SPRING.press));
      }}
      onPressOut={() => {
        scale.set(withSpring(1, SPRING.release));
      }}
      onPress={() => {
        if (haptics) haptic[haptics]();
        onPress?.();
      }}
    >
      <Animated.View style={animated}>
        <View className={className} style={surfaceStyle}>
          {children}
        </View>
      </Animated.View>
    </Pressable>
  );
}
