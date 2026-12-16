/**
 * 寵物對家事的即時反應（issue 199）：比對這台裝置剛寫入的變更紀錄（只看 create），
 * 決定寵物要做的反應。只在這台裝置播放，不寫入任何資料、不影響經驗值與生理需求。純函式。
 */
import type { OpDraft } from './oplog';

/** todo＝完成待辦或行程；purchase＝採購入庫；discard＝丟棄（過期）；care＝保養維修 */
export type PetReactKind = 'todo' | 'purchase' | 'discard' | 'care';

/** 反應來自的模組（模組上鎖、還沒解鎖時不反應） */
export const PET_REACT_MODULE: Record<PetReactKind, 'plans' | 'inventory' | 'vehicle'> = { todo: 'plans', purchase: 'inventory', discard: 'inventory', care: 'inventory' };

/** 同類反應的節流（毫秒） */
export const PET_REACT_GAP_MS = 5 * 60000;
/** 寵物頁沒開時最多累積幾件，下次打開依序補播 */
export const PET_REACT_QUEUE_MAX = 3;

const ORDER: PetReactKind[] = ['todo', 'purchase', 'discard', 'care'];

/** 一次寫入（一個 Mutation）對應的反應；同一次寫入只取最重要的一個（待辦 > 採購 > 丟棄 > 保養） */
export function petReactOf(ops: readonly OpDraft[]): { kind: PetReactKind; module: 'plans' | 'inventory' | 'vehicle' } | null {
  const found = new Set<PetReactKind>();
  let vehicle = false;
  for (const o of ops) {
    if (o.kind !== 'create') continue;
    const f = (o.fields ?? {}) as Record<string, unknown>;
    if (o.entity === 'planCompletion') found.add('todo');
    else if (o.entity === 'purchase' && !f.ownerUserId) found.add('purchase');
    else if (o.entity === 'transaction' && f.type === 'Discard') found.add('discard');
    else if (o.entity === 'assetEvent' && (f.type === 'Maintenance' || f.type === 'ConsumableReplace' || f.type === 'Repair')) found.add('care');
    else if (o.entity === 'vehicleRecord' && f.type === 'Service') { found.add('care'); vehicle = true; }
  }
  const kind = ORDER.find((k) => found.has(k));
  if (!kind) return null;
  return { kind, module: kind === 'care' && vehicle && !ops.some((o) => o.entity === 'assetEvent') ? 'vehicle' : PET_REACT_MODULE[kind] };
}

export interface PetReactQueue { items: PetReactKind[]; last: Partial<Record<PetReactKind, number>> }
export const EMPTY_PET_REACT_QUEUE: PetReactQueue = { items: [], last: {} };

/** 加入一件反應：同類 5 分鐘內只算一次；最多留 3 件（丟掉最舊的） */
export function pushPetReact(q: PetReactQueue, kind: PetReactKind, nowMs: number): PetReactQueue {
  const t = q.last[kind];
  if (t != null && nowMs - t < PET_REACT_GAP_MS && nowMs >= t) return q;
  return { items: [...q.items, kind].slice(-PET_REACT_QUEUE_MAX), last: { ...q.last, [kind]: nowMs } };
}
