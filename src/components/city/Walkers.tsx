import { Atlas, FilterMode, MipmapMode, useColorBuffer, useRectBuffer, useRSXformBuffer } from '@shopify/react-native-skia';
import { useIsFocused } from 'expo-router';
import React, { memo, useCallback, useEffect, useInsertionEffect, useState } from 'react';
import { AppState } from 'react-native';
import {
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withTiming,
  type FrameInfo,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';

import { walkersOf } from '../../logic/residents';
import { layerCounts, moversAfter, sameTown, spotsOf, stampsAt, strollsOf, takenLots, type Mover, type Stamp, type Stroll } from '../../logic/strolls';
import type { Placed } from '../../state/gameLogic';
import { REDUCE_MOTION } from '../../theme/motion';
import { beaverSheet, CELL_H, CELL_W, FEET_X, FEET_Y, STAMP_SCALE } from './beaverSheet';
import { townObjects, type TownObjects } from './townScene';

/**
 * The beavers walking through the City tab's town. One clock on the UI thread moves them all;
 * React only takes part when the town changes. Who walks where is in logic/residents.ts, the
 * rest of the rules in logic/strolls.ts.
 */

/**
 * They move at most 30 times a second, so an open map doesn't redraw at the screen's full rate for
 * them. A bit less than a 30th: on a 60 Hz screen every second frame must count.
 */
const REST = 1000 / 30 - 4;
/** Beavers that can't walk on after a change fade out and in (ms). */
const FADE = 260;
/** Small beavers are drawn from a larger picture; without this their outlines flicker. */
const SAMPLING = { filter: FilterMode.Linear, mipmap: MipmapMode.Linear };

/** What walks through a town, as the UI thread gets it. */
interface Crowd {
  strolls: Stroll[];
  /** The layer of each spot (`spotAt`). */
  layerOf: Record<number, number>;
  layers: number;
  /** Not the town that was on the map before. */
  fresh: boolean;
}

/** A town with the beavers' places worked out. */
export interface PeopledTown extends TownObjects {
  placed: readonly Placed[];
  cityId: string | null;
  crowd: Crowd;
  /** Per layer: how many beavers can be in it at once. */
  counts: number[];
}

function peopled(placed: readonly Placed[], cityId: string | null, last: PeopledTown | null): PeopledTown {
  const sameCity = last !== null && last.cityId === cityId;
  if (sameCity && sameTown(last.placed, placed)) return { ...last, placed };
  const before = sameCity ? last.crowd.strolls : [];
  const strolls = strollsOf(walkersOf({ city: [...placed] }), before);
  const routes = strolls.map((s) => s.route);
  // Whoever can't walk on fades out where it was, so its old route needs its places too.
  const left = before.map((s) => s.route).filter((r) => !routes.includes(r));
  const spots = new Map([...spotsOf(left, takenLots(placed)), ...spotsOf(routes)]);
  const scene = townObjects(placed, [...spots.values()]);
  const layerOf: Record<number, number> = {};
  [...spots.keys()].forEach((key, i) => {
    layerOf[key] = scene.layerOf[i];
  });
  const layers = scene.layers.length;
  return {
    ...scene,
    placed,
    cityId,
    crowd: { strolls, layerOf, layers, fresh: !sameCity },
    counts: layerCounts([...routes, ...left], layerOf, layers),
  };
}

/** The town as it is drawn. The same objects until something in it really changes: every refresh brings a new list. */
export function usePeopledTown(placed: readonly Placed[], cityId: string | null): PeopledTown {
  const [town, setTown] = useState(() => peopled(placed, cityId, null));
  if (town.placed === placed && town.cityId === cityId) return town;
  const now = peopled(placed, cityId, town);
  setTown(now);
  return now;
}

function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => sub.remove();
  }, []);
  return active;
}

export interface Walkers {
  /** Per layer, who is drawn where right now. */
  stamps: SharedValue<Stamp[][]>;
  /** The town changed. Call it when its drawing changes. */
  enter: (crowd: Crowd) => void;
}

