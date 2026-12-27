/** @jest-environment node */
/* global __dirname, describe, expect, it, jest */
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');
const { worktreesPattern } = require('./worktrees');

// NativeWind starts Tailwind when it wraps the config; only the list matters here.
jest.mock('nativewind/metro', () => ({ withNativeWind: (config) => config }));

const windows = 'C:\\Dev (new)\\stridewood';
const slashed = 'C:/Dev (new)/stridewood';

describe('worktreesPattern', () => {
  const pattern = worktreesPattern(windows);

  it.each([
    ['the folder, as the scanner sees it', `${windows}\\.claude\\worktrees`],
    ['the folder, as the watcher sees it', `${slashed}/.claude/worktrees`],
    ['a file in a worktree (\\)', `${windows}\\.claude\\worktrees\\a\\node_modules\\expo\\index.js`],
    ['a file in a worktree (/)', `${slashed}/.claude/worktrees/a/node_modules/expo/index.js`],
  ])('skips %s', (_, file) => {
    expect(pattern.test(file)).toBe(true);
  });

  it.each([
    ['the app', `${windows}\\src\\app\\_layout.tsx`],
    ['packages', `${slashed}/node_modules/expo/index.js`],
    ['other .claude folders', `${windows}\\.claude\\skills\\a.js`],
    ['a folder whose name only starts the same', `${slashed}/.claude/worktrees-old/a.js`],
  ])('keeps %s', (_, file) => {
    expect(pattern.test(file)).toBe(false);
  });

  it('works for a root with / separators', () => {
    expect(worktreesPattern('/home/me/stridewood').test('/home/me/stridewood/.claude/worktrees/a')).toBe(true);
  });

  it('keeps the own files of a Metro started inside a worktree', () => {
    const inside = `${windows}\\.claude\\worktrees\\a`;
    const own = worktreesPattern(inside);
    expect(own.test(`${inside}\\src\\app\\_layout.tsx`)).toBe(false);
    expect(own.test(`${inside}\\src\\app\\_layout.tsx`.replaceAll('\\', '/'))).toBe(false);
  });
});

describe('metro.config.js', () => {
  const root = path.resolve(__dirname, '../..');
  const list = require('../../metro.config').resolver.blockList;

  it("adds the pattern and keeps Expo's own", () => {
    const defaults = [getDefaultConfig(root).resolver.blockList ?? []].flat();
    expect(defaults.length).toBeGreaterThan(0);
    expect(list.map(String)).toEqual([...defaults, worktreesPattern(root)].map(String));
  });

  // Metro joins the list into one pattern and throws when the flags differ.
  it('has the same flags on every pattern', () => {
    expect(new Set(list.map((pattern) => pattern.flags)).size).toBe(1);
  });
});
