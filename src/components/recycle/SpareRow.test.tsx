import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';

import { getItem } from '../../data/items';
import { STEP_SLOP, StepButton } from '../ui/StepButton';
import { SpareRow } from './SpareRow';

// They load Skia's and Reanimated's native side, which Jest doesn't have. Only the props they're given matter here.
jest.mock('@shopify/react-native-skia', () => ({ Canvas: () => null }));
jest.mock('../items/ItemArt', () => ({ ItemArt: () => null }));
jest.mock('../ui/Tap', () => ({ Tap: () => null }));

type Props = { children?: ReactNode; testID?: string; hitSlop?: number; style?: Record<string, number> };
type El = ReactElement<Props>;

const childrenOf = (el: El) => Children.toArray(el.props.children).filter((c): c is El => isValidElement(c));

/** The element whose own children include the one with this testID. */
function parentOf(el: El, testID: string): El | undefined {
  const kids = childrenOf(el);
  if (kids.some((c) => c.props.testID === testID)) return el;
  return kids.map((c) => parentOf(c, testID)).find(Boolean);
}

const item = getItem('bakery')!;
const row = SpareRow.type({
  row: { item, spare: 5 },
  picked: 2,
  highlighted: false,
  onStep: () => {},
  onAll: () => {},
}) as El;

// A touch goes to whatever is drawn last there, so nothing may sit inside a button's touch area.
// Where a tap really lands can only be checked on a phone.
describe('nothing takes the taps meant for − and +', () => {
  it('keeps the count between them out of their touch areas (#307)', () => {
    const [minus, count, plus] = childrenOf(parentOf(row, `recycle-count-${item.id}`)!);
    expect([minus.type, plus.type]).toEqual([StepButton, StepButton]);
    expect(count.props.style?.marginHorizontal).toBeGreaterThanOrEqual(STEP_SLOP);
  });

  it('keeps "All" as far away as both touch areas reach, beside or under them (#298)', () => {
    const controls = parentOf(row, `recycle-all-${item.id}`)!;
    const all = childrenOf(controls).find((c) => c.props.testID === `recycle-all-${item.id}`)!;
    expect(all.props.hitSlop).toBeGreaterThan(0);
    expect(controls.props.style?.gap).toBeGreaterThanOrEqual(STEP_SLOP + all.props.hitSlop!);
  });
});
