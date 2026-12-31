import React, { act, useLayoutEffect } from 'react';
import type { SharedValue } from 'react-native-reanimated';
import { createRoot, type Root } from 'test-renderer';

import { cityView, openingCamera, placement, WHOLE_LAWN, type Camera, type Placement } from '../../logic/cityGeometry';
import { START_BOUNDS, type Bounds, type Placed } from '../../state/gameLogic';
import { PlacementEnter, usePlacement } from './usePlacement';

// Which values a drawing is recorded with, and that the drawing before it doesn't move (#422).
// Here the UI thread only runs in `uiThread()`, so everything scheduled comes after the recording.

let mockScheduled: (() => void)[] = [];
const mockMappers = new Map<number, () => void>();

jest.mock('react-native-worklets', () => ({
  runOnUISync: (fn: () => unknown) => fn(),
  scheduleOnUI: (fn: () => void) => mockScheduled.push(fn),
}));
jest.mock('react-native-reanimated', () => {
  const { useState } = jest.requireActual('react');
  const makeMutable = (initial: unknown) => ({
    value: initial,
    set(next: unknown) {
      this.value = next;
    },
  });
  let ids = 0;
  return {
    makeMutable,
    useSharedValue: (initial: unknown) => useState(() => makeMutable(initial))[0],
    startMapper: (fn: () => void) => {
      const id = ++ids;
      mockScheduled.push(() => mockMappers.set(id, fn));
      return id;
    },
    stopMapper: (id: number) => mockScheduled.push(() => mockMappers.delete(id)),
  };
});

/** Everything scheduled, then what follows the shared values. */
function uiThread() {
  for (const run of mockScheduled.splice(0)) run();
  mockMappers.forEach((run) => run());
}

const SIZE = { w: 387, h: 560 };
const small = cityView(START_BOUNDS);
const big = cityView({ x: 0, y: 0, w: 21, h: 16 } satisfies Bounds);
const north: Placed[] = [{ itemId: 'bakery', x: 1, y: 1 }];
const south: Placed[] = [{ itemId: 'bakery', x: 18, y: 13 }];
const NORTH = { cityId: 'north', geo: small, placed: north };
const SOUTH = { cityId: 'south', geo: big, placed: south };

type City = Parameters<typeof usePlacement>[0];
type Drawing = ReturnType<typeof usePlacement>['placing'];

let root: Root;
let map: ReturnType<typeof usePlacement>;
let top: SharedValue<number>;
/** What each drawing was recorded with, and the drawing itself. */
let recorded: { at: Placement; drawing: Drawing }[];

const now = ({ camera, fitTop, ground }: Drawing): Placement => ({ camera: camera.value, fitTop: fitTop.value, ground: ground.value });

function TestMap(city: City) {
  const placed = usePlacement(city, top);
  useLayoutEffect(() => {
    map = placed;
  });
  return (
    <>
      <PlacementEnter placing={placed.placing} enter={placed.enter} />
      <Recording of={placed.placing} />
    </>
  );
}
/** Skia records after the insertion effects, still in the same commit. */
function Recording({ of }: { of: Drawing }) {
  useLayoutEffect(() => {
    recorded.push({ at: now(of), drawing: of });
  }, [of]);
  return null;
}

const show = (city: Pick<City, 'cityId' | 'geo' | 'placed'> & Partial<City>) =>
  act(async () => root.render(<TestMap size={SIZE} townComing={false} view="iso" expanding={false} {...city} />));
const camera = (): Camera => ({ tx: map.tx.value, ty: map.ty.value, zoom: map.zoom.value });
const drag = (to: Camera) => {
  map.tx.set(to.tx);
  map.ty.set(to.ty);
  map.zoom.set(to.zoom);
  uiThread();
};
const last = () => recorded[recorded.length - 1];

beforeEach(() => {
  mockScheduled = [];
  mockMappers.clear();
  recorded = [];
  top = { value: 0 } as SharedValue<number>;
  root = createRoot();
});
afterEach(() => act(async () => root.unmount()));

it('opens on what is built', async () => {
  await show(NORTH);
  expect(last().at).toEqual(placement(small, openingCamera(small, north, SIZE), SIZE, 0));
});

describe.each([
  ['3D', 'iso', 0],
  ['top', 'top', 1],
] as const)('switching city in the %s view', (_, view, turned) => {
  const opening = view === 'iso' ? openingCamera(big, south, SIZE) : WHOLE_LAWN;

  beforeEach(async () => {
    top.value = turned;
    await show({ ...NORTH, view });
    uiThread();
    drag({ tx: 40, ty: -25, zoom: 1.4 });
    await show({ ...SOUTH, view });
  });

  it('records the new city with its own camera and lawn', () => {
    expect(recorded).toHaveLength(2);
    expect(last().at).toEqual(placement(big, opening, SIZE, turned));
  });

  it('never moves the old city', () => {
    const before = placement(small, { tx: 40, ty: -25, zoom: 1.4 }, SIZE, turned);
    expect(now(recorded[0].drawing)).toEqual(before);
    uiThread();
    expect(now(recorded[0].drawing)).toEqual(before);
  });

  it('follows the finger from there', () => {
    uiThread();
    expect(camera()).toEqual(opening);
    expect(map.geoSV.value).toBe(big);
    drag({ tx: 7, ty: 8, zoom: 2 });
    expect(now(last().drawing)).toEqual(placement(big, { tx: 7, ty: 8, zoom: 2 }, SIZE, turned));
  });
});

it('opens a new city also when the map changes size before it is drawn', async () => {
  await show(NORTH);
  uiThread();
  const size = { w: 387, h: 500 };
  await act(async () => {
    root.render(<TestMap {...SOUTH} size={SIZE} townComing={false} view="iso" expanding={false} />);
    root.render(<TestMap {...SOUTH} size={size} townComing={false} view="iso" expanding={false} />);
  });
  expect(last().at).toEqual(placement(big, openingCamera(big, south, size), size, 0));
});

describe('a town that comes in after its lawn', () => {
  const opening = openingCamera(big, south, SIZE);
  beforeEach(async () => {
    await show({ ...SOUTH, placed: [], townComing: true });
    uiThread();
    expect(camera()).toEqual(WHOLE_LAWN);
  });

  it('gets the camera with its first drawing', async () => {
    await show(SOUTH);
    expect(last().at).toEqual(placement(big, opening, SIZE, 0));
    uiThread();
    expect(camera()).toEqual(opening);
  });

  it('leaves a camera the player has moved', async () => {
    const moved = { tx: 30, ty: 0, zoom: 1 };
    drag(moved);
    await show(SOUTH);
    expect(last().at).toEqual(placement(big, moved, SIZE, 0));
    uiThread();
    expect(camera()).toEqual(moved);
  });

  it('leaves the camera alone in expand mode', async () => {
    await show({ ...SOUTH, expanding: true });
    uiThread();
    expect(camera()).toEqual(WHOLE_LAWN);
  });
});

it.each([
  ['a building', { ...NORTH, placed: [...north, ...south] }, 1],
  ['bought land', { ...NORTH, geo: big }, 2],
])('keeps the camera when %s comes to the same city', async (_, city, drawings) => {
  await show(NORTH);
  uiThread();
  const moved = { tx: 12, ty: 34, zoom: 1.7 };
  drag(moved);
  await show(city);
  expect(recorded).toHaveLength(drawings);
  uiThread();
  expect(camera()).toEqual(moved);
  expect(now(last().drawing)).toEqual(placement(city.geo, moved, SIZE, 0));
});
