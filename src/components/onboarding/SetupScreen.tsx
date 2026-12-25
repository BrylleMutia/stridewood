import { router } from 'expo-router';
import React, { useRef } from 'react';
import { ScrollView, View, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';

import { REDUCE_MOTION } from '../../theme/motion';
import { AboveKeyboard } from '../ui/AboveKeyboard';
import { AppText } from '../ui/AppText';
import { IconButton } from '../ui/kit';
import { OnboardingArt, type OnboardingScene } from './OnboardingArt';

/** Share of the screen the illustration takes on the setup steps (smaller than the slides). */
const ART_SHARE = 0.36;

/**
 * Shared layout for the onboarding setup steps: curved art panel with a back
 * button, title and body, the step's own content, and a footer pinned to the
 * bottom (the primary action).
 */
export function SetupScreen({
  scene,
  eyebrow,
  title,
  body,
  children,
  footer,
  onBack = () => router.back(),
  backIcon = 'arrow-left',
  artShare = ART_SHARE,
  testID,
}: {
  scene: OnboardingScene;
  /** Small line above the title (e.g. a step indicator). */
  eyebrow?: React.ReactNode;
  title: string;
  body: string;
  children?: React.ReactNode;
  footer: React.ReactNode;
  onBack?: () => void;
  backIcon?: 'arrow-left' | 'x';
  /** For a step that needs the room: a shorter panel crops the art's sky first. */
  artShare?: number;
  testID?: string;
}) {
  // The root frame, not useWindowDimensions: on Android that leaves out the
  // status and navigation bars, but the app draws edge-to-edge (see the intro).
  const { width, height } = useSafeAreaFrame();
  const insets = useSafeAreaInsets();

  // The keyboard takes half the page: then show the end of it, where the field is, not the art,
  // but never scroll past the top of `children`. Android scrolls to a focused field by itself
  // (only as far as the input reaches), but not to the code screen's boxes: their input is hidden.
  const scroll = useRef<ScrollViewInstance>(null);
  const sizes = useRef({ viewport: 0, content: 0, children: 0 });
  const onViewport = (e: LayoutChangeEvent) => {
    const { height: viewport } = e.nativeEvent.layout;
    const shrunk = viewport < sizes.current.viewport;
    sizes.current.viewport = viewport;
    const { content, children: field } = sizes.current;
    if (shrunk) scroll.current?.scrollTo({ y: Math.max(0, content - Math.max(field, viewport)), animated: !REDUCE_MOTION });
  };

  return (
    <AboveKeyboard
      className="flex-1 bg-card"
      testID={testID}
    >
      <ScrollView
        ref={scroll}
        onLayout={onViewport}
        onContentSizeChange={(_, h) => (sizes.current.content = h)}
        contentContainerStyle={{ flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
        bounces={false}
        keyboardShouldPersistTaps="handled"
      >
        <OnboardingArt scene={scene} width={width} height={Math.round(height * artShare)} />
        <View className="px-7 mt-5">
          {eyebrow ? <View className="items-center mb-2">{eyebrow}</View> : null}
          <AppText weight="heavy" className="text-center" accessibilityRole="header" style={{ fontSize: 28, lineHeight: 36 }}>
            {title}
          </AppText>
          <AppText tone="soft" className="text-base text-center mt-2" style={{ lineHeight: 23 }}>
            {body}
          </AppText>
          <View className="mt-6" onLayout={(e) => (sizes.current.children = e.nativeEvent.layout.height)}>
            {children}
          </View>
        </View>
      </ScrollView>
      <View className="px-7 pt-3" style={{ paddingBottom: 20 }}>
        {footer}
      </View>
      <View className="absolute left-5" style={{ top: insets.top + 8 }}>
        <IconButton icon={backIcon} onPress={onBack} accessibilityLabel={backIcon === 'x' ? 'Close' : 'Back'} testID="onboarding-back" />
      </View>
    </AboveKeyboard>
  );
}
