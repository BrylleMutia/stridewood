/* global describe, expect, it */
import { withPlugins } from 'expo/config-plugins';

import app from '../app.json';

const OURS = './plugins/withDarkNavigationButtons';
/** As app.json lists it, so removing it there fails these tests. */
const listed = app.expo.plugins.filter((p) => p === OURS);

const ACTIVITY = `package com.stridewood.app

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    SplashScreenManager.registerOnActivity(this)
    super.onCreate(null)
  }

  override fun getMainComponentName(): String = "main"
}
`;
const LINE = 'isAppearanceLightNavigationBars = true';

/** Runs the plugin the way `expo prebuild` does. */
async function prebuild(contents, language = 'kt') {
  const { mods, ...config } = withPlugins({ name: 'test', slug: 'test', _internal: { projectRoot: '.' } }, listed);
  const done = await mods.android.mainActivity({ ...config, modRequest: {}, modResults: { contents, language } });
  return done.modResults.contents;
}

describe('dark navigation buttons', () => {
  it('are set right after React Native has picked its own colour', async () => {
    const lines = (await prebuild(ACTIVITY)).split('\n').map((l) => l.trim());
    const after = lines.slice(lines.indexOf('super.onCreate(null)') + 1);
    expect(after[0]).toMatch(/@generated begin dark-navigation-buttons/);
    expect(after[1]).toContain('VERSION_CODES.Q');
    expect(after[2]).toContain(LINE);
    expect(after.slice(3, 6)).toEqual(['}', expect.stringMatching(/@generated end dark-navigation-buttons/), '}']);
  });

  it('leave the rest of the file alone', async () => {
    const ours = /^ *\/\/ @generated begin dark-navigation-buttons[^]*@generated end dark-navigation-buttons\n/m;
    expect((await prebuild(ACTIVITY)).replace(ours, '')).toBe(ACTIVITY);
  });

  it('change nothing the second time', async () => {
    const once = await prebuild(ACTIVITY);
    expect(await prebuild(once)).toBe(once);
  });

  it('stop the build when the line has no place to go', async () => {
    await expect(prebuild(ACTIVITY.replace('super.onCreate(null)', ''))).rejects.toThrow('super');
    await expect(prebuild(ACTIVITY, 'java')).rejects.toThrow('Kotlin');
  });
});
