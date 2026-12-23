/**
 * 擺設的取得途徑：除了等級解鎖，也可以用「小窩點數」提早兌換。
 * - 點數＝寵物累積的經驗值（做家事、散步得來）減掉兌換花掉的；兌換不會降低等級
 * - 價格＝解鎖等級 × 40（Lv.1 的擺設本來就能用，不用換）
 * - 兌換紀錄存在寵物的 owned（擺設 → 當時花的點數），跟著寵物同步；重新領養時清空
 * 純函式，所有裝置推算一致。
 */
import { PET_PROPS } from './pet';

export const PET_POINTS_PER_LEVEL = 40;
/** 擺設 → 兌換時花的點數 */
export type PetOwned = Partial<Record<string, number>>;

const levelOf = (p: string): number | null => PET_PROPS.find((o) => o[0] === p)?.[2] ?? null;

/** 兌換價格；Lv.1 或不存在的擺設回 null */
export function petPropPrice(p: string): number | null {
  const need = levelOf(p);
  return need != null && need > 1 ? need * PET_POINTS_PER_LEVEL : null;
}

/** 只留認得的擺設與合理的點數 */
export function normalizePetOwned(raw: unknown): PetOwned {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: PetOwned = {};
  for (const [k, v] of Object.entries(raw)) if (petPropPrice(k) != null && Number.isInteger(v) && (v as number) >= 0) out[k] = v as number;
  return out;
}

/** 剩下的點數 */
export function petPoints(expTotal: number, owned: PetOwned): number {
  const spent = Object.values(owned).reduce<number>((s, v) => s + (v ?? 0), 0);
  return Math.max(0, Math.floor(expTotal) - spent);
}

/** 能不能兌換；回傳錯誤訊息，可以時 null */
export function checkPetBuy(p: string, level: number, owned: PetOwned, points: number): string | null {
  const price = petPropPrice(p), name = PET_PROPS.find((o) => o[0] === p)?.[1];
  if (price == null || !name) return '這個擺設不能兌換';
  if (owned[p] != null) return `已經有「${name}」了`;
  if (level >= (levelOf(p) ?? 1)) return `「${name}」已經解鎖，不用兌換`;
  if (points < price) return `點數不夠（還差 ${price - points} 點）；一起做家事可以累積`;
  return null;
}
