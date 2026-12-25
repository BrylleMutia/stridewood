import React, { useEffect, useState } from 'react';
import { Keyboard, Platform, View, type KeyboardEvent, type ViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { roomBelow } from '../../logic/keyboardRoom';

/**
 * A full-height screen that ends above the keyboard, or above the navigation bar while the
 * keyboard is closed, so a button at its bottom stays visible. Its children don't add the
 * bottom inset themselves.
 *
 * Not React Native's `KeyboardAvoidingView`: it adds its room to the bottom inset, which in
 * Expo Go already includes the keyboard (see `roomBelow`).
 */
export function AboveKeyboard({ children, style, onLayout, ...props }: ViewProps) {
  const insets = useSafeAreaInsets();
  const [height, setHeight] = useState(0);
  // The keyboard can already be open when the screen appears.
  const [keyboardTop, setKeyboardTop] = useState<number | null>(() => Keyboard.metrics()?.screenY ?? null);

  useEffect(() => {
    // iOS says it beforehand, so the screen moves along with the keyboard. Android only afterwards.
    const ios = Platform.OS === 'ios';
    const move = (e: KeyboardEvent, top: number | null) => {
      Keyboard.scheduleLayoutAnimation(e);
      setKeyboardTop(top);
    };
    const shown = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => move(e, e.endCoordinates.screenY));
    const hidden = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (e) => move(e, null));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  return (
    <View
      {...props}
      style={[style, { paddingBottom: roomBelow(height, keyboardTop, insets.bottom) }]}
      onLayout={(e) => {
        setHeight(e.nativeEvent.layout.height);
        onLayout?.(e);
      }}
    >
      {children}
    </View>
  );
}
