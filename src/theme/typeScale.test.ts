// The app's tsconfig has no Node types (it's React Native code), so type the
// little of `fs` this test needs here. Jest runs it in Node from the project root.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('fs') as {
  readdirSync(path: string): string[];
  readFileSync(path: string, encoding: 'utf8'): string;
  statSync(path: string): { isDirectory(): boolean };
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const resolveConfig = require('tailwindcss/resolveConfig') as (config: unknown) => {
  theme: { fontSize: Record<string, [string, unknown]>; lineHeight: Record<string, string> };
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const tailwindConfig: unknown = require('../../tailwind.config.js');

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

/** Tailwind's named sizes and line heights (`text-xs`, `leading-5`), as written in a source file. */
const NAMED = /\b(text|leading)-(xs|sm|base|lg|\d?xl|\d+)\b/g;

/**
 * Named classes that aren't set in px, or draw text below the minimum. NativeWind counts
 * 1 rem as 14 px, so Tailwind's own `text-xs` (0.75rem) is 10.5 px on a phone (#262).
 */
function badNamed(text: string, { fontSize, lineHeight }: ReturnType<typeof resolveConfig>['theme']) {
  return [...text.matchAll(NAMED)].flatMap(([name, kind, key]) => {
    const size = kind === 'text' ? fontSize[key]?.[0] : lineHeight[key];
    const px = /^([\d.]+)px$/.exec(size ?? '');
    return px && Number(px[1]) >= MIN_PX ? [] : [`${name} (${size})`];
  });
}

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

it('finds named sizes that are small or in rem', () => {
  const { theme } = resolveConfig({ content: [] });
  expect(badNamed('className="text-xs leading-5 text-center text-ink-soft"', theme)).toEqual([
    'text-xs (0.75rem)',
    'leading-5 (1.25rem)',
  ]);
  const px = { fontSize: { xs: ['11px', {}], sm: ['14px', {}] }, lineHeight: {} } as unknown as typeof theme;
  expect(badNamed('text-xs text-sm', px)).toEqual(['text-xs (11px)']);
});

it('every named text size in use is set in px and at least 12', () => {
  const { theme } = resolveConfig(tailwindConfig);
  const bad = files('src').flatMap((path) => badNamed(fs.readFileSync(path, 'utf8'), theme).map((m) => `${path}: ${m}`));
  expect(bad).toEqual([]);
});

/** A text whose first child is another text (also behind a `{condition && (`), with both texts' props. */
const FIRST_NESTED = /<AppText\b((?:=>|[^<>])*)(?<!\/)>\s*(?:\{[^{}<>]*)?<AppText\b((?:=>|[^<>])*)>/g;

/**
 * First nested texts with a smaller line height than the text around them. On Android the
 * first piece of a text sets the height of every line, so the bigger text behind it is cut
 * off at the bottom: Home's "≈ 4.8 km" (#273).
 */
function cutOff(text: string, { fontSize, lineHeight }: ReturnType<typeof resolveConfig>['theme']) {
  const height = (props: string) => {
    const named = new Map([...props.matchAll(NAMED)].map(([, kind, key]) => [kind, key]));
    // A `leading-*` class wins over the line height that comes with `text-*`.
    return parseFloat(lineHeight[named.get('leading') ?? ''] ?? String(fontSize[named.get('text') ?? '']?.[1]));
  };
  return [...text.matchAll(FIRST_NESTED)].filter((m) => height(m[2]) < height(m[1])).map((m) => m[2].trim());
}

it('finds a first nested text that would cut off the text around it', () => {
  const { theme } = resolveConfig(tailwindConfig);
  const nested = (small: string) => `<AppText className="text-xl mt-2">\n{prefix && (\n<AppText tone="soft" className="${small}">`;
  expect(cutOff(nested('text-xs'), theme)).toEqual(['tone="soft" className="text-xs"']);
  expect(cutOff(nested('text-xs leading-7'), theme)).toEqual([]);
  expect(cutOff('<AppText className="text-xl">{value}<AppText className="text-xs">', theme)).toEqual([]);
  expect(cutOff('<AppText className="text-xl" />\n<AppText className="text-xs">', theme)).toEqual([]);
});

it('no first nested text cuts off the text around it', () => {
  const { theme } = resolveConfig(tailwindConfig);
  const bad = files('src').flatMap((path) => cutOff(fs.readFileSync(path, 'utf8'), theme).map((m) => `${path}: ${m}`));
  expect(bad).toEqual([]);
});
