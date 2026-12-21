import { describe, expect, it } from 'vitest';
import { PET_PART_OPTIONS, PET_PERSONAS, PET_PERSONA_FAVORITES, PET_PERSONA_IDLE, PET_PERSONA_MOTIONS, PET_PROPS, petCloseMember, petPersona, petPersonaInfo, petPersonaLikeAcc, petPersonaLikeProp, petPersonaLovesAcc } from '../src';

describe('issue 201 個性', () => {
  it('同一隻永遠同一個個性；各種個性分布大致平均', () => {
    expect(petPersona('m-123')).toBe(petPersona('m-123'));
    const n: Record<string, number> = {};
    for (let i = 0; i < 2000; i++) { const p = petPersona(`member-${i}-${(i * 7919).toString(36)}`); n[p] = (n[p] ?? 0) + 1; }
    expect(Object.keys(n).sort()).toEqual(PET_PERSONAS.map((x) => x[0]).sort());
    for (const v of Object.values(n)) expect(v).toBeGreaterThan(2000 / PET_PERSONAS.length * 0.7);
  });
  it('每種個性都有名稱、描述與待機動作', () => {
    for (const [p] of PET_PERSONAS) { expect(petPersonaInfo(p)[1].length).toBeGreaterThan(0); expect(PET_PERSONA_IDLE[p].length).toBeGreaterThan(0); }
  });
});

describe('八種個性：動作細節與喜愛的項目', () => {
  it('共 8 種，名稱不重複', () => {
    expect(PET_PERSONAS).toHaveLength(8);
    expect(new Set(PET_PERSONAS.map((x) => x[1])).size).toBe(8);
  });
  it('擴充前就有的寵物：約 5/8 維持原本的個性（前 5 種）', () => {
    const old = (id: string) => { let h = 2166136261; for (const ch of id) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return PET_PERSONAS[h % 5][0]; };
    let same = 0;
    for (let i = 0; i < 2000; i++) { const id = `m-${i}`; if (petPersona(id) === old(id)) same++; }
    expect(same / 2000).toBeGreaterThan(0.55);
    expect(same / 2000).toBeLessThan(0.7);
  });
  it('每種個性有 4 個動作，每個都有動作細節；動作組合各不相同', () => {
    const sigs = new Set<string>();
    for (const [p] of PET_PERSONAS) {
      const m = PET_PERSONA_MOTIONS[p];
      expect(m.length).toBe(4);
      for (const x of m) { expect(x[1].length).toBeGreaterThan(0); expect(x[2]).toBeGreaterThan(0); expect(x[3]).toMatch(/^（.+）$/); }
      expect(PET_PERSONA_IDLE[p]).toEqual(m.map((x) => x[0]));
      sigs.add([...PET_PERSONA_IDLE[p]].sort().join(','));
    }
    expect(sigs.size).toBe(8);
    // 動作細節台詞不重複
    const lines = PET_PERSONAS.flatMap(([p]) => PET_PERSONA_MOTIONS[p].map((x) => x[3]));
    expect(new Set(lines).size).toBe(lines.length);
  });
  it('喜愛的配件與擺設都是存在的選項，且每種個性的最愛配件不同', () => {
    const accs = new Set<string>(PET_PART_OPTIONS.acc.map((o) => o[0]));
    const props = new Set<string>(PET_PROPS.map((o) => o[0]));
    const all: string[] = [];
    for (const [p] of PET_PERSONAS) {
      const f = PET_PERSONA_FAVORITES[p];
      expect(f.acc.length).toBeGreaterThanOrEqual(5);
      expect(f.props.length).toBeGreaterThanOrEqual(3);
      for (const a of f.acc) expect(accs.has(a), a).toBe(true);
      for (const x of f.props) expect(props.has(x), x).toBe(true);
      all.push(...f.acc);
    }
    expect(new Set(all).size).toBe(all.length);
  });
  it('戴上最愛的配件、走向最愛的擺設時，依個性說不同的話', () => {
    expect(petPersonaLovesAcc('greedy', 'pudding')).toBe(true);
    expect(petPersonaLovesAcc('greedy', 'crown')).toBe(false);
    const a = new Set(PET_PERSONAS.map(([p]) => petPersonaLikeAcc(p, '布丁帽')));
    const b = new Set(PET_PERSONAS.map(([p]) => petPersonaLikeProp(p, '沙發')));
    expect(a.size).toBe(8);
    expect(b.size).toBe(8);
    for (const x of a) expect(x).toContain('布丁帽');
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
