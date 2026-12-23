import { Stack } from 'expo-router';
import React from 'react';

import { colors } from '../../theme/tokens';

/** First-run flow: opening scene → intro slides → name → steps → goal → reminders (then /save-progress). */
export default function OnboardingLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
        contentStyle: { backgroundColor: colors.card },
      }}
    >
      {/* The opening scene, on the launch splash's sky. */}
      <Stack.Screen name="index" options={{ contentStyle: { backgroundColor: colors.mint.DEFAULT } }} />
      {/* Replaces the scene, so there is nothing to go back to from the first slide. */}
      <Stack.Screen name="intro" options={{ animation: 'fade', gestureEnabled: false }} />
      <Stack.Screen name="name" />
      <Stack.Screen name="steps" />
      <Stack.Screen name="goal" />
      <Stack.Screen name="reminders" />
    </Stack>
  );
}
