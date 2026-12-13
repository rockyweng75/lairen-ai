import { describe, expect, it } from 'vitest';
import { PET_STAGE_K, petEvolveShape } from '../src/petArt';

describe('進化動畫 petEvolveShape', () => {
  const R = PET_STAGE_K[2] / PET_STAGE_K[1];
  const ps = Array.from({ length: 401 }, (_, i) => i / 400);

  it('開始與結束不發光、大小回到 1', () => {
    for (const p of [0, 1]) { const E = petEvolveShape(p, R); expect(E.glow).toBe(0); expect(E.s).toBe(1); expect(Math.abs(E.y)).toBeLessThan(1e-9); }
  });

  it('換外型那一刻（0.5）全身發白', () => {
    expect(petEvolveShape(0.5, R).glow).toBeCloseTo(1, 5);
    expect(petEvolveShape(0.49, R).glow).toBeCloseTo(1, 5);
  });

  it('換外型前在舊、新大小之間閃（1 或 R）；換外型後以新外型為準（1 或 1/R）', () => {
    const before = new Set(ps.filter((p) => p >= 0.15 && p < 0.5).map((p) => petEvolveShape(p, R).s));
    expect([...before].sort()).toEqual([1, R].sort());
    const after = new Set(ps.filter((p) => p >= 0.5 && p < 0.62).map((p) => petEvolveShape(p, R).s));
    for (const s of after) expect([1, 1 / R]).toContain(s);
    for (const p of ps.filter((x) => x >= 0.62)) expect(petEvolveShape(p, R).s).toBe(1);
  });

  it('越閃越快：後半段換大小的次數比前半段多', () => {
    const flips = (a: number, b: number) => { let n = 0, prev = petEvolveShape(a, R).s; for (const p of ps.filter((x) => x > a && x < b)) { const s = petEvolveShape(p, R).s; if (s !== prev) n++; prev = s; } return n; };
    expect(flips(0.385, 0.5)).toBeGreaterThan(flips(0.15, 0.27));
  });

  it('發光量在 0～1、只會往上浮', () => {
    for (const p of ps) { const E = petEvolveShape(p, R); expect(E.glow).toBeGreaterThanOrEqual(0); expect(E.glow).toBeLessThanOrEqual(1); expect(E.y).toBeLessThanOrEqual(1e-9); }
  });
});
