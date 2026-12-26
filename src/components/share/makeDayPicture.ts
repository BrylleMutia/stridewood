import {
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from '@expo-google-fonts/plus-jakarta-sans';
import {
  drawAsImageFromPicture,
  loadData,
  Skia,
  type SkImage,
  type SkTypefaceFontProvider,
} from '@shopify/react-native-skia';

import { PICTURE, type Day } from '../../logic/dayPicture';
import { fonts } from '../../theme/tokens';
import { drawDay } from './drawDay';

const FACES = [
  [fonts.semi, PlusJakartaSans_600SemiBold],
  [fonts.strong, PlusJakartaSans_700Bold],
  [fonts.heavy, PlusJakartaSans_800ExtraBold],
] as const;

let provider: Promise<SkTypefaceFontProvider> | null = null;

/** Skia can't use the fonts React Native has loaded, so it reads the same files itself, once. */
function loadFonts(): Promise<SkTypefaceFontProvider> {
  provider ??= (async () => {
    const made = Skia.TypefaceFontProvider.Make();
    for (const [name, file] of FACES) {
      const face = await loadData(file, (data) => Skia.Typeface.MakeFreeTypeFaceFromData(data));
      if (!face) throw new Error(`Could not read the font ${name}`);
      made.registerFont(face, name);
    }
    return made;
  })();
  // The next try reads them again.
  provider.catch(() => (provider = null));
  return provider;
}

/** Draws a day into an image. Holds the JS thread while it draws. Throws when it can't. */
export async function makeDayPicture(day: Day): Promise<SkImage> {
  const image = drawAsImageFromPicture(drawDay(day, await loadFonts()), PICTURE);
  if (!image) throw new Error('Could not draw the picture');
  return image;
}
