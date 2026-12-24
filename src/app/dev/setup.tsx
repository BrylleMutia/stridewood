import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { AppText } from '../../components/ui/AppText';
import { PillButton } from '../../components/ui/kit';
import { Screen } from '../../components/ui/Screen';
import { parseRecipe, runSetup, type SetupStore } from '../../logic/testSetup';
import { useGameStore } from '../../state/useGameStore';

const store: SetupStore = {
  getState: useGameStore.getState,
  clearPack: () => useGameStore.setState({ pendingPack: null }),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

type Status = { state: 'working' | 'ready' | 'failed'; text: string };

/**
 * Gets an e2e test player ready from a recipe (`?recipe=fresh wood=1100`, see logic/testSetup.ts).
 * Dev builds only; `e2e/flows/shared/setup.yaml` opens it.
 */
export default function TestSetupScreen() {
  const { recipe = '' } = useLocalSearchParams<{ recipe?: string }>();
  const parsed = parseRecipe(recipe);
  const [result, setResult] = useState<Status>({ state: 'working', text: 'Starting' });
  const status: Status = parsed.ok ? result : { state: 'failed', text: parsed.error };

  // Fast Refresh runs effects again: without this a code change would buy the packs twice.
  const started = useRef<string | null>(null);

  useEffect(() => {
    const run = parseRecipe(recipe);
    if (!run.ok || started.current === recipe) return;
    started.current = recipe;
    void runSetup(run.recipe, store, (text) => setResult({ state: 'working', text })).then((error) =>
      setResult(error === null ? { state: 'ready', text: 'Ready' } : { state: 'failed', text: error }),
    );
  }, [recipe]);

  return (
    <Screen scroll={false}>
      <View className="flex-1 justify-center">
        <AppText weight="heavy" className="text-2xl text-center" accessibilityRole="header">
          Test setup
        </AppText>
        <AppText tone="soft" className="text-sm text-center mt-2">
          {recipe || 'No recipe'}
        </AppText>
        <AppText
          weight="semi"
          tone={status.state === 'failed' ? 'accent' : 'ink'}
          className="text-base text-center mt-6 mb-6"
          testID={`setup-${status.state}`}
        >
          {status.text}
        </AppText>
        {status.state !== 'working' && (
          <PillButton label="Go to Home" onPress={() => router.dismissTo('/')} testID="setup-done" />
        )}
      </View>
    </Screen>
  );
}
