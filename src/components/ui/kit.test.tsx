import { WoodPill } from './kit';

// They load Reanimated's native side, which Jest doesn't have. Only the props they're given matter here.
jest.mock('./AnimatedCounter', () => ({ AnimatedCounter: () => null }));
jest.mock('./Tap', () => ({ Tap: () => null }));
jest.mock('./WoodIcon', () => ({ WoodChip: () => null }));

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
