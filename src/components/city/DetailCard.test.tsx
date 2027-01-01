import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';

import { getItem } from '../../data/items';
import { DetailCard } from './DetailCard';

// They load Skia's and Reanimated's native side, which Jest doesn't have. Only the props they're given matter here.
jest.mock('../items/ItemPicture', () => ({ ItemPicture: () => null }));
jest.mock('../ui/Tap', () => ({ Tap: () => null }));
jest.mock('../ui/kit', () => ({ Card: () => null }));

type Props = {
  children?: ReactNode;
  testID?: string;
  accessibilityLabel?: string;
  pointerEvents?: string;
  collapsable?: boolean;
  style?: { marginTop?: number; marginLeft?: number; margin?: number; borderWidth?: number; borderColor?: string };
  surfaceStyle?: unknown;
  hitSlop?: unknown;
};
type El = ReactElement<Props>;

const childrenOf = (el: El) => Children.toArray(el.props.children).filter((c): c is El => isValidElement(c));
const all = (el: El): El[] => [el, ...childrenOf(el).flatMap(all)];

const card = (id: Parameters<typeof getItem>[0], left?: number) =>
  DetailCard({
    item: getItem(id)!,
    left,
    onPutDown: () => {},
    actions: [[{ icon: 'refresh-cw', label: 'Recycle', onPress: () => {}, testID: 'city-recycle' }]],
  }) as El;
const labels = (el: El) => all(el).map((e) => e.props.accessibilityLabel).filter(Boolean);
const count = (el: El) => all(el).find((e) => e.props.testID === 'city-left')?.props.accessibilityLabel;

it('says the rarity, which only the colour shows', () => {
  expect(labels(card('ferris-wheel', 1))).toContainEqual(expect.stringMatching(/^Ferris Wheel, legendary\. /));
});

it('says that a building is a foil reward, which has a colour of its own', () => {
  expect(labels(card('golden-carousel', 1))).toContainEqual(expect.stringMatching(/^Golden Carousel, foil set reward\. /));
});

it('says what the number counts', () => {
  expect(count(card('bakery', 2))).toBe('2 left to place');
  expect(count(card('cobblestone-street', 20))).toBe('20 tiles left to place');
  expect(count(card('cobblestone-street', 1))).toBe('1 tile left to place');
});

it('has no count for an item that stands on the map', () => {
  expect(count(card('bakery'))).toBeUndefined();
});

it('leaves the map beside the count and the actions touchable', () => {
  const root = card('bakery', 2);
  expect([root, ...childrenOf(root)].map((e) => e.props.pointerEvents)).toEqual(['box-none', 'box-none', 'box-none']);
});

it.each(['city-left', 'city-recycle'])('gives %s at least 44 dp of touch height that the map cannot take', (testID) => {
  const { style, surfaceStyle, hitSlop } = all(card('bakery', 2)).find((e) => e.props.testID === testID)!.props;
  // The map's gestures ignore `hitSlop`, and see through a view that has no border or background.
  expect(hitSlop).toBeUndefined();
  expect(style).toMatchObject({ borderColor: 'transparent', borderWidth: expect.any(Number) });
  const { minHeight } = StyleSheet.flatten(surfaceStyle as ViewStyle) as { minHeight: number };
  expect(minHeight + 2 * style!.borderWidth!).toBeGreaterThanOrEqual(44);
  // The room it takes is given back, so the card looks the same.
  expect(style!.margin).toBe(-style!.borderWidth!);
});

it('has the name read before the count and the actions above it', () => {
  const [row, frame] = childrenOf(card('bakery', 2));
  // React Native drops views that only do layout, and Android sorts the ones that are left.
  expect([row.props.collapsable, frame.props.collapsable]).toEqual([false, false]);
  expect(frame.props.style?.marginTop).toBeLessThan(0);
  expect(frame.props.style?.marginLeft).toBeLessThan(0);
});
