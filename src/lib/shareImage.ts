type ExpoSharing = typeof import('expo-sharing');
type ExpoFileSystem = typeof import('expo-file-system');
let modules: { sharing: ExpoSharing; files: ExpoFileSystem } | null | undefined;

/**
 * Loaded on first use, not at import: expo-sharing calls `requireNativeModule` as soon as
 * it's imported, and that throws in an app build made before the module was added (the
 * Android dev APK until its next rebuild). There it's null and callers hide the feature,
 * like `clipboard.ts`.
 */
function load() {
  if (modules === undefined) {
    try {
      modules = {
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy on purpose (see above)
        sharing: require('expo-sharing') as ExpoSharing,
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy on purpose (see above)
        files: require('expo-file-system') as ExpoFileSystem,
      };
    } catch {
      modules = null;
    }
  }
  return modules;
}

/** Whether this build can open the phone's share menu at all (decides if "Share my day" shows). */
export const sharingAvailable = () => load() !== null;

/**
 * Opens the phone's share menu with a PNG and waits until it's closed. Cancelling isn't an
 * error, and the phone doesn't tell which it was. Throws when the menu couldn't open.
 */
export async function sharePng(png: Uint8Array): Promise<void> {
  const mod = load();
  if (!mod) throw new Error('This build has no share menu');
  // Always the same file, so pictures don't pile up on the phone. The privacy page says so too.
  const file = new mod.files.File(mod.files.Paths.cache, 'stridewood-day.png');
  await file.write(png);
  await mod.sharing.shareAsync(file.uri, { mimeType: 'image/png', UTI: 'public.png' });
}
