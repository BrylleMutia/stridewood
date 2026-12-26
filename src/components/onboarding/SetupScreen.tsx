import { router } from 'expo-router';
import React, { useRef } from 'react';
import { ScrollView, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';

import { scrollAboveKeyboard } from '../../logic/keyboardRoom';
import { REDUCE_MOTION } from '../../theme/motion';
import { AboveKeyboard } from '../ui/AboveKeyboard';
import { AppText } from '../ui/AppText';
import { IconButton } from '../ui/kit';
import { OnboardingArt, type OnboardingScene } from './OnboardingArt';

/** Share of the screen the illustration takes on the setup steps (smaller than the slides). */
const ART_SHARE = 0.36;
/** The back button: its size, and the room above and below it. */
const BACK_SIZE = 44;
const BACK_GAP = 8;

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

  // The keyboard takes half the page: then show the end of it, where the field is, not the art.
  // Android scrolls to a focused field by itself (only as far as the input reaches), but not to
  // the code screen's boxes: their input is hidden.
  const scroll = useRef<ScrollViewInstance>(null);
  const field = useRef<React.ComponentRef<typeof View>>(null);
  const page = useRef({ viewport: 0, content: 0, children: 0, keyboard: false, jump: false, moved: false, frame: 0 });

  /** Runs after every change of size, because they arrive in any order (#311). */
  const showField = () => {
    const p = page.current;
    cancelAnimationFrame(p.frame);
    // One frame later: Android runs a scroll before the new layout that is still waiting beside
    // it, and a jump then stops at the end of the old, taller page.
    p.frame = requestAnimationFrame(() => {
      if (!p.keyboard || p.moved || !p.viewport || !p.content || !p.children) return;
      let input = 0;
      if (field.current) {
        // Answers at once, and not at all when the focused input is on another screen.
        TextInput.State.currentlyFocusedInput()?.measureLayout(field.current, (_x, y, _w, h) => (input = y + h));
      }
      const clear = insets.top + BACK_GAP + BACK_SIZE + BACK_GAP;
      const y = scrollAboveKeyboard({ ...p, clear, input });
      scroll.current?.scrollTo({ y, animated: !REDUCE_MOTION && !p.jump });
      if (y > 0) p.jump = false;
    });
  };
  const measured = (size: 'viewport' | 'content' | 'children', height: number) => {
    page.current[size] = height;
    showField();
  };
  const onKeyboardChange = (open: boolean) => {
    const p = page.current;
    if (open === p.keyboard) return;
    p.keyboard = open;
    p.moved = false;
    // Already open when the page appears: it starts in place instead of scrolling there.
    p.jump = open && p.viewport === 0;
    showField();
  };

  return (
    <AboveKeyboard
      className="flex-1 bg-card"
      testID={testID}
      onKeyboardChange={onKeyboardChange}
    >
      <ScrollView
        ref={scroll}
        onLayout={(e) => measured('viewport', e.nativeEvent.layout.height)}
        onContentSizeChange={(_, h) => measured('content', h)}
        onScrollBeginDrag={() => {
          page.current.moved = true; // the player's own scrolling stays, until the keyboard closes or opens
        }}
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
          <View ref={field} className="mt-6" onLayout={(e) => measured('children', e.nativeEvent.layout.height)}>
            {children}
          </View>
        </View>
      </ScrollView>
      <View className="px-7 pt-3" style={{ paddingBottom: 20 }}>
        {footer}
      </View>
      <View className="absolute left-5" style={{ top: insets.top + BACK_GAP }}>
        <IconButton icon={backIcon} size={BACK_SIZE} onPress={onBack} accessibilityLabel={backIcon === 'x' ? 'Close' : 'Back'} testID="onboarding-back" />
      </View>
    </AboveKeyboard>
  );
}
