import { Feather } from '@expo/vector-icons';
import type { ErrorBoundaryProps } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { BackHandler, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CONTACT_EMAIL } from '../../data/links';
import { colors } from '../../theme/tokens';
import { FeedbackForm } from '../feedback/FeedbackForm';
import { AppText } from './AppText';
import { PillButton, TextButton } from './kit';
import { PineScene } from './PineScene';

/** The forest, or just the icon if the forest is what breaks: an error here must not break the screen that reports errors. */
class SceneOrIcon extends React.Component<object, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  render() {
    const icon = <Feather name="alert-triangle" size={28} color={colors.accent.DEFAULT} />;
    if (!this.state.broken) return <PineScene height={196}>{icon}</PineScene>;
    return <View className="w-16 h-16 rounded-full bg-accent-soft items-center justify-center">{icon}</View>;
  }
}

/** The form can be what crashed, or break the same way: that must not take "Try again" away. */
class FormBoundary extends React.Component<React.PropsWithChildren<{ onBroken: () => void }>, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  componentDidCatch() {
    this.props.onBroken();
  }
  render() {
    return this.state.broken ? null : this.props.children;
  }
}

/**
 * Shown by the root layout's `ErrorBoundary` when a screen throws while
 * rendering, instead of the app closing. Progress is safe: the server holds
 * it, and the local cache is untouched. It renders outside the root layout,
 * so it brings its own gesture root (Tap needs one), and the feedback form
 * opens in place: there is no navigation to `/feedback`.
 */
export function CrashScreen({ error, retry }: ErrorBoundaryProps) {
  const [form, setForm] = useState<'closed' | 'open' | 'broken'>('closed');

  useEffect(() => {
    if (form !== 'open') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setForm('closed');
      return true;
    });
    return () => sub.remove();
  }, [form]);

  if (form === 'open') {
    return (
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.canvas }}>
        <FormBoundary onBroken={() => setForm('broken')}>
          <FeedbackForm crash={error} onClose={() => setForm('closed')} />
        </FormBoundary>
      </GestureHandlerRootView>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.canvas }}>
      <SafeAreaView style={{ flex: 1 }}>
        <View className="flex-1 px-6 items-center justify-center" testID="crash-screen">
          <SceneOrIcon />
          <AppText weight="heavy" className="text-xl mt-5 text-center">
            Something went wrong
          </AppText>
          <AppText tone="soft" className="text-sm mt-2 text-center">
            Your town and cards are safe. Try again, and if it keeps happening,{' '}
            {form === 'broken' ? `write to ${CONTACT_EMAIL}.` : 'tell us what you were doing.'}
          </AppText>
          {__DEV__ && (
            <AppText tone="soft" className="text-xs mt-4 text-center" numberOfLines={4}>
              {error.message}
            </AppText>
          )}
        </View>
        <View className="px-6 pb-4">
          <PillButton label="Try again" icon="refresh-cw" onPress={() => void retry()} testID="crash-retry" />
          {form === 'closed' && (
            <TextButton label="Tell us what happened" onPress={() => setForm('open')} testID="crash-feedback" />
          )}
        </View>
      </SafeAreaView>
    </GestureHandlerRootView>
  );
}
