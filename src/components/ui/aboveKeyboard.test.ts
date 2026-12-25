// The app's tsconfig has no Node types (it's React Native code), so type the
// little of `fs` this test needs here. Jest runs it in Node from the project root.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('fs') as {
  readdirSync(path: string): string[];
  readFileSync(path: string, encoding: 'utf8'): string;
  statSync(path: string): { isDirectory(): boolean };
};

function files(dir: string): string[] {
  return fs.readdirSync(dir).flatMap((name) => {
    const path = `${dir}/${name}`;
    if (fs.statSync(path).isDirectory()) return files(path);
    return /(?<!\.test)\.tsx?$/.test(name) ? [path] : [];
  });
}

/**
 * React Native's own view did nothing in the installed Android app, and the e2e flows run in
 * Expo Go, where that didn't show (#289). `AboveKeyboard` works in both.
 */
it('keeps every screen on AboveKeyboard instead of KeyboardAvoidingView', () => {
  const users = files('src').filter((path) => fs.readFileSync(path, 'utf8').includes('<KeyboardAvoidingView'));
  expect(users).toEqual([]);
});
