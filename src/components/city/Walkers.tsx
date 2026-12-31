import {
  Atlas,
  FilterMode,
  MipmapMode,
  Skia,
  type SkColor,
  type SkHostRect,
  type SkRSXform,
} from '@shopify/react-native-skia';
import { useIsFocused } from 'expo-router';
import React, { memo, useCallback, useEffect, useInsertionEffect, useState } from 'react';
import { AppState } from 'react-native';
import {
  makeMutable,
  useAnimatedReaction,
  useFrameCallback,
  useSharedValue,
  withTiming,
  type FrameInfo,
  type SharedValue,
} from 'react-native-reanimated';
import { runOnUISync, scheduleOnUI } from 'react-native-worklets';

import { homeId, newHomes, residentsOf, walkersOf, WALKERS_MAX, waysIn } from '../../logic/residents';
import { standingIn } from '../../logic/standing';
import {
  drawnAt,
  firstDrawn,
  layerCounts,
  moversAfter,
  sameTown,
  spotsOf,
  strollsOf,
  takenLots,
  type Crowd,
  type Layers,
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

/** The stamps of one layer, as Skia draws them. One without a beaver is see-through. */
export interface LayerStamps {
  transforms: SharedValue<SkRSXform[]>;
  sprites: SharedValue<SkHostRect[]>;
  tints: SharedValue<SkColor[]>;
}

function layerStamps(count: number): LayerStamps {
  const list = <T,>(make: () => T) => makeMutable(Array.from({ length: count }, make));
  return {
    transforms: list(() => Skia.RSXform(0, 0, 0, 0)),
    sprites: list(() => Skia.XYWHRect(0, 0, CELL_W, CELL_H)),
    tints: list(() => Skia.Color('transparent')),
  };
}

/** Puts what `drawnAt` gives into the layers. */
function fill(layers: readonly LayerStamps[], drawn: readonly Stamp[][]): void {
  'worklet';
  layers.forEach(({ transforms, sprites, tints }, layer) => {
    const stamps = drawn[layer] ?? [];
    transforms.modify((list) => {
      list.forEach((val, i) => {
        if (i >= stamps.length) return val.set(0, 0, 0, 0);
        const { x, y, size = 1 } = stamps[i];
        const scale = STAMP_SCALE * size;
        val.set(scale, 0, x - FEET_X * scale, y - FEET_Y * scale);
      });
      return list;
    });
    sprites.modify((list) => {
      list.forEach((val, i) => val.setXYWH((stamps[i]?.picture ?? 0) * CELL_W, 0, CELL_W, CELL_H));
      return list;
    });
    tints.modify((list) => {
      list.forEach((val, i) => {
        val[0] = val[1] = val[2] = 1;
        val[3] = stamps[i]?.opacity ?? 0;
      });
      return list;
    });
  });
}

/** What walks through a town, as the UI thread gets it. */
interface TownCrowd extends Crowd, Layers {
  cityId: string | null;
  /**
   * Per layer, and after the last one for the hearts. Every changed town has its own: until its
   * drawing is there, the old one still shows the old town's.
   */
  stamps: LayerStamps[];
}

/** A town with the beavers' places worked out. */
export interface PeopledTown extends TownObjects {
  placed: readonly Placed[];
  crowd: TownCrowd;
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
  // Added up: hearts from the change before may still be rising.
  const hearts = sameCity ? Math.min(WALKERS_MAX, last.hearts + comers) : 0;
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
      stamps: [...layerCounts([...routes, ...left], layerOf, layers), hearts].map(layerStamps),
    },
    hearts,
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
  /** Beavers are about to move into these homes: they step out of the door when the town changes. */
  welcome: (homes: readonly string[]) => void;
  /** The town changed, or how many are out. Call it when its drawing changes. */
  enter: (crowd: TownCrowd) => void;
}

/** `shown`: false while the map can't show beavers (the top view). They stand still then, and while the map is covered. */
export function useWalkers(town: PeopledTown, shown: boolean): Walkers {
  const clock = useSharedValue(0);
  const waited = useSharedValue(0);
  const frameTime = useSharedValue(0);
  const fade = useSharedValue(1);
  const movers = useSharedValue<Mover[]>([]);
  const welcomed = useSharedValue<readonly string[]>([]);
  const drawing = useSharedValue<Layers & Pick<TownCrowd, 'stamps'>>({ layerOf: {}, layers: 0, stamps: [] });
  /** The city they walk in; undefined before the first one. */
  const city = useSharedValue<string | null | undefined>(undefined);

  const tick = useCallback(
    ({ timeSincePreviousFrame }: FrameInfo) => {
      'worklet';
      // After a pause the first frame would count all of it.
      const dt = Math.min(timeSincePreviousFrame ?? 0, 100);
      // The frame after a move takes as long as drawing it did. On a slow phone or in a huge town they
      // move less often, so that at least half the time stays free: every other animation would stutter otherwise.
      if (waited.value === 0) frameTime.set(dt);
      const time = waited.value + dt;
      const due = time >= Math.max(REST, frameTime.value * 2 - 4);
      waited.set(due ? 0 : time);
      if (due) clock.set(clock.value + time / 1000);
    },
    [clock, waited, frameTime],
  );
  const frames = useFrameCallback(tick, false);
  const focused = useIsFocused();
  const appActive = useAppActive();
  const walking = shown && focused && appActive && !REDUCE_MOTION && town.crowd.strolls.length > 0;
  useEffect(() => {
    frames.setActive(walking);
  }, [frames, walking]);

  const enter = useCallback(
    (crowd: TownCrowd) => {
      // What is scheduled runs after Skia has taken over the drawing, so its stamps can't wait for that:
      // without them all beavers are gone for a moment.
      runOnUISync(() => {
        'worklet';
        const fresh = city.value !== crowd.cityId;
        fill(crowd.stamps, firstDrawn(movers.value, crowd, clock.value, fresh, welcomed.value, REDUCE_MOTION));
        // The old drawing waits for the new one, or everyone would take a step back in that.
        drawing.set({ layerOf: {}, layers: 0, stamps: [] });
      });
      scheduleOnUI(() => {
        'worklet';
        const fresh = city.value !== crowd.cityId;
        city.set(crowd.cityId);
        movers.set(moversAfter(movers.value, crowd, clock.value, fresh, welcomed.value, REDUCE_MOTION));
        // A town that was still on its way when they were announced doesn't have them yet.
        welcomed.set(fresh ? [] : welcomed.value.filter((home) => !crowd.strolls.some((s) => s.id.startsWith(`${home}:`))));
        drawing.set({ layerOf: crowd.layerOf, layers: crowd.layers, stamps: crowd.stamps });
        fade.set(0);
        fade.set(withTiming(1, { duration: FADE }));
      });
    },
    [movers, welcomed, drawing, city, fade, clock],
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

  useAnimatedReaction(
    () => drawnAt(movers.value, drawing.value, clock.value, fade.value, REDUCE_MOTION),
    (drawn) => fill(drawing.value.stamps, drawn),
  );
  return { enter, welcome };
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
export const WalkerLayer = memo(function WalkerLayer({ stamps }: { stamps: LayerStamps }) {
  return (
    <Atlas
      image={beaverSheet()}
      sprites={stamps.sprites}
      transforms={stamps.transforms}
      colors={stamps.tints}
      colorBlendMode="modulate"
      sampling={SAMPLING}
    />
  );
});
