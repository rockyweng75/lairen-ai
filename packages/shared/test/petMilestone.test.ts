import { describe, expect, it } from 'vitest';
import { petMilestoneOn, petMilestones, PET_STAGE_HEAD, PET_STAGE_LEG, petSideSvg, petSvg, DEFAULT_PET_PARTS } from '../src';

// 2026-01-10 23:30 台北（UTC 15:30）領養 → 台北日期 1/10
const AT = '2026-01-10T15:30:00.000Z';

describe('issue 198 領養紀念日', () => {
  it('滿月＝領養後第 30 天；領養當天、其他日子不算', () => {
    expect(petMilestoneOn(AT, '2026-01-10')).toBeNull();
    expect(petMilestoneOn(AT, '2026-02-09')).toEqual({ kind: 'month', n: 1, date: '2026-02-09', label: '來家裡滿月' });
    expect(petMilestoneOn(AT, '2026-02-10')).toBeNull();
    expect(petMilestoneOn(AT, '2026-01-01')).toBeNull();
  });

  it('依台北日期計算（UTC 還是前一天也算台北的 1/10）', () => {
    expect(petMilestoneOn('2026-01-09T16:00:00.000Z', '2026-02-09')?.kind).toBe('month');
    expect(petMilestoneOn('2026-01-09T15:59:00.000Z', '2026-02-09')).toBeNull();
  });

  it('每 100 天、每週年；週年優先', () => {
    expect(petMilestoneOn(AT, '2026-04-20')).toEqual({ kind: 'days', n: 100, date: '2026-04-20', label: '來家裡 100 天' });
    expect(petMilestoneOn(AT, '2027-01-10')).toEqual({ kind: 'year', n: 1, date: '2027-01-10', label: '來家裡 1 週年' });
    expect(petMilestoneOn(AT, '2028-01-10')?.label).toBe('來家裡 2 週年');
    // 第 700 天＝2027-12-11
    expect(petMilestoneOn(AT, '2027-12-11')?.label).toBe('來家裡 700 天');
  });

  it('2/29 領養：平年在 2/28 過週年，閏年在 2/29', () => {
    const leap = '2028-02-29T04:00:00.000Z';
    expect(petMilestoneOn(leap, '2029-02-28')?.label).toBe('來家裡 1 週年');
    expect(petMilestoneOn(leap, '2032-02-29')?.label).toBe('來家裡 4 週年');
    expect(petMilestoneOn(leap, '2032-02-28')).toBeNull();
  });

  it('沒有領養時間或格式不對時沒有紀念日', () => {
    expect(petMilestoneOn(null, '2026-02-09')).toBeNull();
    expect(petMilestoneOn('壞掉', '2026-02-09')).toBeNull();
    expect(petMilestones(undefined, '2027-01-10')).toEqual([]);
  });

  it('過了的紀念日清單（新的在前）', () => {
    expect(petMilestones(AT, '2027-01-10').map((m) => m.label)).toEqual(['來家裡 1 週年', '來家裡 300 天', '來家裡 200 天', '來家裡 100 天', '來家裡滿月']);
    expect(petMilestones(AT, '2026-01-20')).toEqual([]);
  });
});

describe('issue 198 成長比例', () => {
  it('幼體頭大腿短、成熟期原比例', () => {
    expect(PET_STAGE_HEAD[0]).toBeGreaterThan(PET_STAGE_HEAD[1]);
    expect(PET_STAGE_HEAD[2]).toBe(1);
    expect(PET_STAGE_LEG[0]).toBeLessThan(PET_STAGE_LEG[1]);
    expect(PET_STAGE_LEG[2]).toBe(1);
  });

  it('側面頭的倍數隨階段放大；正面與側面都畫得出來', () => {
    const C = { art: new Proxy({}, { get: () => '#888888' }), palettes: Array.from({ length: 10 }, () => ['#111111', '#222222', '#333333', '#444444']) } as never;
    const hs = [0, 1, 2].map((stage) => petSideSvg(DEFAULT_PET_PARTS, { full: 80, mood: 80, clean: 80, stage }, 's', C).meta.hs as number);
    expect(hs[0]).toBeGreaterThan(hs[1]);
    expect(hs[1]).toBeGreaterThan(hs[2]);
    for (const stage of [0, 1, 2]) expect(petSvg(DEFAULT_PET_PARTS, { full: 80, mood: 80, clean: 80, stage }, 'f', 'open', C).svg.length).toBeGreaterThan(1000);
  });
});
