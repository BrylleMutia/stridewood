/* global afterEach, beforeEach, describe, expect, it */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { withPlugins } from 'expo/config-plugins';

import app from '../app.json';

const OURS = './plugins/withDarkSplash';
const names = app.expo.plugins.map((p) => (Array.isArray(p) ? p[0] : p));
const optionsOf = (name) => app.expo.plugins[names.indexOf(name)][1];

const LIGHT = 'app/src/main/res/drawable-xxxhdpi/splashscreen_logo.png';
const DARK = 'app/src/main/res/drawable-night-xxxhdpi/splashscreen_logo.png';

/** Android can turn the mint dark green in dark mode, where only an outlined name is readable (#313). */
describe('launch splash in dark mode', () => {
  let root;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'splash-'));
  });
  afterEach(() => fs.rmSync(root, { recursive: true }));

  it('uses the finished picture, and light mode keeps its own', async () => {
    const light = path.join(root, LIGHT);
    fs.mkdirSync(path.dirname(light), { recursive: true });
    fs.writeFileSync(light, 'light');

    const listed = app.expo.plugins.filter((_, i) => names[i] === OURS);
    const { mods, ...config } = withPlugins({ name: 'test', slug: 'test', _internal: { projectRoot: '.' } }, listed);
    await mods.android.dangerous({ ...config, modRequest: { projectRoot: '.', platformProjectRoot: root }, modResults: {} });

    expect(fs.readFileSync(path.join(root, DARK)).equals(fs.readFileSync(optionsOf(OURS).image))).toBe(true);
    expect(fs.readFileSync(light, 'utf8')).toBe('light');
  });

  it('is copied after expo-splash-screen has cleared the folder', () => {
    expect(names.indexOf(OURS)).toBeGreaterThanOrEqual(0);
    expect(names.indexOf(OURS)).toBeLessThan(names.indexOf('expo-splash-screen'));
  });

  it('is the size Android expects: 288 dp at 4 px per dp', () => {
    const png = fs.readFileSync(optionsOf(OURS).image);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1152, 1152]);
  });
});
