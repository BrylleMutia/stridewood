import { router } from 'expo-router';
import React, { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useSafeAreaFrame } from 'react-native-safe-area-context';

import { PackFan } from '../../components/onboarding/PackFan';
import { SetupScreen } from '../../components/onboarding/SetupScreen';
import { AnimatedCounter } from '../../components/ui/AnimatedCounter';
import { AppText } from '../../components/ui/AppText';
import { Feather } from '../../components/ui/icons';
import { Card, PillButton, formatNumber } from '../../components/ui/kit';
import { ProgressRing } from '../../components/ui/ProgressRing';
import { Tap } from '../../components/ui/Tap';
import { WoodIcon } from '../../components/ui/WoodIcon';
import { cheapestListing } from '../../data/sets';
import { goalEarnings, goalEarningsParts, goalEarningsText } from '../../state/gameLogic';
import { useGameStore } from '../../state/useGameStore';
import { colors } from '../../theme/tokens';

const PRESETS = [5000, 8000, 10000, 12000];
const STEP = 500;
// Same bounds the store and the server enforce.
const MIN = 1000;
const MAX = 30000;
const EARNINGS_LINE = 20;
const LOG_SIZE = 16;
const NBSP = '\u00A0';
/** Under this screen height the pack fan only fits if the art gives up some sky. */
const SHORT_SCREEN = 860;
const SHORT_ART_SHARE = 0.28;

/** Second useful action: pick a daily goal and see today's progress against it. */
export default function OnboardingGoal() {
  const { fontScale } = useWindowDimensions();
  const { height } = useSafeAreaFrame();
  const stepsToday = useGameStore((s) => s.stepsToday);
  const setGoal = useGameStore((s) => s.setGoal);
  const [goal, setLocal] = useState(() => useGameStore.getState().goal);

  // From the latest goal, not the one last drawn: a fast second tap would be lost.
  const step = (by: number) => setLocal((g) => Math.min(MAX, Math.max(MIN, g + by)));
  const toGo = Math.max(0, goal - stepsToday);
  const earnings = goalEarnings(goal);
  const line = goalEarningsParts(earnings);
  const listing = cheapestListing();

  return (
    <SetupScreen
      scene="goal"
      title="Set my daily goal"
      body="Pick a number of steps to aim for each day. You can change it anytime in Profile."
      testID="onboarding-goal"
      artShare={height < SHORT_SCREEN ? SHORT_ART_SHARE : undefined}
      footer={
        <PillButton
          label="Continue"
          testID="goal-continue"
          onPress={() => {
            setGoal(goal);
            router.push('/onboarding/reminders');
          }}
        />
      }
    >
      <Card className="p-5 flex-row items-center">
        <ProgressRing size={84} stroke={10} progress={stepsToday / goal}>
          <AppText weight="heavy" className="text-sm">
            {Math.min(999, Math.round((stepsToday / goal) * 100))}%
          </AppText>
        </ProgressRing>
        <View className="flex-1 ml-4">
          <View className="flex-row items-center justify-between">
            <Round icon="minus" onPress={() => step(-STEP)} testID="goal-minus" />
            <AnimatedCounter value={goal} size={28} testID="goal-value" />
            <Round icon="plus" onPress={() => step(STEP)} testID="goal-plus" />
          </View>
          <AppText tone="soft" className="text-xs text-center mt-1.5" testID="goal-to-go">
            {toGo > 0 ? `${formatNumber(toGo)} steps to go today` : 'Goal reached today!'}
          </AppText>
        </View>
      </Card>

      <View className="mt-4">{listing && <PackFan packs={earnings.packs} listing={listing} />}</View>

      {/* Room for two lines at any goal: a longer sentence must not push the presets away mid-tap. */}
      <View className="mt-1 justify-center" style={{ minHeight: 2 * EARNINGS_LINE * fontScale }}>
        <AppText
          accessible
          accessibilityLabel={goalEarningsText(earnings)}
          weight="semi"
          className="text-sm text-center"
          style={{ lineHeight: EARNINGS_LINE }}
          testID="goal-earnings"
        >
          {line.amount}
          {NBSP}
          <WoodIcon size={LOG_SIZE * fontScale} style={{ transform: [{ translateY: 3 * fontScale }] }} />
          {NBSP}
          {line.rest}
        </AppText>
      </View>

      <View className="flex-row justify-between mt-4" style={{ gap: 8 }}>
        {PRESETS.map((p) => {
          const on = p === goal;
          return (
            <Tap
              key={p}
              onPress={() => setLocal(p)}
              haptics="tick"
              style={{ flex: 1 }}
              testID={`goal-preset-${p}`}
              accessibilityLabel={`${formatNumber(p)} steps`}
              selected={on}
              className={`rounded-chip py-2.5 items-center ${on ? 'bg-primary' : 'bg-mint-soft'}`}
            >
              <AppText weight="strong" tone={on ? 'white' : 'primary'} className="text-sm">
                {p / 1000}k
              </AppText>
            </Tap>
          );
        })}
      </View>
    </SetupScreen>
  );
}

function Round({ icon, onPress, testID }: { icon: 'minus' | 'plus'; onPress: () => void; testID: string }) {
  return (
    <Tap
      onPress={onPress}
      haptics="tick"
      testID={testID}
      accessibilityLabel={icon === 'minus' ? 'Lower goal' : 'Raise goal'}
      className="w-9 h-9 rounded-full bg-mint-soft items-center justify-center"
    >
      <Feather name={icon} size={16} color={colors.primary.dark} />
    </Tap>
  );
}
