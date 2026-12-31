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

import { homeId, newHomes, residentsOf, walkersOf, WALKERS_MAX, waysIn } from '../../logic/residents';
import { standingIn } from '../../logic/standing';
import {
  heartsAt,
  layerCounts,
  moversAfter,
  sameTown,
  spotsOf,
  stampsAt,
  strollsOf,
  takenLots,
  type Crowd,
  type Mover,
  type Stamp,
} from '../../logic/strolls';
import type { Placed } from '../../state/gameLogic';
import { REDUCE_MOTION } from '../../theme/motion';
import { beaverSheet, CELL_H, CELL_W, FEET_X, FEET_Y, STAMP_SCALE } from './beaverSheet';
import { townObjects, type TownObjects } from './townScene';

/**
 * The beavers walking through the City tab's town. One clock on the UI thread moves them all;
 * React only takes part when the town or the number of them outside changes. Who walks where is in
 * logic/residents.ts, the rest of the rules in logic/strolls.ts.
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
interface TownCrowd extends Crowd {
  cityId: string | null;
  /** The layer of each spot (`spotAt`). */
  layerOf: Record<number, number>;
  layers: number;
}

/** A town with the beavers' places worked out. */
export interface PeopledTown extends TownObjects {
  placed: readonly Placed[];
  crowd: TownCrowd;
  /** Per layer: how many beavers can be in it at once. */
  counts: number[];
  /** How many hearts there can be at once. */
  hearts: number;
  /** The homes beavers moved into last (`homeId`): they go out before anyone else. */
  newest: string[];
  /** The objects that are simply there (`standingIn`). The others spring up. */
  standing: ReadonlySet<string>;
  /** Nothing is `placed` yet, but it's on its way. */
  coming: boolean;
}

function peopled(
  placed: readonly Placed[],
  cityId: string | null,
  out: number,
  coming: boolean,
  last: PeopledTown | null,
): PeopledTown {
  const sameCity = last !== null && last.crowd.cityId === cityId;
  if (sameCity && sameTown(last.placed, placed)) {
    // Only the steps: the routes and the drawing order are there for everyone who can be out.
    return { ...last, placed, coming, crowd: last.crowd.out === out ? last.crowd : { ...last.crowd, out, added: [] } };
  }
  const before = sameCity ? last.crowd.strolls : [];
  const fresh = sameCity ? newHomes({ city: [...last.placed] }, { city: [...placed] }).map(homeId) : [];
  const newest = sameCity && fresh.length === 0 ? last.newest : fresh;
  const walkers = walkersOf({ city: [...placed] }, newest, before.slice(0, WALKERS_MAX).map((s) => s.id));
  const stood = new Set(sameCity ? residentsOf({ city: [...last.placed] }).homes.map(homeId) : []);
  const strolls = strollsOf(walkers, before);
  const comers = walkers.filter((w) => fresh.includes(homeId(w.home))).length;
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
    crowd: {
      cityId,
      strolls,
      out,
      doors: waysIn({ city: [...placed] }),
      added: [...new Set(walkers.map((w) => homeId(w.home)))].filter((id) => !stood.has(id)),
      layerOf,
      layers,
    },
    counts: layerCounts([...routes, ...left], layerOf, layers),
    // Added up: hearts from the change before may still be rising.
    hearts: sameCity ? Math.min(WALKERS_MAX, last.hearts + comers) : 0,
    newest,
    standing: standingIn(placed, cityId, last && { cityId: last.crowd.cityId, coming: last.coming, standing: last.standing }),
    coming,
  };
}

/** The town as it is drawn. The same objects until something in it really changes: every refresh brings a new list. */
export function usePeopledTown(placed: readonly Placed[], cityId: string | null, out: number, coming: boolean): PeopledTown {
  const [town, setTown] = useState(() => peopled(placed, cityId, out, coming, null));
  if (town.placed === placed && town.crowd.cityId === cityId && town.crowd.out === out && town.coming === coming) return town;
  const now = peopled(placed, cityId, out, coming, town);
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
  /** Per layer, who is drawn where right now. The hearts come after the last layer. */
  stamps: SharedValue<Stamp[][]>;
  /** Beavers are about to move into these homes: they step out of the door when the town changes. */
  welcome: (homes: readonly string[]) => void;
  /** The town changed, or how many are out. Call it when its drawing changes. */
  enter: (crowd: TownCrowd) => void;
}

/** `shown`: false while the map can't show beavers (the top view). They stand still then, and while the map is covered. */
export function useWalkers(town: PeopledTown, shown: boolean): Walkers {
  const clock = useSharedValue(0);
  const waited = useSharedValue(0);
  const drawing = useSharedValue(0);
  const fade = useSharedValue(1);
  const movers = useSharedValue<Mover[]>([]);
  const welcomed = useSharedValue<readonly string[]>([]);
  const places = useSharedValue<Pick<TownCrowd, 'layerOf' | 'layers'>>({ layerOf: {}, layers: 0 });
  /** The city they walk in; undefined before the first one. */
  const city = useSharedValue<string | null | undefined>(undefined);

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
    (crowd: TownCrowd) =>
      scheduleOnUI(() => {
        'worklet';
        const fresh = city.value !== crowd.cityId;
        city.set(crowd.cityId);
        movers.set(moversAfter(movers.value, crowd, clock.value, fresh, welcomed.value, REDUCE_MOTION));
        // A town that was still on its way when they were announced doesn't have them yet.
        welcomed.set(fresh ? [] : welcomed.value.filter((home) => !crowd.strolls.some((s) => s.id.startsWith(`${home}:`))));
        places.set({ layerOf: crowd.layerOf, layers: crowd.layers });
        fade.set(0);
        fade.set(withTiming(1, { duration: FADE }));
      }),
    [movers, welcomed, places, city, fade, clock],
  );
  const welcome = useCallback(
    (homes: readonly string[]) => {
      // Nobody to see in the top view, and with reduced motion they are simply there.
      if (!shown || REDUCE_MOTION) return;
      scheduleOnUI(() => {
        'worklet';
        welcomed.set(homes);
      });
    },
    [welcomed, shown],
  );

  const stamps = useDerivedValue(() => {
    const list = stampsAt(movers.value, places.value.layerOf, places.value.layers, clock.value, fade.value, REDUCE_MOTION);
    list.push(heartsAt(movers.value, clock.value, fade.value));
    return list;
  });
  return { stamps, enter, welcome };
}

/**
 * Goes inside the `<Canvas>` and draws nothing: the beavers of a changed town come in just before
 * its drawing does. The canvas commits some frames after the screen, so an effect of the map itself
 * would send them through the old town.
 */
export function WalkersEnter({ crowd, enter }: { crowd: TownCrowd; enter: Walkers['enter'] }) {
  useInsertionEffect(() => enter(crowd), [crowd, enter]);
  return null;
}

/** The beavers between two groups of buildings, or the hearts above all of them: one draw call. */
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
    if (!stamp) return val.set(0, 0, 0, 0);
    const scale = STAMP_SCALE * (stamp.size ?? 1);
    val.set(scale, 0, stamp.x - FEET_X * scale, stamp.y - FEET_Y * scale);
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
