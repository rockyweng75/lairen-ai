import { describe, expect, it } from 'vitest';
import { petTimeline } from '../src/petTimeline';

describe('照顧時間軸（issue 205）', () => {
  it('依台北日期分組、新到舊，食物寫名稱，只留 7 天', () => {
    const now = '2026-12-16T04:00:00.000Z'; // 台北 12:00
    const l = petTimeline([
      { at: '2026-12-16T00:10:00.000Z', kind: 'feed', food: 'fish', createdBy: 'dad' },
      { at: '2026-12-16T03:30:00.000Z', kind: 'pat', createdBy: 'mom' },
      { at: '2026-12-15T15:59:00.000Z', kind: 'bath', createdBy: null }, // 台北 12/15 23:59
      { at: '2026-12-09T16:00:00.000Z', kind: 'ball', createdBy: 'mom' }, // 台北 12/10 00:00（第 7 天）
      { at: '2026-12-09T15:00:00.000Z', kind: 'ball', createdBy: 'mom' }, // 12/9：超過
      { at: '2026-12-16T05:00:00.000Z', kind: 'five', createdBy: 'mom' }, // 未來
    ], now);
    expect(l.map((d) => d.date)).toEqual(['2026-12-16', '2026-12-15', '2026-12-10']);
    expect(l[0].rows).toEqual([
      { at: '2026-12-16T03:30:00.000Z', time: '11:30', by: 'mom', text: '摸頭' },
      { at: '2026-12-16T00:10:00.000Z', time: '08:10', by: 'dad', text: '餵食（小魚）' },
    ]);
    expect(l[1].rows[0]).toMatchObject({ time: '23:59', by: null, text: '洗澡' });
  });
});
