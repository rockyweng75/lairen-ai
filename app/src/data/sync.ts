import type { SyncResponse } from '@home/shared';

/**
 * 同步快取：依實體與 id 存放最新版本；GET /sync 的結果以 id upsert（含軟刪除）。
 * 樂觀更新的資料帶 _op（待送佇列的 id），送出成功或失敗後移除，改以伺服器版本為準。
 */
export type Row = SyncResponse["changes"][string][number] & { _op?: string; __new?: boolean };
export type SyncState = { cursor: string | null; entities: Record<string, Record<string, Row>> };

export const emptySync: SyncState = { cursor: null, entities: {} };

export function applySync(state: SyncState, res: SyncResponse): SyncState {
  const entities = { ...state.entities };
  for (const [entity, rows] of Object.entries(res.changes)) {
    if (!rows.length) continue;
    const table = { ...(entities[entity] ?? {}) };
    for (const row of rows) {
      const prev = table[row.id];
      if (!prev || prev._op || prev.updatedAt <= row.updatedAt) table[row.id] = row;
    }
    entities[entity] = table;
  }
  return { cursor: res.cursor, entities };
}

/** 寫入（或覆蓋）本機資料列 */
export function upsertRows(state: SyncState, entity: string, rows: Row[]): SyncState {
  const table = { ...(state.entities[entity] ?? {}) };
  for (const r of rows) table[r.id] = { ...(table[r.id] ?? {}), ...r };
  return { ...state, entities: { ...state.entities, [entity]: table } };
}

/** 移除某次樂觀更新產生的新資料列；對既有資料的修改由下一次同步覆蓋 */
export function dropOptimistic(state: SyncState, op: string): SyncState {
  const entities: SyncState['entities'] = {};
  for (const [entity, table] of Object.entries(state.entities)) {
    const next: Record<string, Row> = {};
    for (const [id, row] of Object.entries(table)) if (row._op !== op || !row.__new) next[id] = row._op === op ? { ...row, _op: undefined } : row;
    entities[entity] = next;
  }
  return { ...state, entities };
}

/** 取出未刪除的資料 */
export function liveRows<T = Row>(state: SyncState, entity: string): T[] {
  return Object.values(state.entities[entity] ?? {}).filter((r) => !r.isDeleted) as T[];
}

export function getRow<T = Row>(state: SyncState, entity: string, id: string | null | undefined): T | undefined {
  if (!id) return undefined;
  const r = state.entities[entity]?.[id];
  return r && !r.isDeleted ? (r as T) : undefined;
}
