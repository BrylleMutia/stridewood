const tokens = require('./src/theme/tokens.json');

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: tokens.colors,
      borderRadius: {
        card: `${tokens.radius.card}px`,
        tile: `${tokens.radius.tile}px`,
        chip: `${tokens.radius.chip}px`,
      },
      // Text is in px: NativeWind counts 1 rem as 14 px, so Tailwind's own rem sizes
      // draw 12.5% smaller than DESIGN.md §3 says (#262). Spacing stays in rem.
      fontSize: {
        xs: ['12px', '16px'],
        sm: ['14px', '20px'],
        base: ['16px', '24px'],
        lg: ['18px', '28px'],
        xl: ['20px', '28px'],
        '2xl': ['24px', '32px'],
      },
      lineHeight: { 4: '16px', 5: '20px', 6: '24px', 7: '28px' },
      // Custom fonts on React Native need one family per weight, so weights
      // are picked with these instead of `font-bold` etc.
      fontFamily: {
        body: [tokens.fonts.body],
        semi: [tokens.fonts.semi],
        strong: [tokens.fonts.strong],
        heavy: [tokens.fonts.heavy],
      },
    },
  },
  plugins: [],
};
