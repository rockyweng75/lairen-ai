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

  it('ICU 新月接近午夜差一天的月份已修正（2027 春節 2/6、2030 春節 2/3）', () => {
    expect(solarToLunar('2027-02-06')).toEqual({ year: 2027, month: 1, day: 1, leap: false });
    expect(solarToLunar('2027-02-05')).toEqual({ year: 2026, month: 12, day: 29, leap: false });
    expect(solarToLunar('2030-02-03')).toEqual({ year: 2030, month: 1, day: 1, leap: false });
    expect(solarToLunar('2018-11-08')).toMatchObject({ month: 10, day: 1 });
    expect(solarToLunar('2012-08-17')).toMatchObject({ month: 7, day: 1 });
    expect(lunarToSolar(2027, 1, 15, false)).toBe('2027-02-20');
  });
  it('與 ICU 農曆逐日一致（1901–2099，抽樣每 3 天；修正過的月份交界除外）', () => {
    // 修正的那個月（初一前一天到月底；見 scripts/gen-lunar-table.js FIX_MONTH_START）
    const fixed = new Set(['1954-02-03', '1955-02-22', '1999-01-17', '2012-08-17', '2018-11-08', '2027-02-06', '2030-02-03', '2070-03-12']
      .flatMap((d) => Array.from({ length: 32 }, (_, i) => new Date(Date.parse(`${d}T00:00:00Z`) + (i - 1) * 86400000).toISOString().slice(0, 10))));
    const fmt = new Intl.DateTimeFormat('en-u-ca-chinese', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });
    let checked = 0;
    for (let ms = Date.UTC(1901, 1, 19); ms < Date.UTC(2099, 11, 1); ms += 3 * 86400000) {
      const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
      const want = { year: Number(p.relatedYear), month: parseInt(p.month, 10), day: Number(p.day), leap: p.month.endsWith('bis') };
      const iso = new Date(ms).toISOString().slice(0, 10);
      if (fixed.has(iso)) continue;
      const got = solarToLunar(iso);
      if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${iso}: ${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`);
      expect(lunarToSolar(want.year, want.month, want.day, want.leap)).toBe(iso);
      checked++;
    }
    expect(checked).toBeGreaterThan(24000);
  });
});
