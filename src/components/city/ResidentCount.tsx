import { Group, Path } from '@shopify/react-native-skia';
import React, { memo, useState } from 'react';
import { View } from 'react-native';

import { REDUCE_MOTION } from '../../theme/motion';
import { cardShadow } from '../../theme/tokens';
import { StillCanvas } from '../effects/StillCanvas';
import { AnimatedCounter } from '../ui/AnimatedCounter';
import { Tap } from '../ui/Tap';
import { useToastStore } from '../ui/toast';
import { beaverFace } from './beaverSheet';

/** The round picture and the beaver's face in it (dp). */
const SIZE = 46;
const FACE = 36;
/** Drawing units across the face (`beaverFace`), outline and ears included. */
const FACE_UNITS = 44;

const Face = memo(function Face() {
  const scale = FACE / FACE_UNITS;
  return (
    <StillCanvas style={{ width: FACE, height: FACE }}>
      <Group transform={[{ translateX: FACE / 2 }, { translateY: FACE / 2 }, { scale }]}>
        {beaverFace().map(({ d, color, line }, i) => (
          <Path
            key={i}
            path={d}
            color={color}
            style={line ? 'stroke' : 'fill'}
            strokeWidth={line ?? 0}
            strokeJoin="round"
            strokeCap="round"
          />
        ))}
      </Group>
    </StillCanvas>
  );
});

/** How many beavers live in the city: a face with the number under it. One stop for screen readers. */
export function ResidentCount({ count, onPress }: { count: number; onPress: () => void }) {
  // Toasts lie over the header, and the one about new beavers would hide the number rolling: it waits
  // until they are gone.
  const covered = useToastStore((s) => s.toasts.some((t) => !t.closing));
  const [shown, setShown] = useState(count);
  if (shown !== count && (REDUCE_MOTION || !covered)) setShown(count);
  return (
    <Tap
      onPress={onPress}
      haptics="tick"
      testID="city-residents"
      accessibilityLabel={`${count} ${count === 1 ? 'resident' : 'residents'}`}
      className="items-center"
    >
      <View className="rounded-full bg-accent-soft items-center justify-center" style={{ width: SIZE, height: SIZE }}>
        <Face />
      </View>
      <View className="bg-card rounded-full px-2 -mt-2.5" style={cardShadow}>
        <AnimatedCounter value={shown} size={12} accessible={false} />
      </View>
    </Tap>
  );
}
