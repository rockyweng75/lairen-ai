import { EMPTY_PET_REACT_QUEUE, petReactOf, pushPetReact, type PetReactKind, type PetReactQueue } from '@home/shared';
import type { OpDraft } from '@home/shared';

/**
 * issue 199 寵物對家事的即時反應：這台裝置寫入時（session commit）記下反應，只存在記憶體、不同步、不寫變更紀錄。
 * 寵物頁開著時立刻播；沒開時最多累積 3 件，下次打開依序補播。今天頁卡片只聽即時事件（蹦一下）。
 */
export interface PetReactEvent { kind: PetReactKind; module: 'plans' | 'inventory' | 'vehicle' }

let queue: PetReactQueue = EMPTY_PET_REACT_QUEUE;
let modules: Partial<Record<PetReactKind, PetReactEvent['module']>> = {};
const listeners = new Set<(e: PetReactEvent) => void>();

/** session 寫入後呼叫 */
export function recordPetReact(ops: readonly OpDraft[], nowMs = Date.now()) {
  const r = petReactOf(ops);
  if (!r) return;
  const next = pushPetReact(queue, r.kind, nowMs);
  if (next === queue) return; // 同類 5 分鐘內只算一次
  queue = next;
  modules = { ...modules, [r.kind]: r.module };
  listeners.forEach((cb) => cb(r));
}

/** 寵物頁：取出累積的反應（取出後清空，節流時間保留） */
export function takePetReacts(): PetReactEvent[] {
  const items = queue.items.map((kind) => ({ kind, module: modules[kind] ?? 'inventory' }));
  queue = { ...queue, items: [] };
  return items;
}

/** 即時事件；回傳取消訂閱。consume＝收到就從累積裡拿掉（寵物頁當下播過，不用補播） */
export function onPetReact(cb: (e: PetReactEvent) => void, consume = false) {
  const fn = (e: PetReactEvent) => { if (consume) queue = { ...queue, items: queue.items.slice(0, -1) }; cb(e); };
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** 測試用 */
export function resetPetReacts() { queue = EMPTY_PET_REACT_QUEUE; modules = {}; listeners.clear(); }
