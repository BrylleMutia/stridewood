/* global __dirname, describe, expect, it */
import fs from 'fs';
import os from 'os';
import path from 'path';

import { withPlugins } from 'expo/config-plugins';

import app from '../app.json';
import { LINKS } from '../src/data/links';

const OURS = './plugins/withHealthPrivacyLink';
const LIBRARY = 'react-native-health-connect';
const RATIONALE = 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE';

const nameOf = (plugin) => (Array.isArray(plugin) ? plugin[0] : plugin);
/** The two Health Connect plugins as app.json lists them: same order, same options. */
const listed = app.expo.plugins.filter((p) => [OURS, LIBRARY].includes(nameOf(p)));

const launcher = {
  action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
  category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
};
const deepLink = {
  action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
  data: [{ $: { 'android:scheme': 'stridewood' } }],
};
const freshManifest = () => ({
  manifest: {
    $: {},
    application: [
      {
        $: { 'android:name': '.MainApplication' },
        activity: [{ $: { 'android:name': '.MainActivity' }, 'intent-filter': [launcher, deepLink] }],
      },
    ],
  },
});

/** Runs the plugins the way `expo prebuild` does, on one manifest or folder. */
function configure(plugins) {
  return withPlugins(
    { name: 'test', slug: 'test', android: { package: 'com.stridewood.app' }, _internal: { projectRoot: path.resolve(__dirname, '..') } },
    plugins,
  );
}
async function prebuild(manifest, plugins = listed) {
  const { mods, ...config } = configure(plugins);
  const done = await mods.android.manifest({ ...config, modRequest: {}, modResults: structuredClone(manifest) });
  return done.modResults;
}

const actionsOf = (element) => element['intent-filter'].flatMap((f) => f.action.map((a) => a.$['android:name']));

describe('Health Connect privacy link', () => {
  it('opens the address the app itself links to', () => {
    const [, options] = listed.find((p) => nameOf(p) === OURS);
    expect(options.url).toBe(LINKS.privacy);
  });

  it('sends the link of every Android version to the policy, not the game', async () => {
    const [application] = (await prebuild(freshManifest())).manifest.application;
    const handlers = application.activity.filter((a) => actionsOf(a).includes(RATIONALE));
    expect(handlers.map((a) => a.$['android:name'])).toEqual(['.HealthPrivacyActivity']);

    expect(application['activity-alias']).toHaveLength(1);
    const [alias] = application['activity-alias'];
    expect(alias.$).toMatchObject({
      'android:targetActivity': '.HealthPrivacyActivity',
      'android:permission': 'android.permission.START_VIEW_PERMISSION_USAGE',
    });
    expect(actionsOf(alias)).toEqual(['android.intent.action.VIEW_PERMISSION_USAGE']);
    expect(alias['intent-filter'][0].category[0].$['android:name']).toBe('android.intent.category.HEALTH_PERMISSIONS');
  });

  it('leaves the main activity as it was, icon and links included', async () => {
    const [application] = (await prebuild(freshManifest())).manifest.application;
    expect(application.activity[0]).toEqual(freshManifest().manifest.application[0].activity[0]);
  });

  it('changes nothing the second time', async () => {
    const once = await prebuild(freshManifest());
    expect(await prebuild(once)).toEqual(once);
  });

  it('stops the build when app.json lists the plugins in the wrong order', async () => {
    await expect(prebuild(freshManifest(), [...listed].reverse())).rejects.toThrow('List it before');
  });

  it('refuses a missing or odd address', () => {
    expect(() => configure([OURS])).toThrow('https address');
    expect(() => configure([[OURS, { url: 'https://example.com/"+x' }]])).toThrow('https address');
  });

  it('writes the activity with the package and address filled in', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stridewood-'));
    try {
      const { mods, ...config } = configure(listed);
      await mods.android.dangerous({ ...config, modRequest: { platformProjectRoot: root } });
      const source = fs.readFileSync(path.join(root, 'app/src/main/java/com/stridewood/app/HealthPrivacyActivity.kt'), 'utf8');
      expect(source).toMatch(/^package com\.stridewood\.app$/m);
      expect(source).toContain(`const val PRIVACY_URL = "${LINKS.privacy}"`);
      expect(source).not.toMatch(/__[A-Z_]+__/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
