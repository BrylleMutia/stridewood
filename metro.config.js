const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');
const { worktreesPattern } = require('./scripts/metro/worktrees');

const config = getDefaultConfig(__dirname);

config.resolver.blockList = [config.resolver.blockList ?? [], worktreesPattern(__dirname)].flat();

module.exports = withNativeWind(config, { input: './global.css' });
