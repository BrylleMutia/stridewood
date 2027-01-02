import React, { act } from 'react';
import { View } from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';

import { dealDurationMs } from '../components/card/summaryDeal';
import { BAR_MS, CARD_MS } from '../logic/packProgress';
import { cozyDowntown } from '../data/sets/cozyDowntown';
import type { PackCard } from '../logic/openPack';
import { NO_PITY } from '../logic/pity';
import { packNews } from '../state/gameLogic';
import { PackSession } from './PackSession';

// The real scene and card stack, without what draws with Skia: what a screen reader finds while a
// pack is opened (#308; whether TalkBack reads it well is checked by ear), and when "Set complete!" plays (#403).

let mockTakeCards = () => {};
let mockTaps: (() => void)[] = [];
let mockReduceMotion = false;
let mockEnding: { end: () => void; ms: number; timer: ReturnType<typeof setTimeout> } | null = null;
/** Every vibration and sound asked for, in order. */
let mockPlayed: string[] = [];

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
}));
// Every animation is at its end at once; a shared value keeps its value between renders, like the real one.
jest.mock('react-native-reanimated', () => {
  const { useState } = jest.requireActual('react');
  const { Text, View } = jest.requireActual('react-native');
  const nothing = () => {};
  const toEnd = (value: unknown) => value;
  const run = (worklet: () => unknown) => worklet();
  const builder: object = new Proxy({}, { get: () => () => builder });
  const sharedValue = (value: unknown) => ({
    value,
    get() {
      return this.value;
    },
    set(next: unknown) {
      this.value = next;
    },
  });
  return {
    __esModule: true,
    default: { View, Text },
    Easing: { linear: nothing, sin: nothing, cubic: nothing, quad: nothing, in: nothing, out: nothing, inOut: nothing },
    Extrapolation: {},
    FadeIn: builder,
    FadeInDown: builder,
    ZoomIn: builder,
    LinearTransition: builder,
    Keyframe: class {
      duration = () => this;
      delay = () => this;
    },
    interpolate: () => 0,
    useAnimatedReaction: nothing,
    useAnimatedStyle: run,
    useDerivedValue: (worklet: () => unknown) => sharedValue(worklet()),
    useFrameCallback: nothing,
    useReducedMotion: () => mockReduceMotion,
    useSharedValue: (initial: unknown) => useState(() => sharedValue(initial))[0],
    // Only what an animation calls at its end comes later, on Jest's clock.
    withDelay: (ms: number, animation: unknown) => {
      if (mockEnding) {
        clearTimeout(mockEnding.timer);
        setTimeout(mockEnding.end, mockEnding.ms + ms);
      }
      mockEnding = null;
      return animation;
    },
    withRepeat: toEnd,
    withSequence: nothing,
    withSpring: toEnd,
    withTiming: (to: unknown, { duration }: { duration: number }, onEnd?: (finished: boolean) => void) => {
      const end = () => onEnd?.(true);
      mockEnding = onEnd ? { end, ms: duration, timer: setTimeout(end, duration) } : null;
      return to;
    },
  };
});
jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  usePanGesture: () => null,
  useCompetingGestures: () => null,
  useTapGesture: ({ onActivate }: { onActivate: () => void }) => {
    mockTaps.push(onActivate);
    return null;
  },
}));
jest.mock('../lib/haptics', () => ({
  haptic: new Proxy({}, { get: (_, name: string) => () => void mockPlayed.push(`haptic.${name}`) }),
}));
jest.mock('../lib/sound', () => ({
  sound: new Proxy({}, { get: (_, name: string) => () => void mockPlayed.push(`sound.${name}`) }),
}));
jest.mock('../components/pack/BoosterPack', () => ({
  BoosterPack: ({ onTakeCards }: { onTakeCards: () => void }) => {
    mockTakeCards = onTakeCards;
    return null;
  },
}));
// The card's own native texts stay: they are what was read out of a sealed pack.
jest.mock('@shopify/react-native-skia', () => {
  const none = () => null;
  return { Canvas: none, Circle: none, LinearGradient: none, RadialGradient: none, Rect: none, RoundedRect: none, vec: none };
});
jest.mock('../components/items/ItemArt', () => ({ ItemArt: () => null }));
jest.mock('../components/effects/StillCanvas', () => ({ StillCanvas: () => null }));
jest.mock('../components/effects/GlareOverlay', () => ({ GlareOverlay: () => null }));
jest.mock('../components/effects/Glitter', () => ({ Glitter: () => null }));
jest.mock('../components/effects/ChipBurst', () => ({ ChipBurst: () => null }));
jest.mock('../components/effects/RevealFx', () => ({ RevealBackdrop: () => null, RevealOverlay: () => null }));
jest.mock('../components/pity/PackPityMeter', () => ({ PackPityMeter: () => null }));
jest.mock('../components/ui/AnimatedCounter', () => ({ AnimatedCounter: () => null }));
jest.mock('../components/ui/GlowTag', () => ({ GlowTag: () => null }));
jest.mock('../components/ui/WoodIcon', () => ({ WoodChip: () => null, WoodIcon: () => null }));
jest.mock('../components/ui/kit', () => ({ PillButton: () => null }));

