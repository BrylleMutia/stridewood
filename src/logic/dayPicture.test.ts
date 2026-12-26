import { SAMPLE_DAYS } from '../components/share/sampleDays';
import { cellsOf, sizeOf } from '../data/items';
import { getItemArt } from '../components/items/itemShapes';
import { inBounds, initialData, START_BOUNDS } from '../state/gameLogic';
import { COS30, TILE } from './cityGeometry';
import { dayOf, dayTexts, fitSize, frameTown, TOWN_AREA, type Day } from './dayPicture';

const DAYS = Object.entries(SAMPLE_DAYS);

/** Where a rectangle of lots lands in the picture, with `height` above the ground. */
function placeIn(day: Pick<Day, 'placed' | 'bounds'>, x: number, y: number, w: number, d: number, height = 0) {
  const f = frameTown(day);
  return {
    left: f.x + f.scale * (x - y - d) * TILE * COS30,
    right: f.x + f.scale * (x + w - y) * TILE * COS30,
    top: f.y + f.scale * (((x + y) * TILE) / 2 - height),
    bottom: f.y + (f.scale * (x + w + y + d) * TILE) / 2,
  };
}

function expectInside(box: ReturnType<typeof placeIn>) {
  expect(box.left).toBeGreaterThanOrEqual(TOWN_AREA.left - 0.01);
  expect(box.right).toBeLessThanOrEqual(TOWN_AREA.right + 0.01);
  expect(box.top).toBeGreaterThanOrEqual(TOWN_AREA.top - 0.01);
  expect(box.bottom).toBeLessThanOrEqual(TOWN_AREA.bottom + 0.01);
}

describe('frameTown', () => {
  it.each(DAYS)('keeps every building between the chips and the footer: %s', (_, day) => {
    for (const p of day.placed) expectInside(placeIn(day, p.x, p.y, ...sizeOf(p.itemId), getItemArt(p.itemId).height));
  });

  it.each(['full', 'empty', 'wide'] as const)('shows the whole lawn: %s', (key) => {
    const day = SAMPLE_DAYS[key];
    expectInside(placeIn(day, day.bounds.x, day.bounds.y, day.bounds.w, day.bounds.h));
  });

  it('zooms in on a few buildings, also when more land was bought', () => {
    const whole = frameTown(SAMPLE_DAYS.empty).scale;
    const first = frameTown(SAMPLE_DAYS.first).scale;
    expect(first).toBeGreaterThan(whole * 1.5);
    expect(frameTown({ ...SAMPLE_DAYS.first, bounds: SAMPLE_DAYS.wide.bounds }).scale).toBeCloseTo(first);
  });

  it('keeps a lone building in the lawn’s far corner in view', () => {
    for (const [x, y] of [[-5, -5], [20, -5], [-5, 20], [20, 20]]) {
      const day = { placed: [{ itemId: 'harbor-lighthouse' as const, x, y }], bounds: SAMPLE_DAYS.wide.bounds };
      expectInside(placeIn(day, x, y, 1, 1, getItemArt('harbor-lighthouse').height));
    }
  });
});

it('fits a text into its room, down to the smallest size', () => {
  expect(fitSize(50, 400, 900)).toBe(50);
  expect(fitSize(50, 1000, 900)).toBe(45);
  expect(fitSize(50, 9000, 900, 39)).toBe(39);
});

it('has no streak chip on day 1', () => {
  expect(dayTexts({ steps: 6018, streak: 1 })).toEqual({ steps: '6,018', streak: null });
  expect(dayTexts({ steps: 100_000, streak: 1234 })).toEqual({ steps: '100,000', streak: '1,234-day streak' });
});

it('reads the open city and the streak from the store', () => {
  const s = {
    ...initialData(),
    dateKey: '2026-12-26',
    stepsToday: 7000,
    goal: 6000,
    history: { '2026-12-25': 6500, '2026-12-24': 100 },
    displayName: 'Maya',
  };
  expect(dayOf(s)).toEqual({ town: 'Maya’s Town', steps: 7000, streak: 2, placed: [], bounds: START_BOUNDS });
});

it.each(DAYS)('uses a town that could exist: %s', (_, day) => {
  const lots = day.placed.flatMap((p) => cellsOf(p.itemId).map(([dx, dy]) => [p.x + dx, p.y + dy]));
  expect(lots.filter(([x, y]) => !inBounds(day.bounds, x, y))).toEqual([]);
  expect(new Set(lots.map(String)).size).toBe(lots.length);
});
