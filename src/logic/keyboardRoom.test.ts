import { roomBelow } from './keyboardRoom';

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
