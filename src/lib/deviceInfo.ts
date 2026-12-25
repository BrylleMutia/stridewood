import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { phoneName } from '../logic/feedback';

/** Null when the build has no expo-application (the dev APK until its next rebuild): it throws on import there. */
function installedApp(): { version: string | null; build: string | null } | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy on purpose (see above)
    const app = require('expo-application') as typeof import('expo-application');
    return { version: app.nativeApplicationVersion, build: app.nativeBuildVersion };
  } catch {
    return null;
  }
}

/** The app and phone, for feedback. Null = unknown. Nothing here identifies the player. */
export function deviceInfo(): { app_version: string | null; app_build: string | null; os: string; phone: string } {
  const configVersion = Constants.expoConfig?.version ?? null;
  // In Expo Go, expo-application would answer with Expo Go's own version and build.
  const expoGo = isRunningInExpoGo();
  const app = expoGo ? null : installedApp();
  return {
    app_version: expoGo ? `${configVersion ?? ''} (Expo Go)` : (app?.version ?? configVersion),
    app_build: app?.build ?? null,
    ...system(),
  };
}

function system(): { os: string; phone: string } {
  if (Platform.OS === 'android') {
    const { Release, Manufacturer, Model } = Platform.constants;
    return { os: `Android ${Release} (API ${Platform.Version})`, phone: phoneName(Manufacturer, Model) };
  }
  // iOS doesn't tell the model without another native package.
  if (Platform.OS === 'ios') return { os: `iOS ${Platform.Version}`, phone: Platform.isPad ? 'iPad' : 'iPhone' };
  return { os: Platform.OS, phone: '' };
}
