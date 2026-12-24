/* global __dirname */
const fs = require('fs');
const path = require('path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const ACTIVITY = 'HealthPrivacyActivity';
/** Android 13 and older: an intent filter, which the library puts on the main activity. */
const RATIONALE_ACTION = 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE';
/** Android 14 and newer: an activity alias, which the library points at the main activity. */
const USAGE_ALIAS = 'ViewPermissionUsageActivity';

const nameOf = (element) => element.$['android:name'];
const hasAction = (filter, action) => (filter.action ?? []).some((a) => nameOf(a) === action);

function moveLinkToActivity(manifest) {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  const main = AndroidConfig.Manifest.getMainActivityOrThrow(manifest);

  const alias = (app['activity-alias'] ?? []).find((a) => nameOf(a) === USAGE_ALIAS);
  if (!alias) {
    throw new Error(
      `withHealthPrivacyLink found no ${USAGE_ALIAS} to redirect. List it before "react-native-health-connect" in app.json: the plugin listed last runs first.`,
    );
  }
  alias.$['android:targetActivity'] = `.${ACTIVITY}`;

  main['intent-filter'] = (main['intent-filter'] ?? []).filter((f) => !hasAction(f, RATIONALE_ACTION));
  app.activity = app.activity.filter((a) => nameOf(a) !== `.${ACTIVITY}`);
  app.activity.push({
    $: {
      'android:name': `.${ACTIVITY}`,
      'android:exported': 'true',
      'android:theme': '@android:style/Theme.NoDisplay',
      // Its own task: with the app's default one, Android could bring the game to the front with it.
      'android:taskAffinity': '',
      'android:excludeFromRecents': 'true',
    },
    'intent-filter': [{ action: [{ $: { 'android:name': RATIONALE_ACTION } }] }],
  });
  return manifest;
}

/**
 * Health Connect's "privacy policy" link opens the policy at `url` instead of the game (#265).
 * The library's own plugin sends both of Android's intents to the main activity; this moves
 * them to a small activity that opens the browser. JavaScript can't do it: the intents carry
 * no URL, so React Native never passes them on.
 */
module.exports = function withHealthPrivacyLink(config, { url } = {}) {
  // The address is pasted into Kotlin code, so only plain characters get through.
  if (!/^https:\/\/[\w./-]+$/.test(url ?? '')) {
    throw new Error(`withHealthPrivacyLink needs the policy's https address as "url" in app.json, got: ${url}`);
  }

  config = withAndroidManifest(config, (c) => {
    c.modResults = moveLinkToActivity(c.modResults);
    return c;
  });

  return withDangerousMod(config, [
    'android',
    (c) => {
      const pkg = AndroidConfig.Package.getPackage(c);
      if (!pkg) throw new Error('withHealthPrivacyLink needs "android.package" in app.json.');
      const source = fs
        .readFileSync(path.join(__dirname, `${ACTIVITY}.kt`), 'utf8')
        .replace('__PACKAGE__', pkg)
        .replace('__PRIVACY_URL__', url);
      const dir = path.join(c.modRequest.platformProjectRoot, 'app/src/main/java', ...pkg.split('.'));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${ACTIVITY}.kt`), source);
      return c;
    },
  ]);
};
