/* global describe, expect, it */
import { withPlugins } from 'expo/config-plugins';

import app from '../app.json';

const OURS = './plugins/withoutFirebaseAutoInit';
/** As app.json lists it, so removing it there fails these tests. */
const listed = app.expo.plugins.filter((p) => p === OURS);

const icon = { $: { 'android:name': 'com.google.firebase.messaging.default_notification_icon', 'android:resource': '@drawable/notification_icon' } };
const off = (name) => ({ $: { 'android:name': name, 'android:value': 'false' } });
const manifestWith = (metaData) => ({
  manifest: {
    $: {},
    application: [
      {
        $: { 'android:name': '.MainApplication' },
        activity: [{ $: { 'android:name': '.MainActivity' } }],
        ...(metaData && { 'meta-data': metaData }),
      },
    ],
  },
});

/** Runs the plugin the way `expo prebuild` does. */
async function prebuild(manifest) {
  const { mods, ...config } = withPlugins({ name: 'test', slug: 'test', _internal: { projectRoot: '.' } }, listed);
  const done = await mods.android.manifest({ ...config, modRequest: {}, modResults: structuredClone(manifest) });
  return done.modResults;
}

const expected = [off('firebase_messaging_auto_init_enabled'), off('firebase_analytics_collection_enabled')];

describe('Firebase auto-init', () => {
  it('is off in a manifest without settings', async () => {
    expect(await prebuild(manifestWith())).toEqual(manifestWith(expected));
  });

  it('leaves the other settings alone', async () => {
    expect(await prebuild(manifestWith([icon]))).toEqual(manifestWith([icon, ...expected]));
  });

  it('is off even when something else turned it on', async () => {
    const on = { $: { 'android:name': 'firebase_messaging_auto_init_enabled', 'android:value': 'true' } };
    expect(await prebuild(manifestWith([on]))).toEqual(manifestWith(expected));
  });

  it('changes nothing the second time', async () => {
    const once = await prebuild(manifestWith([icon]));
    expect(await prebuild(once)).toEqual(once);
  });
});
