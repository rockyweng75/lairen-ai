import type { OpDraft } from '@home/shared';
import * as Crypto from 'expo-crypto';

/**
 * 寫入的共用零件（issue 249）：核心與各模組的 mutations 都用這裡組變更紀錄。
 * 寫入一律產生變更紀錄（OpDraft）；由 store 補上裝置、流水號、HLC 後套用並保存。
 * 驗證在 mutations 裡做（沒有伺服器可擋），失敗回傳中文訊息字串。
 * 刪除一律軟刪除（del／restore）；複合動作放在同一個 Mutation，create 帶同一個 operationId（withOperation）。
 */
export interface Mutation {
  label: string;
  ops: OpDraft[];
  /** 給畫面用（例如新建的 id） */
  ids?: Record<string, string>;
}

export const uuid = () => Crypto.randomUUID();
export const create = (entity: string, entityId: string, fields: Record<string, unknown>): OpDraft => ({ entity, entityId, kind: 'create', fields });
export const patch = (entity: string, entityId: string, fields: Record<string, unknown>): OpDraft => ({ entity, entityId, kind: 'patch', fields });
export const del = (entity: string, entityId: string): OpDraft => ({ entity, entityId, kind: 'delete' });
export const restore = (entity: string, entityId: string): OpDraft => ({ entity, entityId, kind: 'restore' });

/** 複合動作：每筆 create 補上同一個 operationId（復原時可一起處理） */
export function withOperation(ops: OpDraft[], operationId: string = uuid()): { ops: OpDraft[]; operationId: string } {
  return { ops: ops.map((o) => (o.kind === 'create' ? { ...o, fields: { ...o.fields, operationId } } : o)), operationId };
}
