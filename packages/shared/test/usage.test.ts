import { describe, expect, it } from 'vitest';
import { estimateUsage, usageText, type UsageEvent } from '../src/usage';

const today = '2026-11-14';
const d = (n: number) => new Date(Date.UTC(2026, 10, 14 + n)).toISOString().slice(0, 10);

describe('用完推估', () => {
  it('一包一包補登：依用量推估剩幾天', () => {
    const ev: UsageEvent[] = [{ type: 'In', quantity: 12, date: d(-29) }, ...[-26, -23, -20, -17, -14, -11, -8, -5, -2].map((n) => ({ type: 'Use' as const, quantity: 1, date: d(n) }))];
    const e = estimateUsage(ev, 3, today);
    expect(e).toMatchObject({ state: 'soon', days: 7, reports: 9 });
    expect(usageText(e, '包')).toBe('剩 3 包・推估約 7 天後用完（依近 9 次紀錄）');
  });

  it('整瓶用完才補登：依週期推估', () => {
    const ev: UsageEvent[] = [
      { type: 'In', quantity: 1, date: d(-120) }, { type: 'Use', quantity: 1, date: d(-82) },
      { type: 'In', quantity: 1, date: d(-82) }, { type: 'Use', quantity: 1, date: d(-41) }, { type: 'In', quantity: 1, date: d(-35) },
    ];
    expect(estimateUsage(ev, 1, today)).toMatchObject({ state: 'soon', days: 5, reports: 2 });
    expect(estimateUsage(ev, 1, d(-30)).state).toBe('ok');
  });

  it('紀錄不足不猜；用完標示用完日；丟棄不算用量', () => {
    expect(estimateUsage([{ type: 'In', quantity: 2, date: d(-50) }, { type: 'Use', quantity: 1, date: d(-20) }], 1, today)).toMatchObject({ state: 'unknown', need: 1, days: null });
    const out = estimateUsage([{ type: 'In', quantity: 1, date: d(-10) }, { type: 'Use', quantity: 1, date: d(-2) }], 0, today);
    expect(usageText(out, '條')).toBe('已用完（11/12 補登）');
    expect(estimateUsage([{ type: 'In', quantity: 5, date: d(-20) }, { type: 'Discard', quantity: 1, date: d(-10) }, { type: 'Discard', quantity: 1, date: d(-5) }], 3, today).state).toBe('unknown');
  });

  it('只看最近 180 天', () => {
    const old: UsageEvent[] = [{ type: 'In', quantity: 2, date: d(-400) }, { type: 'Use', quantity: 1, date: d(-390) }, { type: 'Use', quantity: 1, date: d(-380) }];
    expect(estimateUsage(old, 1, today).state).toBe('unknown');
  });
});
