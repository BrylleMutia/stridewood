import { walkEstimates } from './estimates';

const shown = (steps: number) =>
  Object.values(walkEstimates(steps)).map((e) => `${e.prefix} ${e.value} ${e.unit}`);

describe('walkEstimates', () => {
  it('marks every number as an estimate', () => {
    expect(shown(6240)).toEqual(['≈ 4.8 km', '≈ 250 kcal', '≈ 62 min']);
    expect(shown(30_000)).toEqual(['≈ 22.9 km', '≈ 1,200 kcal', '≈ 300 min']);
    expect(shown(0)).toEqual(['≈ 0.0 km', '≈ 0 kcal', '≈ 0 min']);
  });

  it('says so to a screen reader, in words', () => {
    const { distance, energy, active } = walkEstimates(30_000);
    expect(distance.spoken).toBe('About 22.9 kilometers, estimated distance');
    expect(energy.spoken).toBe('About 1,200 kilocalories, estimated energy');
    expect(active.spoken).toBe('About 300 minutes, estimated active time');
  });

  it('reads one minute and one kilocalorie as singular', () => {
    expect(walkEstimates(100).active.spoken).toBe('About 1 minute, estimated active time');
    expect(walkEstimates(25).energy.spoken).toBe('About 1 kilocalorie, estimated energy');
  });
});
