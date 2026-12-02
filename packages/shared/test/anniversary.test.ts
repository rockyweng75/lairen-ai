import { describe, expect, it } from 'vitest';
import { anniversariesInRange, anniversaryReminders, nextAnniversary, nthLabel, sortAnniversaries, validateAnniversary, type AnniversaryLike } from '../src';

const a = (p: Partial<AnniversaryLike>): AnniversaryLike => ({ id: 'x', name: '奶奶生日', kind: 'Birthday', month: 1, day: 1, lunar: false, remindDays: [7, 0], ...p });

describe('紀念日下次日期', () => {
  it('國曆：今年還沒到用今年、已過用明年、當天算今天；算幾歲', () => {
    expect(nextAnniversary(a({ month: 12, day: 24, year: 2011, kind: 'Wedding' }), '2026-12-01')).toEqual({ date: '2026-12-24', daysLeft: 23, nth: 15 });
    expect(nextAnniversary(a({ month: 1, day: 8, year: 2014 }), '2026-12-01')).toEqual({ date: '2027-01-08', daysLeft: 38, nth: 13 });
    expect(nextAnniversary(a({ month: 12, day: 1 }), '2026-12-01')?.daysLeft).toBe(0);
    expect(nthLabel('Birthday', 80)).toBe('80 歲');
    expect(nthLabel('Wedding', 15)).toBe('第 15 年');
    expect(nthLabel('Memorial', 3)).toBe('3 週年');
  });

  it('2/29：平年取 2/28，閏年 2/29', () => {
    expect(nextAnniversary(a({ month: 2, day: 29, year: 2000 }), '2026-12-01')).toMatchObject({ date: '2027-02-28', nth: 27 });
    expect(nextAnniversary(a({ month: 2, day: 29 }), '2027-12-01')?.date).toBe('2028-02-29');
    expect(validateAnniversary(a({ month: 2, day: 29, year: 2001 }), 2026)).toMatch(/沒有 2 月 29 日/);
  });

  it('農曆：依農曆年往後找；閏月那年用閏月、沒有閏月的年份用一般月份', () => {
    // 農曆十月二十二：2026 年在國曆 11/30
    expect(nextAnniversary(a({ lunar: true, month: 10, day: 22, year: 1946 }), '2026-11-20')).toEqual({ date: '2026-11-30', daysLeft: 10, nth: 80 });
    // 閏六月初一：2025 有閏六月 → 7/25；2026 沒有 → 用六月初一
    expect(nextAnniversary(a({ lunar: true, leap: true, month: 6, day: 1 }), '2025-07-01')?.date).toBe('2025-07-25');
    expect(nextAnniversary(a({ lunar: true, leap: true, month: 6, day: 1 }), '2025-08-01')?.date).toBe('2026-07-14');
    expect(nextAnniversary(a({ lunar: true, leap: false, month: 6, day: 1 }), '2025-07-01')?.date).toBe('2026-07-14');
  });

  it('排序、月曆區間、驗證', () => {
    const list = [a({ id: '1', name: 'B', month: 3, day: 1 }), a({ id: '2', name: 'A', month: 12, day: 3 })];
    expect(sortAnniversaries(list, '2026-12-01').map((x) => x.name)).toEqual(['A', 'B']);
    expect(anniversariesInRange(list, '2026-11-29', '2027-03-31').map((x) => x.date)).toEqual(['2026-12-03', '2027-03-01']);
    expect(validateAnniversary(a({ name: ' ' }), 2026)).toBe('請輸入名稱');
    expect(validateAnniversary(a({ month: 4, day: 31 }), 2026)).toBe('日期不正確');
    expect(validateAnniversary(a({ lunar: true, month: 4, day: 30 }), 2026)).toBeNull();
  });

  it('提醒：提前 7 天與當天，摘要時間；全家', () => {
    const now = Date.parse('2026-12-01T06:00:00+08:00');
    const r = anniversaryReminders([a({ month: 12, day: 8, giftBudget: 3000, year: 1946 })], { digestTime: '08:00' }, now);
    expect(r.map((x) => x.key)).toEqual(['anniv:x:2026-12-08:7', 'anniv:x:2026-12-08:0']);
    expect(r[0]).toMatchObject({ title: '奶奶生日還有 7 天', at: Date.parse('2026-12-01T08:00:00+08:00'), owners: [] });
    expect(r[0].body).toBe('12/8・80 歲・禮物預算 NT$ 3,000');
    expect(r[1].title).toBe('今天是奶奶生日');
  });
});
