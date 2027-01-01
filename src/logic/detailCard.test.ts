import { actionRows } from './detailCard';

const rows = (labels: string[], room: number, fontScale = 1) =>
  actionRows(labels.map((label) => ({ label })), room, fontScale).map((row) => row.map((a) => a.label).join(', '));

/** Beside the card's edges on a 360 and a 427 dp phone, and on a short map left of its round buttons. */
const [NARROW, WIDE, SHORT] = [318, 385, 266];
const TILE = ['Move', 'Put away', 'Put away line'];

describe('actionRows', () => {
  it('is one row where there is room', () => {
    expect(rows(TILE, NARROW)).toEqual(['Move, Put away, Put away line']);
    expect(rows(TILE, WIDE, 1.3)).toEqual(['Move, Put away, Put away line']);
    expect(rows(['Put away 7 tiles', 'Cancel'], SHORT, 1.3)).toEqual(['Put away 7 tiles, Cancel']);
  });

  it('moves the last ones down on a short map or with large text', () => {
    expect(rows(TILE, SHORT)).toEqual(['Move, Put away', 'Put away line']);
    expect(rows(TILE, NARROW, 1.3)).toEqual(['Move, Put away', 'Put away line']);
    expect(rows(['Put away 7 tiles', 'Cancel'], SHORT, 1.5)).toEqual(['Put away 7 tiles', 'Cancel']);
  });

  it('gives an action that is too wide a row of its own, and nothing for none', () => {
    expect(rows(TILE, 100, 2)).toEqual(TILE);
    expect(rows([], NARROW)).toEqual([]);
  });
});
