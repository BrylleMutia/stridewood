import { router } from 'expo-router';
import React from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '../components/ui/AppText';
import { Feather } from '../components/ui/icons';
import { PillButton } from '../components/ui/kit';
import { PineScene } from '../components/ui/PineScene';
import { colors } from '../theme/tokens';

/**
 * Back to where the player was. Only a link that opened the app has nothing to go back to: there
 * "/" is Home, or the onboarding before it's done. Always replacing would stack a second Home.
 */
const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

/**
 * Any link to a page that doesn't exist (#305). It replaces the router's own "Unmatched Route" page,
 * which links to the page list that `app.json` turns off. Open before onboarding too, on purpose.
 */
export default function NotFoundScreen() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }}>
      <View className="flex-1 px-6 items-center justify-center" testID="not-found">
        <PineScene height={196}>
          <Feather name="map" size={28} color={colors.accent.dark} />
        </PineScene>
        <AppText weight="heavy" className="text-xl mt-5 text-center" accessibilityRole="header">
          This page isn’t here
        </AppText>
        <AppText tone="soft" className="text-sm mt-2 text-center">
          The link may be old or have a typo.
        </AppText>
      </View>
      <View className="px-6 pb-4">
        <PillButton label="Back to Stridewood" onPress={leave} testID="not-found-back" />
      </View>
    </SafeAreaView>
  );
}
