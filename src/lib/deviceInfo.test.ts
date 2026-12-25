import { deviceInfo } from './deviceInfo';

let mockExpoGo = false;
let mockNative: { nativeApplicationVersion: string; nativeBuildVersion: string } | null = null;

jest.mock('expo', () => ({ isRunningInExpoGo: () => mockExpoGo }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.0.0' } } }));
jest.mock('expo-application', () => ({
  // Throws like a build without the native module, but on first use: Jest runs this factory once.
  get nativeApplicationVersion() {
    if (!mockNative) throw new Error("Cannot find native module 'ExpoApplication'");
    return mockNative.nativeApplicationVersion;
  },
  get nativeBuildVersion() {
    return mockNative?.nativeBuildVersion;
  },
}));

beforeEach(() => {
  mockExpoGo = false;
  mockNative = { nativeApplicationVersion: '1.2.0', nativeBuildVersion: '34' };
});

it('takes version and build from the installed app', () => {
  expect(deviceInfo()).toMatchObject({ app_version: '1.2.0', app_build: '34' });
});

it("never passes Expo Go's own version for ours", () => {
  mockExpoGo = true;
  expect(deviceInfo()).toMatchObject({ app_version: '1.0.0 (Expo Go)', app_build: null });
});

it('falls back to the configured version without expo-application', () => {
  mockNative = null;
  expect(deviceInfo()).toMatchObject({ app_version: '1.0.0', app_build: null });
});
