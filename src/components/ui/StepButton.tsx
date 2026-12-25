import React from 'react';
import { View } from 'react-native';

import { colors } from '../../theme/tokens';
import { Tap } from './Tap';
import { Feather } from './icons';

/** Touch area outside the button, in dp. A neighbour has to stay this far away. */
export const STEP_SLOP = 3;

/**
 * − or + beside a number (daily goal, Recycle): a 28 dp circle in a 38.5 dp
 * button that takes taps in 44.5 dp. The slop makes up the difference because
 * a bigger button would take room from the label on a narrow phone (#298).
 */
export function StepButton({
  icon,
  label,
  onPress,
  disabled = false,
  tint = 'bg-mint',
  testID,
}: {
  icon: 'minus' | 'plus';
  /** What a screen reader says. */
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** The circle's colour class. */
  tint?: 'bg-mint' | 'bg-mint-soft';
  testID: string;
}) {
  return (
    <Tap
      onPress={onPress}
      disabled={disabled}
      haptics="tick"
      hitSlop={STEP_SLOP}
      accessibilityLabel={label}
      testID={testID}
      className="w-11 h-11 items-center justify-center"
    >
      <View className={`w-8 h-8 rounded-full items-center justify-center ${disabled ? 'bg-line' : tint}`}>
        <Feather name={icon} size={15} color={disabled ? colors.muted : colors.primary.dark} />
      </View>
    </Tap>
  );
}
