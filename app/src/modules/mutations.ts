import { coreMutations } from '../data/coreMutations';
import { inventoryMutations } from './inventory/mutations';
import { ledgerMutations } from './ledger/mutations';
import { petMutations } from './pet/mutations';
import { plansMutations } from './plans/mutations';
import { vehicleMutations } from './vehicle/mutations';
import { sampleMutations } from './sample/mutations';
// new-module: import（腳手架在這行之前插入，請保留）

/**
 * 寫入彙整（issue 250）：畫面一律用 `mutations.xxx`（data/mutations.ts 轉出這裡），不用管寫入在哪個模組。
 * 新增模組時在 PARTS 加上模組的 mutations 物件，並在 AllMutations 加上型別；方法名稱不可重複（測試檢查）。
 * 用 Proxy 延後查找：模組之間互相引用時，不會因為載入順序拿到還沒建立好的物件。
 */
const PARTS = () => [coreMutations, inventoryMutations, ledgerMutations, plansMutations, vehicleMutations, petMutations, sampleMutations/* new-module: parts */] as const;

export type AllMutations = typeof coreMutations & typeof inventoryMutations & typeof ledgerMutations & typeof plansMutations & typeof vehicleMutations & typeof petMutations & typeof sampleMutations/* new-module: type */;

export const mutations = new Proxy({} as AllMutations, {
  get(_t, key) {
    for (const p of PARTS()) if (typeof key === 'string' && key in p) return (p as Record<string, unknown>)[key];
    return undefined;
  },
  has(_t, key) {
    return PARTS().some((p) => key in p);
  },
  ownKeys() {
    return [...new Set(PARTS().flatMap((p) => Object.keys(p)))];
  },
  getOwnPropertyDescriptor(_t, key) {
    for (const p of PARTS()) if (key in p) return { configurable: true, enumerable: true, value: (p as Record<string | symbol, unknown>)[key] };
    return undefined;
  },
});

/** 方法名稱重複的清單（測試用） */
export function duplicateMutationNames(): string[] {
  const seen = new Set<string>();
  const dup: string[] = [];
  for (const p of PARTS()) for (const k of Object.keys(p)) (seen.has(k) ? dup.push(k) : seen.add(k));
  return dup;
}
