import React, { useLayoutEffect, useState } from 'react';
import { Keyboard, Platform, View, type KeyboardEvent, type ViewProps } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';

import { roomBelow } from '../../logic/keyboardRoom';

/**
 * A full-height screen that ends above the keyboard, or above the navigation bar while the
 * keyboard is closed, so a button at its bottom stays visible. Its children don't add the
 * bottom inset themselves.
 *
 * Not React Native's `KeyboardAvoidingView`: it adds its room to the bottom inset, which in
 * Expo Go already includes the keyboard (see `roomBelow`).
 */
export function AboveKeyboard({
  children,
  style,
  onLayout,
  onKeyboardChange,
  ...props
}: ViewProps & {
  /** Whether the keyboard is open: before the first layout, then before each layout it changes. */
  onKeyboardChange?: (open: boolean) => void;
}) {
  const insets = useSafeAreaInsets();
  // Starts at the window's height, so a page that opens with the keyboard up has its final size
  // in the first layout instead of shrinking right after it.
  const frame = useSafeAreaFrame();
  const [height, setHeight] = useState(frame.height);
  // The keyboard can already be open when the screen appears.
  const [keyboardTop, setKeyboardTop] = useState<number | null>(() => Keyboard.metrics()?.screenY ?? null);

  const open = keyboardTop !== null;
  useLayoutEffect(() => onKeyboardChange?.(open), [open, onKeyboardChange]);

  // A layout effect listens right after the first render, so a keyboard that comes or goes while
  // the page opens isn't missed.
  useLayoutEffect(() => {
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
