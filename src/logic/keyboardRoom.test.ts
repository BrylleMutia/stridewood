import { roomBelow, scrollAboveKeyboard } from './keyboardRoom';

// Measured on the emulator (Android 17, a 952 dp high screen): the same keyboard, its top at 616.
const SCREEN = 952;
const KEYBOARD_TOP = 616;

describe('roomBelow', () => {
  it('leaves the navigation bar free while the keyboard is closed', () => {
    expect(roomBelow(SCREEN, null, 24)).toBe(24);
  });

  it('clears the keyboard in the installed app, where the inset stays the same', () => {
    expect(roomBelow(SCREEN, KEYBOARD_TOP, 24)).toBe(336);
  });

  it('gives the same room in Expo Go, where the inset includes the keyboard', () => {
    expect(roomBelow(SCREEN, KEYBOARD_TOP, 336)).toBe(336);
  });

  it('stays put for a floating keyboard toolbar', () => {
    expect(roomBelow(SCREEN, 928, 24)).toBe(24);
  });

  it('leaves only the inset before the screen has been measured or when iOS reports no position', () => {
    expect(roomBelow(0, KEYBOARD_TOP, 24)).toBe(24);
    expect(roomBelow(SCREEN, 0, 34)).toBe(34);
  });
});

describe('scrollAboveKeyboard', () => {
  // The code screen: six boxes of 48, "Paste code" ending 104 below their top, two more rows (203).
  const PASTE_BOTTOM = 104;
  const code = { children: 203, clear: 84, input: 1 };
  /** Where a point of `children` is on the screen after scrolling. */
  const at = (p: Parameters<typeof scrollAboveKeyboard>[0], y: number) => p.content - p.children + y - scrollAboveKeyboard(p);

  it.each([
    ['normal screen, address on two lines', { ...code, viewport: 540, content: 700 }],
    ['normal screen, address on one line', { ...code, viewport: 540, content: 677 }],
    ['1080x1920', { ...code, viewport: 228, content: 587 }],
  ])('shows the boxes and "Paste code", clear of the back button: %s', (_, p) => {
    expect(at(p, 0)).toBeGreaterThanOrEqual(p.clear);
    expect(at(p, PASTE_BOTTOM)).toBeLessThanOrEqual(p.viewport);
  });

  it('stays at the top when the whole page fits', () => {
    expect(scrollAboveKeyboard({ ...code, viewport: 852, content: 852 })).toBe(0);
    expect(scrollAboveKeyboard({ ...code, viewport: 540, content: 500 })).toBe(0);
  });

  it('never scrolls past the end of the page', () => {
    expect(scrollAboveKeyboard({ ...code, viewport: 540, content: 560 })).toBe(20);
  });

  it('keeps the email field whole with a long warning under it', () => {
    const p = { viewport: 194, content: 620, children: 230, clear: 84, input: 56 };
    expect(at(p, 0)).toBe(84);
    expect(at(p, p.input)).toBeLessThanOrEqual(p.viewport);
  });

  it('puts the name field first where it and the portraits don’t both fit', () => {
    // Portraits of 62, a gap of 17, the field of 56, then the preview card.
    const p = { viewport: 180, content: 560, children: 221, clear: 84, input: 135 };
    expect(at(p, p.input)).toBe(p.viewport);
  });
});
