const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

const { addMetaDataItemToMainApplication, getMainApplicationOrThrow } = AndroidConfig.Manifest;

/** Google asks for both, although this app has no Analytics: https://firebase.google.com/docs/cloud-messaging/android/get-started#prevent-auto-init */
const OFF = ['firebase_messaging_auto_init_enabled', 'firebase_analytics_collection_enabled'];

/**
 * Stops Firebase from registering the app with Google by itself at first launch (#276).
 * It starts before any JavaScript runs, so only the manifest is early enough. Asking for
 * the push token still registers, and the app does that only once notifications are allowed.
 */
module.exports = function withoutFirebaseAutoInit(config) {
  return withAndroidManifest(config, (c) => {
    const app = getMainApplicationOrThrow(c.modResults);
    for (const name of OFF) addMetaDataItemToMainApplication(app, name, 'false');
    return c;
  });
};
