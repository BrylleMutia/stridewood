import { askedOnThisInstall, connectHealthConnect } from './healthSteps';

const mockStorage = new Map<string, string>();
let mockInstalledAt: Date | null = null;
let mockGranted: { recordType: string; accessType: string }[] = [];
const mockRequest = jest.fn();

jest.mock('expo', () => ({ isRunningInExpoGo: () => false }));
jest.mock('react-native', () => ({ Platform: { OS: 'android' }, Linking: { openSettings: jest.fn() } }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => void mockStorage.set(key, value),
  },
}));
jest.mock('expo-application', () => ({
  getInstallationTimeAsync: async () => {
    if (!mockInstalledAt) throw new Error('no native module');
    return mockInstalledAt;
  },
}));
jest.mock('react-native-health-connect', () => ({
  SdkAvailabilityStatus: { SDK_AVAILABLE: 3 },
  getSdkStatus: async () => 3,
  initialize: async () => true,
  getGrantedPermissions: async () => mockGranted,
  requestPermission: (...args: unknown[]) => mockRequest(...args),
}));

const STEPS = [{ recordType: 'Steps', accessType: 'read' }];
const KEY = 'stridewood/health-connect-asked';
const FIRST = new Date(2026, 10, 18);
const SECOND = new Date(2026, 11, 23);

describe('askedOnThisInstall', () => {
  it.each([
    ['nothing stored', null, '200', false],
    ['asked on this install', '200', '200', true],
    ['restored from an earlier install', '100', '200', false],
    ["the old '1' flag", '1', '200', false],
    ['install time unknown, something stored', '1', null, true],
    ['install time unknown, nothing stored', null, null, false],
  ])('%s', (_name, stored, installedAt, asked) => {
    expect(askedOnThisInstall(stored, installedAt)).toBe(asked);
  });
});

describe('connectHealthConnect', () => {
  beforeEach(() => {
    mockStorage.clear();
    mockInstalledAt = FIRST;
    mockGranted = [];
    mockRequest.mockReset().mockResolvedValue([]);
  });

  it('asks once per install, also after a refusal', async () => {
    expect((await connectHealthConnect({ ask: true })).status).toBe('no_access');
    expect((await connectHealthConnect({ ask: true })).status).toBe('no_access');
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('asks again after a reinstall that restored the storage', async () => {
    await connectHealthConnect({ ask: true });
    mockInstalledAt = SECOND;
    mockRequest.mockResolvedValue(STEPS);
    expect((await connectHealthConnect({ ask: true })).status).toBe('connected');
    expect(mockRequest).toHaveBeenCalledTimes(2);
  });

  it("asks a phone that has the old '1' flag once more", async () => {
    mockStorage.set(KEY, '1');
    await connectHealthConnect({ ask: true });
    await connectHealthConnect({ ask: true });
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('still asks only once when the install time is unknown', async () => {
    mockInstalledAt = null;
    await connectHealthConnect({ ask: true });
    await connectHealthConnect({ ask: true });
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('never asks on a silent re-check, nor when access is there', async () => {
    expect((await connectHealthConnect({ ask: false })).status).toBe('no_access');
    mockGranted = STEPS;
    expect((await connectHealthConnect({ ask: true })).status).toBe('connected');
    expect(mockRequest).not.toHaveBeenCalled();
    expect(mockStorage.has(KEY)).toBe(false);
  });
});
