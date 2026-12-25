import { Feather } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { TextInput, View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { looksLikeEmail } from '../../lib/email';
import { popIn } from '../../theme/motion';
import { cardShadow, colors, fonts } from '../../theme/tokens';

/**
 * Email input in the same style as `PasswordInput` / the name field: white
 * card, primary focus border, mail icon, and a check that pops in once the
 * address looks valid. The input is as tall as the card, border included: Android scrolls just far enough
 * to show the input, so a shorter one left the card's bottom edge cut off (#289).
 */
export function EmailField({
  value,
  onChangeText,
  autoFocus,
  valid = looksLikeEmail(value),
  label,
  onFocusChange,
  testID,
}: {
  value: string;
  onChangeText: (v: string) => void;
  autoFocus?: boolean;
  /** Shows the check. Only for a form with a stricter rule than the login's. */
  valid?: boolean;
  /** What a screen reader calls the field. */
  label?: string;
  onFocusChange?: (focused: boolean) => void;
  testID?: string;
}) {
  const [focused, setFocused] = useState(false);
  const change = (next: boolean) => {
    setFocused(next);
    onFocusChange?.(next);
  };
  const focus = useSharedValue(0);
  useEffect(() => {
    focus.set(withTiming(focused ? 1 : 0, { duration: 160 }));
  }, [focused, focus]);
  const fieldStyle = useAnimatedStyle(() => ({
    borderColor: interpolateColor(focus.value, [0, 1], [colors.card, colors.primary.DEFAULT]),
  }));

  return (
    <Animated.View
      className="flex-row items-center bg-card rounded-tile pl-4 pr-3"
      style={[cardShadow, { height: 56, borderWidth: 2 }, fieldStyle]}
    >
      <Feather name="mail" size={17} color={focused ? colors.primary.dark : colors.muted} />
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder="you@example.com"
        placeholderTextColor={colors.muted}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        autoFocus={autoFocus}
        onFocus={() => change(true)}
        onBlur={() => change(false)}
        style={{ flex: 1, alignSelf: 'stretch', marginVertical: -2, marginLeft: 10, fontFamily: fonts.semi, fontSize: 16, color: colors.ink.DEFAULT }}
      />
      {valid && (
        <Animated.View entering={popIn()}>
          <View className="w-6 h-6 rounded-full bg-primary items-center justify-center">
            <Feather name="check" size={13} color="#FFFFFF" />
          </View>
        </Animated.View>
      )}
    </Animated.View>
  );
}
