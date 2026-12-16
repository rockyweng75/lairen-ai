import { describe, expect, it } from 'vitest';
import { PET_PERSONAS, PET_PERSONA_IDLE, petCloseMember, petPersona, petPersonaInfo } from '../src';

describe('issue 201 個性', () => {
  it('同一隻永遠同一個個性；各種個性分布大致平均', () => {
    expect(petPersona('m-123')).toBe(petPersona('m-123'));
    const n: Record<string, number> = {};
    for (let i = 0; i < 2000; i++) { const p = petPersona(`member-${i}-${(i * 7919).toString(36)}`); n[p] = (n[p] ?? 0) + 1; }
    expect(Object.keys(n).sort()).toEqual(PET_PERSONAS.map((x) => x[0]).sort());
    for (const v of Object.values(n)) expect(v).toBeGreaterThan(2000 / 5 * 0.7);
  });
  it('每種個性都有名稱、描述與待機動作', () => {
    for (const [p] of PET_PERSONAS) { expect(petPersonaInfo(p)[1].length).toBeGreaterThan(0); expect(PET_PERSONA_IDLE[p].length).toBeGreaterThan(0); }
  });
});

describe('issue 201 親近的家人', () => {
  const now = '2026-12-16T12:00:00.000Z';
  const c = (by: string | null, daysAgo: number, h = 0) => ({ at: new Date(Date.parse(now) - daysAgo * 86400000 - h * 3600000).toISOString(), kind: 'pat' as const, createdBy: by });
  it('近 14 天照顧最多次的', () => {
    expect(petCloseMember([c('a', 1), c('b', 2), c('b', 3)], now)).toBe('b');
  });
  it('超過 14 天的不算；沒有紀錄回 null', () => {
    expect(petCloseMember([c('a', 1), c('b', 15), c('b', 20)], now)).toBe('a');
    expect(petCloseMember([], now)).toBeNull();
    expect(petCloseMember([c(null, 1)], now)).toBeNull();
  });
  it('一樣多時取最近照顧的', () => {
    expect(petCloseMember([c('a', 3), c('b', 1), c('a', 5), c('b', 6)], now)).toBe('b');
  });
});
