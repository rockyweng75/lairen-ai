import { describe, expect, it } from 'vitest';
import { checkPetWalk } from '../src/pet';
import { PET_WALK_IDLE_MS, PET_WALK_MAX_MS, petWalkAutoEnd, petWalkCounted, petWalkDistance, petWalkMinutes, petWalkResult, petWalkSample, petWalkStart } from '../src/petWalk';

const T0 = Date.UTC(2026, 11, 26, 2, 0, 0);
const BOOT = T0 - 5 * 3600_000;
const min = (n: number) => T0 + n * 60_000;

describe('petWalk 背景散步（issue 284）', () => {
  it('計步器：開始與結束的累計值相減', () => {
    let s = petWalkStart(T0, { count: 12000, bootAt: BOOT });
    s = petWalkSample(s, { count: 15500, bootAt: BOOT }, min(40));
    expect(petWalkCounted(s)).toBe(3500);
    const r = petWalkResult(s, min(40), null);
    expect(r).toEqual({ steps: 3500, minutes: 40, meters: 2450, estimated: true, partial: false });
  });

  it('開始時讀不到計步器：之後讀到才開始算', () => {
    let s = petWalkStart(T0, null);
    expect(petWalkCounted(s)).toBe(0);
    s = petWalkSample(s, { count: 800, bootAt: BOOT }, min(5));
    s = petWalkSample(s, { count: 1800, bootAt: BOOT }, min(20));
    expect(petWalkCounted(s)).toBe(1000);
  });

  it('重開機：重開機前算到的保留，之後從 0 起算並標不完整；有 Health Connect 改用它', () => {
    let s = petWalkStart(T0, { count: 10000, bootAt: BOOT });
    s = petWalkSample(s, { count: 12000, bootAt: BOOT }, min(20));
    s = petWalkSample(s, { count: 300, bootAt: min(30) }, min(50));
    expect(s.rebooted).toBe(true);
    expect(petWalkCounted(s)).toBe(2300);
    expect(petWalkResult(s, min(50), null).partial).toBe(true);
    const hc = petWalkResult(s, min(50), { steps: 4100, meters: 3000 });
    expect(hc).toMatchObject({ steps: 4100, meters: 3000, estimated: false, partial: false });
  });

  it('累計值變小也算重開機（開機時間讀數不準時）', () => {
    let s = petWalkStart(T0, { count: 5000, bootAt: BOOT });
    s = petWalkSample(s, { count: 100, bootAt: BOOT + 30_000 }, min(10));
    expect(s.rebooted).toBe(true);
    expect(petWalkCounted(s)).toBe(100);
  });

  it('Health Connect 與計步器取較大的步數；距離優先用 Health Connect', () => {
    let s = petWalkStart(T0, { count: 0, bootAt: BOOT });
    s = petWalkSample(s, { count: 3000, bootAt: BOOT }, min(30));
    expect(petWalkResult(s, min(30), { steps: 2500, meters: 2100 })).toMatchObject({ steps: 3000, meters: 2100, estimated: false });
    expect(petWalkResult(s, min(30), { steps: 3600, meters: null })).toMatchObject({ steps: 3600, meters: 2520, estimated: true });
    expect(petWalkResult(s, min(30), { steps: null, meters: 0 })).toMatchObject({ steps: 3000, estimated: true });
  });

  it('上限：步數 50000、距離 100 公里、分鐘 600', () => {
    let s = petWalkStart(T0, { count: 0, bootAt: BOOT });
    s = petWalkSample(s, { count: 90000, bootAt: BOOT }, min(700));
    expect(petWalkResult(s, min(700), { steps: null, meters: 250000 })).toMatchObject({ steps: 50000, meters: 100000, minutes: 600 });
  });

  it('自動結束：連續 1 小時步數沒增加，記到最後有步數的時間', () => {
    let s = petWalkStart(T0, { count: 0, bootAt: BOOT });
    s = petWalkSample(s, { count: 2000, bootAt: BOOT }, min(30));
    expect(petWalkAutoEnd(s, min(60))).toBeNull();
    s = petWalkSample(s, { count: 2000, bootAt: BOOT }, min(95));
    expect(petWalkAutoEnd(s, min(95))).toBe(min(30));
    // 還在走就不結束
    s = petWalkSample(s, { count: 2500, bootAt: BOOT }, min(100));
    expect(petWalkAutoEnd(s, min(100))).toBeNull();
  });

  it('自動結束：沒讀到計步器時，不知道有沒有在走就不結束；Health Connect 說最後有步數是 1 小時前就結束', () => {
    const s = petWalkStart(T0, null);
    expect(petWalkAutoEnd(s, min(200))).toBeNull();
    expect(petWalkAutoEnd(s, min(200), min(120))).toBe(min(120));
    expect(petWalkAutoEnd(s, min(200), min(150))).toBeNull();
    expect(PET_WALK_IDLE_MS).toBe(3600_000);
  });

  it('自動結束：最長 10 小時', () => {
    let s = petWalkStart(T0, { count: 0, bootAt: BOOT });
    s = petWalkSample(s, { count: 30000, bootAt: BOOT }, min(610));
    expect(petWalkAutoEnd(s, min(610))).toBe(T0 + PET_WALK_MAX_MS);
  });

  it('分鐘與距離顯示', () => {
    expect(petWalkMinutes({ start: T0 }, min(12.9))).toBe(12);
    expect(petWalkDistance(850)).toBe('850 公尺');
    expect(petWalkDistance(2450, true)).toBe('約 2.5 公里');
    expect(petWalkDistance(3000)).toBe('3 公里');
    expect(petWalkDistance(0)).toBe('');
  });

  it('紀錄驗證：距離選填、整數 0–100000', () => {
    const w = { steps: 3000, minutes: 30, date: '2026-12-26' };
    expect(checkPetWalk(w, '2026-12-26')).toBeNull();
    expect(checkPetWalk({ ...w, meters: 2100 }, '2026-12-26')).toBeNull();
    expect(checkPetWalk({ ...w, meters: -1 }, '2026-12-26')).toBe('距離不正確');
    expect(checkPetWalk({ ...w, meters: 100001 }, '2026-12-26')).toBe('距離不正確');
    expect(checkPetWalk({ ...w, meters: 1.5 }, '2026-12-26')).toBe('距離不正確');
  });
});
