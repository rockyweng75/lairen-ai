import { describe, expect, it } from 'vitest';
import { applyOp, contiguousVector, emptyMaterialized, formatHlc, HlcClock, materialize, opsMissing, type Op } from '../src';

let n = 0;
const op = (device: string, seq: number, ms: number, partial: Omit<Op, 'id' | 'device' | 'seq' | 'hlc' | 'author'>): Op => ({
  id: `op${++n}`, device, seq, hlc: formatHlc({ ms, counter: 0, device }), author: device, ...partial,
});

/** 鍵排序後的 JSON，用來比較內容 */
const canonical = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

function shuffle<T>(a: T[], seed: number): T[] {
  const r = [...a];
  let s = seed;
  for (let i = r.length - 1; i > 0; i--) {
    s = (s * 9301 + 49297) % 233280;
    const j = Math.floor((s / 233280) * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

describe('HLC', () => {
  it('同一毫秒內遞增、收到較新的遠端時間後排在其後', () => {
    let now = 1000;
    const c = new HlcClock('A', undefined, () => now);
    const a = c.tick();
    const b = c.tick();
    expect(b > a).toBe(true);
    c.receive(formatHlc({ ms: 5000, counter: 3, device: 'B' }));
    const d = c.tick();
    expect(d > formatHlc({ ms: 5000, counter: 3, device: 'B' })).toBe(true);
    now = 9000;
    expect(c.tick().startsWith('0000000009000-0000')).toBe(true);
  });
});

describe('合併', () => {
  const ops: Op[] = [
    op('A', 1, 100, { entity: 'item', entityId: 'x', kind: 'create', fields: { name: '衛生紙', baseUnit: '包', note: null } }),
    op('A', 2, 200, { entity: 'item', entityId: 'x', kind: 'patch', fields: { name: '衛生紙（大）' } }),
    op('B', 1, 150, { entity: 'item', entityId: 'x', kind: 'patch', fields: { note: '放儲藏室', name: '舊名' } }),
    op('B', 2, 300, { entity: 'item', entityId: 'x', kind: 'delete' }),
    op('A', 3, 400, { entity: 'item', entityId: 'x', kind: 'restore' }),
    op('A', 4, 120, { entity: 'transaction', entityId: 't1', kind: 'create', fields: { itemId: 'x', quantityBase: 10 } }),
    op('B', 3, 130, { entity: 'transaction', entityId: 't2', kind: 'create', fields: { itemId: 'x', quantityBase: -3 } }),
  ];

  it('欄位層級後寫者勝：不同欄位的修改都保留', () => {
    const m = materialize(ops);
    const x = m.entities.item.x;
    expect(x).toMatchObject({ name: '衛生紙（大）', note: '放儲藏室', baseUnit: '包', isDeleted: false });
    expect(Object.keys(m.entities.transaction)).toHaveLength(2);
    expect(m.vector).toEqual({ A: 4, B: 3 });
  });

  it('任意順序、重複套用結果都一樣', () => {
    const expected = canonical(materialize(ops).entities);
    for (let seed = 1; seed <= 30; seed++) {
      expect(canonical(materialize(shuffle([...ops, ...ops.slice(0, 3)], seed)).entities)).toBe(expected);
    }
  });

  it('刪除後的復原較晚則恢復；較早則維持刪除', () => {
    const m = emptyMaterialized();
    applyOp(m, op('A', 1, 100, { entity: 'location', entityId: 'l', kind: 'create', fields: { name: '客廳' } }));
    applyOp(m, op('B', 1, 300, { entity: 'location', entityId: 'l', kind: 'delete' }));
    applyOp(m, op('A', 2, 200, { entity: 'location', entityId: 'l', kind: 'restore' }));
    expect(m.entities.location.l.isDeleted).toBe(true);
  });

  it('依版本向量找出對方缺少的紀錄；缺號時向量停在缺口前', () => {
    expect(opsMissing(ops, { A: 2, B: 3 }).map((o) => `${o.device}${o.seq}`)).toEqual(['A3', 'A4']);
    const gap = ops.filter((o) => !(o.device === 'A' && o.seq === 2));
    expect(contiguousVector(gap)).toEqual({ A: 1, B: 3 });
  });
});
