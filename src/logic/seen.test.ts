import { halfSeen } from './seen';

const page = { top: 0, height: 700 };

describe('halfSeen', () => {
  it('is true for something fully on the page', () => {
    expect(halfSeen({ top: 600, height: 60 }, page)).toBe(true);
  });

  it('waits until half of it has come up from below', () => {
    expect(halfSeen({ top: 720, height: 60 }, page)).toBe(false);
    expect(halfSeen({ top: 671, height: 60 }, page)).toBe(false);
    expect(halfSeen({ top: 670, height: 60 }, page)).toBe(true);
  });

  it('counts what has scrolled off the top as unseen', () => {
    expect(halfSeen({ top: -30, height: 60 }, page)).toBe(true);
    expect(halfSeen({ top: -31, height: 60 }, page)).toBe(false);
  });

  it('measures against a page that does not start at the top of the window', () => {
    expect(halfSeen({ top: 40, height: 60 }, { top: 100, height: 500 })).toBe(false);
    expect(halfSeen({ top: 80, height: 60 }, { top: 100, height: 500 })).toBe(true);
  });

  it('is never true before it has a size', () => {
    expect(halfSeen({ top: 100, height: 0 }, page)).toBe(false);
  });
});