const ids = ['cobblestone-street', 'lamp-post', 'bakery', 'fountain-plaza', 'grand-theater'];
const cards: PackCard[] = ids.map((id, i) => {
  const item = cozyDowntown.items.find((x) => x.id === id)!;
  const foil = id === 'bakery';
  return { uid: `c${i}`, item, rarity: item.rarity, foil, foilWood: foil ? 20 : 0 };
});
const names = cards.map((c) => c.item.name);

/** Everything a screen reader can reach: labels and texts, without the hidden parts. */
function readable(node: TestInstance | string, platform: 'android' | 'ios'): string[] {
  if (typeof node === 'string') return [node];
  const { importantForAccessibility, accessibilityElementsHidden, accessibilityLabel } = node.props;
  if (platform === 'android' ? importantForAccessibility === 'no-hide-descendants' : accessibilityElementsHidden) return [];
  if (accessibilityLabel) return [accessibilityLabel];
  return node.children.flatMap((child) => readable(child, platform));
}
/** The cards named on the screen, in pack order. A card named twice is listed twice. */
const cardsRead = (platform: 'android' | 'ios') => {
  const texts = readable(root.container, platform);
  return names.flatMap((name) => texts.filter((text) => text.includes(name)).map(() => name));
};
const labelOf = (index: number) =>
  root.container.queryAll((node) => node.props.testID === `pack-card-${index}`)[0].props.accessibilityLabel;

/** Jest's own View never answers `measure`; a phone does at once. */
type Measured = (x: number, y: number, width: number, height: number) => void;
const mockView = View.prototype as unknown as { measure: (done: Measured) => void };

