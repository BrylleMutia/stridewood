import { useCallback, useInsertionEffect, useRef, useState } from 'react';
import { makeMutable, startMapper, stopMapper, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { runOnUISync, scheduleOnUI } from 'react-native-worklets';

import { openingCamera, placement, WHOLE_LAWN, type CityView, type Placement, type Size } from '../../logic/cityGeometry';
import type { Placed } from '../../state/gameLogic';

interface City {
  cityId: string | null;
  geo: CityView;
  /** The map view. */
  size: Size;
  placed: readonly Placed[];
  /** Nothing is `placed` yet, but it's on its way. */
  townComing: boolean;
  view: 'iso' | 'top';
  /** Expand mode frames the lawn itself, so a town that comes in then doesn't move the camera. */
  expanding: boolean;
}

type Transforms = { [K in keyof Placement]: SharedValue<Placement[K]> };

/**
 * What one drawing is placed with. Every opened city, lawn and map size has its own: until its
 * drawing is there, the old one is still on screen and must not move.
 */
interface Placing extends Transforms, Pick<City, 'cityId' | 'geo' | 'size' | 'townComing'> {
  /** The camera a city opens with here, used when `openings` went up. */
  open: ReturnType<typeof openingCamera>;
  openings: number;
}

function newPlacing({ cityId, geo, size, placed, townComing, view }: City, openings: number): Placing {
  // The top view is for editing the whole town, so a city shown there opens with all of its lawn.
  const open = view === 'iso' ? openingCamera(geo, placed, size) : WHOLE_LAWN;
  const { camera, fitTop, ground } = placement(geo, open, size, view === 'top' ? 1 : 0);
  return {
    cityId,
    geo,
    size,
    townComing,
    open,
    openings,
    camera: makeMutable(camera),
    fitTop: makeMutable(fitTop),
    ground: makeMutable(ground),
  };
}

/**
 * The map's camera, and the transforms that place its drawing. `top` is how far the view has
 * turned (0 = 3D, 1 = top view). Give `placing` and `enter` to a `PlacementEnter` in the canvas.
 */
export function usePlacement(city: City, top: SharedValue<number>) {
  const { cityId, geo, size, placed, townComing, expanding } = city;
  const [placing, setPlacing] = useState(() => newPlacing(city, 0));
  const otherCity = placing.cityId !== cityId;
  const townCame = !otherCity && placing.townComing && placed.length > 0;
  if (otherCity || townCame || placing.geo !== geo || placing.size !== size) {
    const opens = otherCity || (townCame && !expanding);
    const coming = otherCity || townCame ? townComing : placing.townComing;
    setPlacing(newPlacing({ ...city, townComing: coming }, placing.openings + (opens ? 1 : 0)));
  }

  const tx = useSharedValue(placing.open.tx);
  const ty = useSharedValue(placing.open.ty);
  const zoom = useSharedValue(placing.open.zoom);
  /** The lawn, for worklets: a bigger one doesn't create any gesture again. */
  const geoSV = useSharedValue(geo);
  const entered = useRef(placing);

  const enter = useCallback(
    (now: Placing) => {
      const last = entered.current;
      entered.current = now;
      const { geo, size, open, camera, fitTop, ground } = now;
      const wantsToOpen = now.openings !== last.openings;
      const sameCity = now.cityId === last.cityId;
      // Skia reads these for the new drawing before anything scheduled runs, so they can't wait for that.
      const opens = runOnUISync(() => {
        'worklet';
        const here = { tx: tx.value, ty: ty.value, zoom: zoom.value };
        // The town came in after its lawn: only if the player hasn't moved the camera meanwhile.
        const moved = here.tx !== 0 || here.ty !== 0 || here.zoom !== 1;
        const goes = wantsToOpen && !(sameCity && moved);
        const at = placement(geo, goes ? open : here, size, top.value);
        camera.set(at.camera);
        fitTop.set(at.fitTop);
        ground.set(at.ground);
        return goes;
      });
      // By then the old drawing is gone, and its transforms don't follow any more.
      scheduleOnUI(() => {
        'worklet';
        geoSV.set(geo);
        if (!opens) return;
        tx.set(open.tx);
        ty.set(open.ty);
        zoom.set(open.zoom);
      });
      const follow = startMapper(
        () => {
          'worklet';
          const at = placement(geo, { tx: tx.value, ty: ty.value, zoom: zoom.value }, size, top.value);
          camera.set(at.camera);
          fitTop.set(at.fitTop);
          ground.set(at.ground);
        },
        [tx, ty, zoom, top],
        [camera, fitTop, ground] as SharedValue<unknown>[],
      );
      return () => stopMapper(follow);
    },
    [tx, ty, zoom, top, geoSV],
  );
  return { tx, ty, zoom, geoSV, placing, enter };
}

/**
 * Goes inside the `<Canvas>` and draws nothing: places the new drawing just before Skia gets it.
 * The canvas commits some frames after the screen, so an effect of the map itself would move the
 * old city.
 */
export function PlacementEnter({ placing, enter }: Pick<ReturnType<typeof usePlacement>, 'placing' | 'enter'>) {
  useInsertionEffect(() => enter(placing), [placing, enter]);
  return null;
}
