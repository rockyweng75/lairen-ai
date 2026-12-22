/**
 * 本機優先同步核心（docs/sync-design.md）
 * - 寫入一律記成變更紀錄（Op），畫面資料由 Op 套用而來
 * - 欄位層級「後寫者勝」（依 HLC），套用順序不影響結果（可交換、冪等）
 * - 版本向量 { device: 最後 seq } 用來交換對方缺少的紀錄
 */

export type OpKind = 'create' | 'patch' | 'delete' | 'restore';

export interface Op {
  id: string;
  device: string;
  seq: number;
  hlc: string;
  author: string;
  entity: string;
  entityId: string;
  kind: OpKind;
  fields?: Record<string, unknown>;
}

export type OpDraft = Pick<Op, 'entity' | 'entityId' | 'kind' | 'fields'>;

// ── 混合邏輯時鐘（HLC） ───────────────────────────────
// 格式：13 位毫秒-4 位計數-裝置 id，字串排序即先後順序

export interface HlcParts { ms: number; counter: number; device: string }

export function formatHlc(p: HlcParts): string {
  return `${String(p.ms).padStart(13, '0')}-${String(p.counter).padStart(4, '0')}-${p.device}`;
}

export function parseHlc(s: string): HlcParts {
  const [ms, counter, ...rest] = s.split('-');
  return { ms: Number(ms), counter: Number(counter), device: rest.join('-') };
}

export class HlcClock {
  private last: HlcParts;
  constructor(private readonly device: string, last?: string, private readonly now: () => number = Date.now) {
    this.last = last ? parseHlc(last) : { ms: 0, counter: 0, device };
  }
  /** 產生本機新事件的時間戳 */
  tick(): string {
    const wall = this.now();
    this.last = wall > this.last.ms ? { ms: wall, counter: 0, device: this.device } : { ms: this.last.ms, counter: this.last.counter + 1, device: this.device };
    return formatHlc(this.last);
  }
  /** 收到其他裝置的紀錄時推進時鐘，確保之後的本機事件排在其後 */
  receive(remote: string) {
    const r = parseHlc(remote);
    const wall = this.now();
    const ms = Math.max(wall, this.last.ms, r.ms);
    const counter = ms === this.last.ms && ms === r.ms ? Math.max(this.last.counter, r.counter) + 1 : ms === this.last.ms ? this.last.counter + 1 : ms === r.ms ? r.counter + 1 : 0;
    this.last = { ms, counter, device: this.device };
  }
  get value() {
    return formatHlc(this.last);
  }
}

export function hlcToIso(hlc: string): string {
  return new Date(parseHlc(hlc).ms).toISOString();
}

// ── 套用（物化） ───────────────────────────────────

export type Row = Record<string, unknown> & { id: string; isDeleted: boolean; createdAt: string; updatedAt: string; createdBy: string | null };

export interface Materialized {
  entities: Record<string, Record<string, Row>>;
  /** 每個欄位最後寫入的 HLC */
  clocks: Record<string, Record<string, Record<string, string>>>;
  /** 版本向量 */
  vector: Record<string, number>;
  /** 已套用的最大 HLC */
  maxHlc: string;
}

export const emptyMaterialized = (): Materialized => ({ entities: {}, clocks: {}, vector: {}, maxHlc: '' });

const META = new Set(['id', 'createdAt', 'createdBy', 'updatedAt']);
/** 會改到物件原型的鍵：其他裝置或中繼送來的紀錄可能被竄改，這些鍵一律不寫入（CodeQL js/prototype-polluting-assignment） */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const isUnsafeKey = (k: unknown): boolean => typeof k !== 'string' || UNSAFE_KEYS.has(k);

/** 套用一筆 Op（就地修改並回傳；重複套用無副作用） */
export function applyOp(m: Materialized, op: Op): Materialized {
  const { entity, entityId } = op;
  if (isUnsafeKey(op.device) || entity === '__proto__' || entity === 'constructor' || entity === 'prototype' || entityId === '__proto__' || entityId === 'constructor' || entityId === 'prototype') return m;
  const table = (m.entities[entity] ??= {});
  const clocks = ((m.clocks[entity] ??= {})[entityId] ??= {});
  const iso = hlcToIso(op.hlc);
  let row = table[entityId];
  if (!row) {
    row = { id: entityId, isDeleted: false, createdAt: iso, updatedAt: iso, createdBy: op.author };
    clocks.isDeleted ??= '';
    table[entityId] = row;
  }
  if (op.kind === 'create' && (!clocks.__created || op.hlc < clocks.__created)) {
    clocks.__created = op.hlc;
    row.createdAt = iso;
    row.createdBy = op.author;
  }
  const set = (field: string, value: unknown) => {
    if (META.has(field) || field === '__proto__' || field === 'constructor' || field === 'prototype') return;
    const prev = clocks[field];
    // 同一 HLC 不可能來自不同事件；>= 讓重複套用保持冪等
    if (!prev || op.hlc >= prev) {
      clocks[field] = op.hlc;
      row![field] = value;
    }
  };
  if (op.kind === 'create' || op.kind === 'patch') {
    for (const [k, v] of Object.entries(op.fields ?? {})) set(k, v);
    if (op.kind === 'create') set('isDeleted', false);
  } else if (op.kind === 'delete') set('isDeleted', true);
  else if (op.kind === 'restore') set('isDeleted', false);
  if (iso > row.updatedAt) row.updatedAt = iso;
  if ((m.vector[op.device] ?? 0) < op.seq) m.vector[op.device] = op.seq;
  if (op.hlc > m.maxHlc) m.maxHlc = op.hlc;
  return m;
}

export function materialize(ops: Iterable<Op>, base: Materialized = emptyMaterialized()): Materialized {
  for (const op of ops) applyOp(base, op);
  return base;
}

/** 對方缺少的紀錄（依版本向量） */
export function opsMissing(ops: Op[], theirs: Record<string, number>): Op[] {
  return ops.filter((o) => o.seq > (theirs[o.device] ?? 0)).sort((a, b) => (a.device === b.device ? a.seq - b.seq : a.hlc < b.hlc ? -1 : 1));
}

/** 某裝置的紀錄是否連續（避免中間缺號時誤判已同步） */
export function contiguousVector(ops: Op[]): Record<string, number> {
  const byDevice = new Map<string, number[]>();
  for (const o of ops) (byDevice.get(o.device) ?? byDevice.set(o.device, []).get(o.device)!).push(o.seq);
  const out: Record<string, number> = {};
  for (const [d, seqs] of byDevice) {
    seqs.sort((a, b) => a - b);
    let n = 0;
    for (const s of seqs) {
      if (s === n + 1) n = s;
      else if (s > n + 1) break;
    }
    out[d] = n;
  }
  return out;
}