let root: Root;
beforeEach(async () => {
  jest.useFakeTimers();
  jest.spyOn(mockView, 'measure').mockImplementation((done) => done(0, 0, 400, 240));
  mockTaps = [];
  mockReduceMotion = false;
  root = createRoot();
  await act(async () =>
    root.render(<PackSession set={cozyDowntown} cards={cards} width={400} height={800} onDone={() => {}} />),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
});

const takeOut = () => act(async () => mockTakeCards());
/** Cards render back to front, so the top card's gesture comes last. */
const flick = (index: number) => act(async () => mockTaps[cards.length - 1 - index]());

describe.each(['android', 'ios'] as const)('a screen reader on %s', (platform) => {
  it('finds nothing about the cards of a sealed pack', () => {
    expect(cardsRead(platform)).toEqual([]);
    expect(readable(root.container, platform).join(' ')).not.toMatch(/common|rare|epic|legendary|foil/i);
  });

  it('finds each card once it is on top, once, and all of them in the summary', async () => {
    await takeOut();
    for (let i = 0; i < cards.length; i++) {
      expect(cardsRead(platform)).toEqual([names[i]]);
      expect(readable(root.container, platform)).toContain(`Card ${i + 1} of 5`);
      await flick(i);
    }
    expect(cardsRead(platform)).toEqual(names);
  });
});

it('reads what the card shows', async () => {
  await takeOut();
  expect(labelOf(0)).toBe('Cobblestone Street, common, 4 tiles. Every stone polished by a thousand strolls.');
  await flick(0);
  await flick(1);
  expect(labelOf(2)).toBe(`Bakery, uncommon, foil, plus 20 Wood. ${cards[2].item.flavor}`);
});

describe('a foil the player still missed', () => {
  const pity = { before: NO_PITY, after: NO_PITY, guaranteed: null };
  const tags = (id: RegExp) => root.container.queryAll((node) => id.test(node.props.testID ?? '')).map((n) => n.props.testID);
  const open = (before: Parameters<typeof packNews>[0]) =>
    act(async () => {
      mockTaps = [];
      const news = packNews(before, cards, cozyDowntown, pity, { wood: 20, reward: null });
      root.render(
        <PackSession key="news" set={cozyDowntown} cards={cards} news={news} width={400} height={800} onDone={() => {}} />,
      );
    });
  const flickAll = async () => {
    for (let i = 0; i < cards.length; i++) await flick(i);
  };

  it('is read out with the count only once its card is on top, and tagged in the summary', async () => {
    await open({ bakery: { count: 2, foil: 0 }, 'lamp-post': { count: 1, foil: 1 } });
    expect(readable(root.container, 'android').join(' ')).not.toMatch(/foil|of 13/i);
    await takeOut();
    await flick(0);
    expect(readable(root.container, 'android').join(' ')).not.toMatch(/foil|of 13/i);
    await flick(1);
    expect(labelOf(2)).toBe(`Bakery, uncommon, new foil, 2 of 13, plus 20 Wood. ${cards[2].item.flavor}`);
    expect(tags(/^new-foil-\d/)).toEqual([]);
    await flick(2);
    await flick(3);
    await flick(4);
    expect(tags(/^new-foil-\d/)).toEqual(['new-foil-2']);
    expect(readable(root.container, 'android').join(' ')).toContain('2 of 13 foils, 1 new, plus 20 Wood');
  });

  it('gets no tag when the player already had it', async () => {
    await open({ bakery: { count: 1, foil: 1 } });
    await takeOut();
    await flickAll();
    expect(labelOf(2)).toBe(`Bakery, uncommon, foil, plus 20 Wood. ${cards[2].item.flavor}`);
    expect(tags(/^new-foil/)).toEqual([]);
  });
});

describe('the summary’s progress cards', () => {
  const pity = { before: NO_PITY, after: NO_PITY, guaranteed: null };
  const byId = (id: string) => root.container.queryAll((node) => node.props.testID === id)[0];
  const textOf = (id: string) => byId(id) && readable(byId(id), 'android').join('');
  const open = async (before: Parameters<typeof packNews>[0], pack: PackCard[], wood: number) => {
    const news = packNews(before, pack, cozyDowntown, pity, { wood, reward: null });
    await act(async () => {
      mockTaps = [];
      root.render(
        <PackSession key="card" set={cozyDowntown} cards={pack} news={news} width={400} height={800} onDone={() => {}} />,
      );
    });
    await takeOut();
    for (let i = 0; i < pack.length; i++) await flick(i);
  };
  const plain = cards.map((c) => ({ ...c, foil: false, foilWood: 0 }));

  it('counts the new cards and shows the foil Wood', async () => {
    await open({ bakery: { count: 1, foil: 0 } }, cards, 20);
    expect(textOf('pack-collection-progress')).toBe('5 of 13 collected, 4 new');
    expect(textOf('pack-new-count')).toBe('+4');
    expect(textOf('pack-foil-bonus')).toBe('+20');
    // The header has the set's name.
    expect(readable(root.container, 'android')).not.toContain(cozyDowntown.name);
  });

  it('has no foil card for a pack without foils, and no count when nothing was new', async () => {
    const all = Object.fromEntries(ids.map((id) => [id, { count: 1, foil: 0 }]));
    await open(all, plain, 0);
    expect(textOf('pack-collection-progress')).toBe('5 of 13 collected');
    expect(byId('pack-new-count')).toBeUndefined();
    expect(byId('pack-foil-progress')).toBeUndefined();
  });
});

it('never re-renders the cards for it', async () => {
  await takeOut();
  for (let i = 0; i < cards.length; i++) await flick(i);
  expect(mockTaps).toHaveLength(cards.length);
});

describe('"Set complete!"', () => {
  const pity = { before: NO_PITY, after: NO_PITY, guaranteed: null };
  const news = packNews({}, cards, { items: cards.map((c) => c.item) }, pity, { wood: 20, reward: null });
  const CELEBRATION = ['haptic.pattern', 'sound.celebrate'];

  /** A pack that finishes its set. Another `key` is another pack, as "Open another" gives it. */
  const show = (key: string) =>
    act(async () =>
      root.render(
        <PackSession key={key} set={cozyDowntown} cards={cards} news={news} width={400} height={800} onDone={() => {}} />,
      ),
    );
  const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
  const flickAll = async () => {
    mockTaps = [];
    await show('first');
    await takeOut();
    for (let i = 0; i < cards.length; i++) await flick(i);
    mockPlayed = [];
  };

  it.each([
    ['full motion', false, 380 + dealDurationMs(cards.length), CARD_MS + BAR_MS],
    ['reduced motion', true, 380, 0],
  ])('plays once when the collection bar is full, with %s', async (_, reduceMotion, dealt, bar) => {
    mockReduceMotion = reduceMotion;
    await flickAll();
    await wait(dealt - 1);
    expect(mockPlayed).toEqual([]);
    await wait(1);
    expect(mockPlayed).toEqual([]);
    await wait(Math.max(0, bar - 1));
    expect(mockPlayed).toEqual(bar ? [] : CELEBRATION);
    await wait(bar ? 1 : 0);
    expect(mockPlayed).toEqual(CELEBRATION);
    await wait(10_000);
    expect(mockPlayed).toEqual(CELEBRATION);
  });

  it('plays nothing once the pack is closed', async () => {
    await flickAll();
    await wait(380 + dealDurationMs(cards.length));
    await wait(100);
    await act(async () => root.render(<></>));
    await wait(10_000);
    expect(mockPlayed).toEqual([]);
  });

  it('doesn’t play over the next pack', async () => {
    await flickAll();
    await wait(380 + dealDurationMs(cards.length));
    await wait(100);
    await show('second');
    await wait(10_000);
    expect(mockPlayed).toEqual([]);
  });
});
