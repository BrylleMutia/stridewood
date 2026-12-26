const { CodeGenerator, withMainActivity } = require('expo/config-plugins');

/** Below Android 10, React Native draws its own dark bar behind the white buttons, so they're fine there. */
const DARK_BUTTONS = `    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
      androidx.core.view.WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightNavigationBars = true
    }`;

/**
 * Keeps the phone's back, home and recent buttons dark on our light screens (#313).
 * React Native makes them white when the phone is in dark mode, in `super.onCreate`, so
 * this comes right after it. Don't switch the app to a light theme instead: Android's
 * "Expanded" dark theme recolours every app that has one (AGENTS.md §5).
 */
module.exports = function withDarkNavigationButtons(config) {
  return withMainActivity(config, (c) => {
    if (c.modResults.language !== 'kt') throw new Error('withDarkNavigationButtons needs a Kotlin MainActivity.');
    c.modResults.contents = CodeGenerator.mergeContents({
      src: c.modResults.contents,
      tag: 'dark-navigation-buttons',
      comment: '    //',
      // Stops the build when the line isn't there.
      anchor: /super\.onCreate\(/,
      offset: 1,
      newSrc: DARK_BUTTONS,
    }).contents;
    return c;
  });
};
