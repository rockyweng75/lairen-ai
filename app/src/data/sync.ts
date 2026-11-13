import type { SyncResponse } from '@home/shared';

/** 同步快取：依實體與 id 存放最新版本；GET /sync 的結果以 id upsert（含軟刪除）。M1 起改存 SQLite。 */
export type Row = SyncResponse['changes'][string][number];
export type SyncState = { cursor: string | null; entities: Record<string, Record<string, Row>> };

export const emptySync: SyncState = { cursor: null, entities: {} };

export function applySync(state: SyncState, res: SyncResponse): SyncState {
  const entities = { ...state.entities };
  for (const [entity, rows] of Object.entries(res.changes)) {
    if (!rows.length) continue;
    const table = { ...(entities[entity] ?? {}) };
    for (const row of rows) {
      const prev = table[row.id];
      if (!prev || prev.updatedAt <= row.updatedAt) table[row.id] = row;
    }
    entities[entity] = table;
  }
  return { cursor: res.cursor, entities };
}

/** 取出未刪除的資料 */
export function liveRows<T = Row>(state: SyncState, entity: string): T[] {
  return Object.values(state.entities[entity] ?? {}).filter((r) => !r.isDeleted) as T[];
}
