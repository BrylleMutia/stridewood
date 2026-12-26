import type { ReactElement, ReactNode } from 'react';

import { PillButton, WoodPill } from './kit';

// They load Reanimated's native side, which Jest doesn't have. Only the props they're given matter here.
jest.mock('./AnimatedCounter', () => ({ AnimatedCounter: () => null }));
jest.mock('./Tap', () => ({ Tap: () => null }));
jest.mock('./WoodIcon', () => ({ WoodChip: () => null }));

// Jest can't lay out text: whether a word fits is in logic/expandCard.test.ts, and seen on a phone.
describe('PillButton with a price', () => {
  type El = ReactElement<{ children?: ReactNode; className?: string }>;
  /** Every text in the button, in order. */
  const texts = (node: ReactNode): string[] => {
    if (Array.isArray(node)) return node.flatMap(texts);
    if (typeof node === 'string') return [node];
    return node && typeof node === 'object' ? texts((node as El).props.children) : [];
  };
  const classes = (button: El) => button.props.className?.split(' ');

  it('shows it after the label, on one line', () => {
    const button = PillButton({ label: 'Buy pack', price: 1000 });
    expect(texts(button)).toEqual(['Buy pack', '·', '1,000']);
    expect(classes(button)).toContain('flex-row');
  });

  it('shows it under the label, without the dot, when asked (#309)', () => {
    const button = PillButton({ label: 'Expand', price: 1000, priceBelow: true });
    expect(texts(button)).toEqual(['Expand', '1,000']);
    expect(classes(button)).not.toContain('flex-row');
    expect(button.props.accessibilityLabel).toBe('Expand, 1,000 Wood');
  });
});

// What TalkBack says can only be checked by ear (e2e/README.md); these are the props that decide it (#290).
describe('WoodPill is one stop that says what the number is', () => {
  /** The balance's own element, which must not be a second stop. */
  const counter = (pill: ReturnType<typeof WoodPill>) =>
    pill.props.children.props.children.find((c: { props?: { testID?: string } }) => c?.props?.testID === 'wood-balance');

  it('as a plain balance (Shop, City)', () => {
    const pill = WoodPill({ balance: 1300 });
    expect(pill.props).toMatchObject({ accessible: true, accessibilityLabel: '1,300 Wood' });
    expect(counter(pill).props.accessible).toBe(false);
  });

  it('as Wood just won', () => {
    expect(WoodPill({ balance: 1000, prefix: '+' }).props.accessibilityLabel).toBe('+1,000 Wood');
  });

  it('as a button, with its own label when it has one (Home)', () => {
    const onPress = () => {};
    expect(WoodPill({ balance: 300, onPress }).props.accessibilityLabel).toBe('300 Wood');
    const home = WoodPill({ balance: 300, onPress, accessibilityLabel: '300 Wood. Open the shop' });
    expect(home.props.accessibilityLabel).toBe('300 Wood. Open the shop');
    expect(counter(home).props.accessible).toBe(false);
  });
});
