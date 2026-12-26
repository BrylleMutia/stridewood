import React, { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';

import { REDUCE_MOTION, SPRING } from '../../theme/motion';
import { cardShadow, colors } from '../../theme/tokens';
import { Feather } from '../ui/icons';
import { Tap } from '../ui/Tap';

const SIZE = 44;
const GAP = 10;
/** What `buttonSpot` needs to know about the pair. */
export const PLACE_BUTTONS = { w: 2 * SIZE + GAP, h: SIZE };

/**
 * Remove and confirm, floating over the preview on the map. `spot` is their top left corner
 * in the map view and follows the camera on the UI thread.
 */
export function PlaceButtons({
  spot,
  visible,
  canBuild,
  confirmLabel,
  onRemove,
  onConfirm,
}: {
  spot: SharedValue<{ x: number; y: number }>;
  /** 0 while the preview is carried around, else 1. */
  visible: SharedValue<number>;
  canBuild: boolean;
  /** What the confirm button reads out ("Build Bakery here"). */
  confirmLabel: string;
  onRemove: () => void;
  onConfirm: () => void;
}) {
  // From an effect, not `entering`: an entrance that starts on a busy JS thread can leave
  // its view hidden (AGENTS.md §5), and the map redraws at this very moment.
  const shown = useSharedValue(REDUCE_MOTION ? 1 : 0);
  useEffect(() => {
    shown.set(withSpring(1, SPRING.pop));
  }, [shown]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, shown.value) * visible.value,
    transform: [{ translateX: spot.value.x }, { translateY: spot.value.y }, { scale: 0.9 + 0.1 * shown.value }],
  }));

  return (
    <Animated.View
      pointerEvents="box-none"
      className="absolute left-0 top-0 flex-row"
      style={[{ width: PLACE_BUTTONS.w, height: PLACE_BUTTONS.h, gap: GAP }, style]}
    >
      <Round icon="x" label="Remove preview" testID="place-remove" onPress={onRemove} />
      <Round icon="check" label={confirmLabel} testID="place-confirm" onPress={onConfirm} filled disabled={!canBuild} />
    </Animated.View>
  );
}

function Round({
  icon,
  label,
  onPress,
  filled,
  disabled,
  testID,
}: {
  icon: 'x' | 'check';
  label: string;
  onPress: () => void;
  filled?: boolean;
  disabled?: boolean;
  testID: string;
}) {
  const bg = disabled ? 'bg-line' : filled ? 'bg-primary' : 'bg-card';
  const color = disabled ? colors.muted : filled ? colors.card : colors.ink.DEFAULT;
  return (
    <View>
      <Tap
        onPress={onPress}
        disabled={disabled}
        testID={testID}
        accessibilityLabel={label}
        // Building has its own, stronger haptic.
        haptics={filled ? false : 'light'}
        className={`rounded-full items-center justify-center ${bg}`}
        surfaceStyle={[cardShadow, { width: SIZE, height: SIZE }]}
      >
        <Feather name={icon} size={20} color={color} />
      </Tap>
    </View>
  );
}
