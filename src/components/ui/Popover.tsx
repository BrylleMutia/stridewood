import React, { useEffect } from 'react';
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeOut, Keyframe, ReduceMotion } from 'react-native-reanimated';

import { entrance } from '../../theme/motion';
import { cardShadow } from '../../theme/tokens';

const CARET = 14;

// A small move and fade from the trigger's side: calm, no overshoot.
const popFrom = (y: number) =>
  new Keyframe({
    0: { opacity: 0, transform: [{ translateY: y }, { scale: 0.96 }] },
    100: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }], easing: Easing.out(Easing.cubic) },
  })
    .duration(180)
    .reduceMotion(ReduceMotion.System);
const POP_IN = { above: popFrom(6), below: popFrom(-6) };
const POP_OUT = FadeOut.duration(110);

export interface PopoverProps {
  open: boolean;
  onClose: () => void;
  /**
   * The space the panel may use, in the parent's coordinates (the parent should
   * be the screen's root view, so the panel and its backdrop are inside its
   * bounds: Android doesn't deliver touches to children drawn outside their
   * parent). The panel sits at the end next to its trigger, as tall as its
   * content, and scrolls once that is taller than the space (large font sizes).
   */
  area: { left: number; width: number; top: number; bottom: number };
  /** Distance from the panel's left edge to the caret's centre: the trigger's centre. */
  caretX: number;
  /** Where the panel is, seen from its trigger. */
  side?: 'above' | 'below';
  children: React.ReactNode;
  testID?: string;
}

/**
 * A white tooltip panel above or below its trigger, with a caret pointing at it.
 * Any touch outside, a tap on it or Android back closes it; the content is for
 * reading, so the panel itself has no controls.
 */
export function Popover({ open, onClose, area, caretX, side = 'above', children, testID }: PopoverProps) {
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [open, onClose]);

  if (!open) return null;
  const below = side === 'below';
  return (
    <>
      {/* Catches the first touch anywhere else on screen and closes the popover. */}
      <View style={StyleSheet.absoluteFill} onTouchStart={onClose} testID={testID ? `${testID}-backdrop` : undefined} />
      <Animated.View
        entering={entrance(POP_IN[side])}
        exiting={POP_OUT}
        pointerEvents="box-none"
        style={[
          {
            position: 'absolute',
            justifyContent: below ? 'flex-start' : 'flex-end',
            transformOrigin: `${caretX}px ${below ? '0%' : '100%'}`,
          },
          area,
        ]}
      >
        <View className="bg-card rounded-tile" style={[cardShadow, { flexShrink: 1 }]} testID={testID}>
          <ScrollView className="rounded-tile" style={{ flexGrow: 0 }} persistentScrollbar>
            {/* A tap closes, a drag scrolls. The responder has to be inside the ScrollView: only a view
                above the current responder can take the touch over from it. */}
            <View className="p-4" onStartShouldSetResponder={() => true} onResponderRelease={onClose}>
              {children}
            </View>
          </ScrollView>
        </View>
        {/* Caret: a turned square tucked under the panel's edge. */}
        <View
          className="bg-card"
          style={{
            position: 'absolute',
            [below ? 'top' : 'bottom']: -CARET / 2 + 1,
            left: caretX - CARET / 2,
            width: CARET,
            height: CARET,
            [below ? 'borderTopLeftRadius' : 'borderBottomRightRadius']: 3,
            transform: [{ rotate: '45deg' }],
          }}
        />
      </Animated.View>
    </>
  );
}
