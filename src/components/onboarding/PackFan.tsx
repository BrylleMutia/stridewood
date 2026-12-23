import {
  Canvas,
  FilterMode,
  Group,
  Image,
  MipmapMode,
  RoundedRect,
  drawAsImage,
  rect,
  rrect,
  type SkImage,
} from '@shopify/react-native-skia';
import React, { memo, useEffect, useRef, useState } from 'react';
import { PixelRatio, View } from 'react-native';
import {
  Easing,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import type { SetListing } from '../../data/sets';
import { FAN_MAX, fanCount, fanSlot } from '../../logic/packFan';
import { REDUCE_MOTION, SPRING } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { PACK_ASPECT } from '../pack/packGeometry';
import { PackThumbArt } from '../ui/illustrations';

const PACK_W = 44;
const PACK_H = Math.round(PACK_W * PACK_ASPECT);
/** Fits ten packs, the outer ones turned and lower than the middle. */
const FAN_W = 208;
const FAN_H = 96;
const CENTER_Y = PACK_H / 2 + 4;
/** White rim, so packs of one colour stay apart where they overlap. */
const RIM = 1.5;
const CORNER = 5;
/** Clear edge around the picture, so a turned pack keeps smooth sides. */
const EDGE = 1;
const PIC_W = PACK_W + (RIM + EDGE) * 2;
const PIC_H = PACK_H + (RIM + EDGE) * 2;
const SMOOTH = { filter: FilterMode.Linear, mipmap: MipmapMode.None };
/** The back skyline is drawn wider than the pack; a thumbnail's own canvas cuts it off, here the pack must. */
const PACK_CLIP = rrect(rect(0, 0, PACK_W, PACK_H), CORNER, CORNER);

const STAGGER_MS = 50;
const LEAVE_STAGGER_MS = 30;
const LEAVE_MS = 180;
/** Same as an item you don't own yet on the set page. */
const FADED = 0.4;
/** How a pack arrives: from this far below, this much more turned. */
const RISE = 22;
const TURN = 0.3;

const pictures = new Map<string, Promise<SkImage | null>>();

/**
 * One pack drawn to a bitmap, kept for the app run. The wrapper is a skyline, windows
 * and gradients, and redrawing ten of them every frame made new packs show up late.
 * A bitmap also fades as one piece, without the sun showing through the skyline.
 */
function packPicture(listing: SetListing): Promise<SkImage | null> {
  const known = pictures.get(listing.id);
  if (known) return known;
  const px = PixelRatio.get();
  const picture = drawAsImage(
    <Group transform={[{ scale: px }, { translateX: RIM + EDGE }, { translateY: RIM + EDGE }]}>
      <RoundedRect
        x={-RIM}
        y={-RIM}
        width={PACK_W + RIM * 2}
        height={PACK_H + RIM * 2}
        r={CORNER + RIM}
        color={colors.card}
      />
      <Group clip={PACK_CLIP}>
        <PackThumbArt listing={listing} width={PACK_W} />
      </Group>
    </Group>,
    { width: Math.ceil(PIC_W * px), height: Math.ceil(PIC_H * px) },
  );
  pictures.set(listing.id, picture);
  return picture;
}

/**
 * The packs a daily goal earns, held like a hand of cards. A change of goal only
 * sets new targets, so fast taps turn packs around from wherever they are. The
 * sentence under it says the number, so screen readers skip the picture.
 */
export const PackFan = memo(function PackFan({ packs, listing }: { packs: number; listing: SetListing }) {
  const { count, faded } = fanCount({ packs });
  const size = useSharedValue(count);
  const strength = useSharedValue(faded ? FADED : 1);
  const [picture, setPicture] = useState<SkImage | null>(null);

  useEffect(() => {
    let gone = false;
    void packPicture(listing).then((image) => {
      if (!gone) setPicture(image);
    });
    return () => {
      gone = true;
    };
  }, [listing]);

  useEffect(() => {
    size.set(REDUCE_MOTION ? count : withSpring(count, SPRING.settle));
  }, [size, count]);
  useEffect(() => {
    const to = faded ? FADED : 1;
    strength.set(REDUCE_MOTION ? to : withTiming(to, { duration: 200 }));
  }, [strength, faded]);

  return (
    <View className="items-center" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Canvas style={{ width: FAN_W, height: FAN_H }} pointerEvents="none">
        {Array.from({ length: FAN_MAX }, (_, i) => (
          <FanPack key={i} index={i} count={count} size={size} strength={strength} picture={picture} />
        ))}
      </Canvas>
    </View>
  );
});

function FanPack({
  index,
  count,
  size,
  strength,
  picture,
}: {
  index: number;
  count: number;
  /** The fan's animated size, shared by every pack. */
  size: SharedValue<number>;
  strength: SharedValue<number>;
  /** Null for the moment before the pack has been drawn. */
  picture: SkImage | null;
}) {
  const shown = useSharedValue(index < count ? 1 : 0);
  const before = useRef(count);

  useEffect(() => {
    const from = before.current;
    before.current = count;
    const on = index < count;
    if (on === index < from) return;
    if (REDUCE_MOTION) {
      shown.set(on ? 1 : 0);
      return;
    }
    // Left to right on the way in, last pack first on the way out.
    const turn = on ? index - from : from - 1 - index;
    shown.set(
      withDelay(
        turn * (on ? STAGGER_MS : LEAVE_STAGGER_MS),
        // Fastest at the start, so a pack is seen going the moment the goal drops.
        on ? withSpring(1, SPRING.pop) : withTiming(0, { duration: LEAVE_MS, easing: Easing.out(Easing.quad) }),
      ),
    );
  }, [shown, index, count]);

  const transform = useDerivedValue(() => {
    const slot = fanSlot(index, size.value);
    const away = 1 - shown.value;
    return [
      { translateX: FAN_W / 2 + slot.x },
      { translateY: CENTER_Y + slot.y + RISE * away },
      { rotate: slot.rotate + TURN * away },
      { scale: 1 - 0.1 * away },
    ];
  });
  const opacity = useDerivedValue(() => Math.min(1, Math.max(0, shown.value * 1.4)) * strength.value);

  return (
    <Group transform={transform}>
      <Image
        image={picture}
        x={-PIC_W / 2}
        y={-PIC_H / 2}
        width={PIC_W}
        height={PIC_H}
        fit="fill"
        sampling={SMOOTH}
        opacity={opacity}
      />
    </Group>
  );
}
