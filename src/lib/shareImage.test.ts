const png = new Uint8Array([1, 2, 3]);

beforeEach(() => jest.resetModules());

it('has no share menu in a build made before expo-sharing was added', async () => {
  jest.doMock('expo-sharing', () => {
    throw new Error("Cannot find native module 'ExpoSharing'");
  });
  jest.doMock('expo-file-system', () => ({}));
  const { sharePng, sharingAvailable } = jest.requireActual<typeof import('./shareImage')>('./shareImage');
  expect(sharingAvailable()).toBe(false);
  await expect(sharePng(png)).rejects.toThrow('share menu');
});

it('opens the share menu only once the whole file is written', async () => {
  const steps: string[] = [];
  jest.doMock('expo-file-system', () => ({
    Paths: { cache: 'cache' },
    File: class {
      uri: string;
      constructor(...path: string[]) {
        this.uri = `file:///${path.join('/')}`;
      }
      async write(bytes: Uint8Array) {
        await Promise.resolve();
        steps.push(`wrote ${bytes.length}`);
      }
    },
  }));
  jest.doMock('expo-sharing', () => ({ shareAsync: async (uri: string) => steps.push(uri) }));
  const { sharePng, sharingAvailable } = jest.requireActual<typeof import('./shareImage')>('./shareImage');
  expect(sharingAvailable()).toBe(true);
  await sharePng(png);
  expect(steps).toEqual(['wrote 3', 'file:///cache/stridewood-day.png']);
});