/** `shown`: false while the map can't show beavers (the top view). They stand still then, and while the map is covered. */
export function useWalkers(town: PeopledTown, shown: boolean): Walkers {
  const clock = useSharedValue(0);
  const waited = useSharedValue(0);
  const drawing = useSharedValue(0);
  const fade = useSharedValue(1);
  const movers = useSharedValue<Mover[]>([]);
  const places = useSharedValue<Pick<Crowd, 'layerOf' | 'layers'>>({ layerOf: {}, layers: 0 });

  const tick = useCallback(
    ({ timeSincePreviousFrame }: FrameInfo) => {
      'worklet';
      // After a pause the first frame would count all of it.
      const dt = Math.min(timeSincePreviousFrame ?? 0, 100);
      // The frame after a move takes as long as drawing it did. On a slow phone or in a huge town they
      // move less often, so that at least half the time stays free: every other animation would stutter otherwise.
      if (waited.value === 0) drawing.set(dt);
      const time = waited.value + dt;
      const due = time >= Math.max(REST, drawing.value * 2 - 4);
      waited.set(due ? 0 : time);
      if (due) clock.set(clock.value + time / 1000);
    },
    [clock, waited, drawing],
  );
  const frames = useFrameCallback(tick, false);
  const focused = useIsFocused();
  const appActive = useAppActive();
  const walking = shown && focused && appActive && !REDUCE_MOTION && town.crowd.strolls.length > 0;
  useEffect(() => {
    frames.setActive(walking);
  }, [frames, walking]);

  const enter = useCallback(
    (crowd: Crowd) =>
      scheduleOnUI(() => {
        'worklet';
        movers.set(moversAfter(movers.value, crowd.strolls, clock.value, crowd.fresh));
        places.set({ layerOf: crowd.layerOf, layers: crowd.layers });
        fade.set(0);
        fade.set(withTiming(1, { duration: FADE }));
      }),
    [movers, places, fade, clock],
  );

  const stamps = useDerivedValue(() =>
    stampsAt(movers.value, places.value.layerOf, places.value.layers, clock.value, fade.value, REDUCE_MOTION),
  );
  return { stamps, enter };
}

/**
 * Goes inside the `<Canvas>` and draws nothing: the beavers of a changed town come in just before
 * its drawing does. The canvas commits some frames after the screen, so an effect of the map itself
 * would send them through the old town.
 */
export function WalkersEnter({ crowd, enter }: { crowd: Crowd; enter: Walkers['enter'] }) {
  useInsertionEffect(() => enter(crowd), [crowd, enter]);
  return null;
}

/** The beavers between two groups of buildings: one draw call. */
export const WalkerLayer = memo(function WalkerLayer({
  layer,
  count,
  stamps,
}: {
  layer: number;
  count: number;
  stamps: Walkers['stamps'];
}) {
  const transforms = useRSXformBuffer(count, (val, i) => {
    'worklet';
    const stamp = stamps.value[layer]?.[i];
    if (stamp) val.set(STAMP_SCALE, 0, stamp.x - FEET_X * STAMP_SCALE, stamp.y - FEET_Y * STAMP_SCALE);
    else val.set(0, 0, 0, 0);
  });
  const sprites = useRectBuffer(count, (val, i) => {
    'worklet';
    val.setXYWH((stamps.value[layer]?.[i]?.picture ?? 0) * CELL_W, 0, CELL_W, CELL_H);
  });
  const tints = useColorBuffer(count, (val, i) => {
    'worklet';
    val[0] = val[1] = val[2] = 1;
    val[3] = stamps.value[layer]?.[i]?.opacity ?? 0;
  });
  return (
    <Atlas image={beaverSheet()} sprites={sprites} transforms={transforms} colors={tints} colorBlendMode="modulate" sampling={SAMPLING} />
  );
});
