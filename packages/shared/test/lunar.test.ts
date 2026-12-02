import { describe, expect, it } from 'vitest';
import { leapMonthOf, lunarLabel, lunarToSolar, solarToLunar } from '../src';

describe('農曆換算', () => {
  it('已知春節與閏月', () => {
    expect(lunarToSolar(2026, 1, 1)).toBe('2026-02-17');
    expect(lunarToSolar(2025, 1, 1)).toBe('2025-01-29');
    expect(leapMonthOf(2025)).toBe(6);
    expect(leapMonthOf(2023)).toBe(2);
    expect(leapMonthOf(2026)).toBe(0);
    expect(lunarToSolar(2025, 6, 1, true)).toBe('2025-07-25');
    expect(lunarToSolar(2025, 6, 1, false)).toBe('2025-06-25');
    expect(solarToLunar('2025-07-25')).toEqual({ year: 2025, month: 6, day: 1, leap: true });
    expect(lunarLabel(6, 1, true)).toBe('閏六月初一');
    expect(lunarLabel(1, 15)).toBe('正月十五');
    expect(lunarLabel(12, 30)).toBe('十二月三十');
  });

  it('沒有閏月的年份用一般月份；30 日遇小月用最後一天', () => {
    expect(lunarToSolar(2026, 6, 1, true)).toBe(lunarToSolar(2026, 6, 1, false));
    // 找一個 29 天的月份：30 日落在下個月初一的前一天
    const first = lunarToSolar(2026, 1, 1)!;
    const len = Math.round((Date.parse(lunarToSolar(2026, 2, 1)!) - Date.parse(first)) / 86400000);
    expect(lunarToSolar(2026, 1, 30)).toBe(new Date(Date.parse(first) + (Math.min(30, len) - 1) * 86400000).toISOString().slice(0, 10));
  });

  it('與 ICU 農曆逐日一致（1901–2099，抽樣每 3 天）', () => {
    const fmt = new Intl.DateTimeFormat('en-u-ca-chinese', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });
    let checked = 0;
    for (let ms = Date.UTC(1901, 1, 19); ms < Date.UTC(2099, 11, 1); ms += 3 * 86400000) {
      const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
      const want = { year: Number(p.relatedYear), month: parseInt(p.month, 10), day: Number(p.day), leap: p.month.endsWith('bis') };
      const iso = new Date(ms).toISOString().slice(0, 10);
      const got = solarToLunar(iso);
      if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${iso}: ${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`);
      expect(lunarToSolar(want.year, want.month, want.day, want.leap)).toBe(iso);
      checked++;
    }
    expect(checked).toBeGreaterThan(24000);
  });
});
