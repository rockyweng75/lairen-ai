import type { Row as OpRow } from '@home/shared';

/** 本機資料（由變更紀錄套用而來）。畫面只讀這份資料。 */
export type Row = OpRow;
export type SyncState = { entities: Record<string, Record<string, Row>> };

export const emptySync: SyncState = { entities: {} };

/** 取出未刪除的資料 */
export function liveRows<T = Row>(state: SyncState, entity: string): T[] {
  return Object.values(state.entities[entity] ?? {}).filter((r) => !r.isDeleted) as T[];
}

export function getRow<T = Row>(state: SyncState, entity: string, id: string | null | undefined): T | undefined {
  if (!id) return undefined;
  const r = state.entities[entity]?.[id];
  return r && !r.isDeleted ? (r as T) : undefined;
}
