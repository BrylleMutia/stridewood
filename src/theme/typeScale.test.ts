// The app's tsconfig has no Node types (it's React Native code), so type the
// little of `fs` this test needs here. Jest runs it in Node from the project root.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('fs') as {
  readdirSync(path: string): string[];
  readFileSync(path: string, encoding: 'utf8'): string;
  statSync(path: string): { isDirectory(): boolean };
};

/**
 * DESIGN.md §3: nothing a player reads is below 12 px. Thirteen labels at 9–11 px had
 * crept in by 2026-12-11 (#148). Text sized from artwork (`fontSize: width * 0.04` on
 * cards and packs) is part of the picture and isn't checked.
 */
const MIN_PX = 12;
const SIZE = /text-\[(\d+(?:\.\d+)?)px\]|fontSize: ?(\d+(?:\.\d+)?)(?=\s*[,}])|<AnimatedCounter\b[^>]*?\bsize=\{(\d+(?:\.\d+)?)\}/g;

function files(dir: string): string[] {
  return fs.readdirSync(dir).flatMap((name) => {
    const path = `${dir}/${name}`;
    if (fs.statSync(path).isDirectory()) return files(path);
    return /(?<!\.test)\.tsx?$/.test(name) ? [path] : [];
  });
}

const tooSmall = (text: string) => [...text.matchAll(SIZE)].filter((m) => Number(m[1] ?? m[2] ?? m[3]) < MIN_PX).map((m) => m[0]);

it('finds small sizes in classes and styles', () => {
  expect(tooSmall('className="text-[10px] mt-1" style={{ fontSize: 11, color }} style={{ fontSize: 9 }}')).toEqual([
    'text-[10px]',
    'fontSize: 11',
    'fontSize: 9',
  ]);
  expect(tooSmall('<AnimatedCounter value={n} size={11} />')).toHaveLength(1);
  expect(tooSmall('text-[12px] fontSize: 16, fontSize: 2 * size,')).toEqual([]);
});

it('no text a player reads is below 12 px', () => {
  const bad = files('src').flatMap((path) => tooSmall(fs.readFileSync(path, 'utf8')).map((m) => `${path}: ${m}`));
  expect(bad).toEqual([]);
});
