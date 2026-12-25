import { Feather, MaterialCommunityIcons } from './icons';

// What TalkBack says can only be checked by ear (e2e/README.md); these are the props that decide it (#290).

it.each([
  ['Feather', Feather({ name: 'mail' })],
  ['MaterialCommunityIcons', MaterialCommunityIcons({ name: 'shoe-print' })],
])('%s is silent for TalkBack and VoiceOver', (_, icon) => {
  expect(icon.props).toMatchObject({ importantForAccessibility: 'no', accessibilityElementsHidden: true });
});

it('an icon can still be made to speak', () => {
  expect(Feather({ name: 'mail', importantForAccessibility: 'yes' }).props.importantForAccessibility).toBe('yes');
});
