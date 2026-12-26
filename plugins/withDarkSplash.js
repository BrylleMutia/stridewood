const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

/** Android scales it for other screens: "night" counts before density when it picks a picture. */
const TARGET = 'app/src/main/res/drawable-night-xxxhdpi/splashscreen_logo.png';

/**
 * Gives the launch splash its own picture in dark mode (#313), copied as it is.
 * expo-splash-screen has an option for this, but its image step darkens soft edges, which
 * draws a grey line around the name on mint. List this above it in app.json: the plugin
 * listed last runs first, and expo-splash-screen clears the folder.
 */
module.exports = function withDarkSplash(config, { image }) {
  return withDangerousMod(config, [
    'android',
    (c) => {
      const target = path.join(c.modRequest.platformProjectRoot, TARGET);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.resolve(c.modRequest.projectRoot, image), target);
      return c;
    },
  ]);
};
