import { describe, expect, it } from 'vitest';
import { lunarToSolar } from '../src/lunar';
import { DEFAULT_PET_PARTS } from '../src/pet';
import { petFestivalOn, petFestivalParts } from '../src/petFestival';

describe('節日裝扮（issue 207）', () => {
  it('春節除夕到初五（跨國曆年）、中秋前後 1 天、聖誕 12/24–25', () => {
    const ny = lunarToSolar(2027, 1, 1)!; // 2027-02-06
    expect(ny).toBe('2027-02-06');
    expect(petFestivalOn('2027-02-04')).toBeNull();
    expect(petFestivalOn('2027-02-05')).toBe('cny'); // 除夕（農曆 2026 年）
    expect(petFestivalOn('2027-02-10')).toBe('cny'); // 初五
    expect(petFestivalOn('2027-02-11')).toBeNull();
    const ma = lunarToSolar(2026, 8, 15)!; // 2026-09-25
    expect(ma).toBe('2026-09-25');
    expect(['2026-09-23', '2026-09-24', '2026-09-25', '2026-09-26', '2026-09-27'].map(petFestivalOn)).toEqual([null, 'midautumn', 'midautumn', 'midautumn', null]);
    expect(['12-23', '12-24', '12-25', '12-26'].map((d) => petFestivalOn(`2026-${d}`))).toEqual([null, 'xmas', 'xmas', null]);
  });
  it('只在沒戴配件時換上節日配件', () => {
    expect(petFestivalParts({ ...DEFAULT_PET_PARTS, acc: 'none' }, 'xmas').acc).toBe('beanie');
    expect(petFestivalParts({ ...DEFAULT_PET_PARTS, acc: 'flower' }, 'xmas').acc).toBe('flower');
    expect(petFestivalParts({ ...DEFAULT_PET_PARTS, acc: 'none' }, null).acc).toBe('none');
  });
});
