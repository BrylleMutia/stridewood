import tokens from '../theme/tokens.json';
import { CONTACT_EMAIL, LINKS } from './links';

// The app's tsconfig has no Node types (it's React Native code), so type the
// little of `fs` this test needs here. Jest runs it in Node from the project root.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('fs') as { readFileSync(path: string, encoding: 'utf8'): string };

/**
 * The privacy page (#214) is published from `docs/` by GitHub Pages, and its address
 * is compiled into the app and given to Google Play. A moved file, a lost deletion
 * section or an outside script would only show up on the live page.
 */
const SITE = 'https://bryllemutia.github.io/stridewood/';

function tokenHexes(value: unknown): string[] {
  if (typeof value === 'string') return /^#[0-9a-f]{6}$/i.test(value) ? [value.toUpperCase()] : [];
  if (value && typeof value === 'object') return Object.values(value).flatMap(tokenHexes);
  return [];
}

describe('privacy page', () => {
  const url = LINKS.privacy ?? '';
  const html = fs.readFileSync(`docs/${url.slice(SITE.length)}index.html`, 'utf8');

  it('is where the app links to', () => {
    expect(url.startsWith(SITE)).toBe(true);
    expect(url.endsWith('/')).toBe(true);
    expect(html).toContain('<title>Stridewood privacy policy</title>');
  });

  it('keeps the deletion section Google Play links to, with a way to ask by email', () => {
    const section = html.split('id="delete-account"')[1] ?? '';
    expect(section).toMatch(/href="mailto:[^"?]+@[^"?]+\?subject=/);
  });

  it('names the address the feedback page shows, and no other', () => {
    const addresses = html.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? [];
    expect(new Set(addresses)).toEqual(new Set([CONTACT_EMAIL]));
  });

  it('runs no scripts and loads nothing', () => {
    expect(html).toContain(`content="default-src 'none';`);
    expect(html).not.toMatch(/<(script|iframe|img|link rel="stylesheet")|@import|url\(|\son\w+=/i);
  });

  it('uses only colours from the design tokens', () => {
    const brand = new Set(tokenHexes(tokens.colors));
    const used = html.match(/#[0-9a-f]{6}\b/gi) ?? [];
    expect(used.filter((hex) => !brand.has(hex.toUpperCase()))).toEqual([]);
  });
});
