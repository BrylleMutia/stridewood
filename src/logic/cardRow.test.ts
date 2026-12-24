import { cardRowRestarts } from './cardRow';

describe('cardRowRestarts', () => {
  it('goes back to the start for a player with fewer cards', () => {
    expect(cardRowRestarts(20, 4)).toBe(true);
    expect(cardRowRestarts(5, 4)).toBe(true);
  });

  it('keeps its place when nothing changed or a pack brought new cards', () => {
    expect(cardRowRestarts(4, 4)).toBe(false);
    expect(cardRowRestarts(4, 7)).toBe(false);
    expect(cardRowRestarts(0, 4)).toBe(false);
  });
});
