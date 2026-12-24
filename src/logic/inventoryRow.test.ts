import { inventoryRowResets } from './inventoryRow';

describe('inventoryRowResets', () => {
  it("resets the card row's scroll when the player has fewer cards", () => {
    expect(inventoryRowResets(12, 3)).toBe(true);
    expect(inventoryRowResets(2, 1)).toBe(true);
  });

  it('keeps the row where it is when the list grows or stays the same', () => {
    expect(inventoryRowResets(3, 12)).toBe(false);
    expect(inventoryRowResets(5, 5)).toBe(false);
    expect(inventoryRowResets(0, 4)).toBe(false);
  });
});
