import {
  Feather as FeatherGlyph,
  MaterialCommunityIcons as MaterialCommunityGlyph,
} from '@expo/vector-icons';
import React from 'react';

/**
 * The app's icons, silent for screen readers. A glyph is a `Text`, so TalkBack reads it as
 * "▯": inside every button without its own label, and as a stop of its own beside a text
 * field (#290). The words next to an icon say what it means; an icon-only button needs an
 * `accessibilityLabel`.
 *
 * Both props are needed: Android reads `importantForAccessibility`, iOS `accessibilityElementsHidden`.
 */
const SILENT = { importantForAccessibility: 'no', accessibilityElementsHidden: true } as const;

export function Feather(props: React.ComponentProps<typeof FeatherGlyph>) {
  return <FeatherGlyph {...SILENT} {...props} />;
}

export function MaterialCommunityIcons(props: React.ComponentProps<typeof MaterialCommunityGlyph>) {
  return <MaterialCommunityGlyph {...SILENT} {...props} />;
}
