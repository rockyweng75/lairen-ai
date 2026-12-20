import type { PetBall, PetCareEffect, PetCareKind, PetFood, PetHabit } from '@home/shared';
import type { PetInteractKind, PetStageCmd } from './stage';

/** 不需要或做不到時的動作；過量時依動物表現不舒服（炸毛、夾尾、跺腳…）；寵物不說話，只用動作表達 */
const REFUSE: Partial<Record<PetCareKind, string>> = { sleep: 'look', ball: 'yawn' };
const UPSET: Partial<Record<PetHabit, string>> = { cat: 'puff', leopardcat: 'puff', dog: 'tuck', rabbit: 'thump' };


/** 照顧的效果 → 舞台要播的動作 */
export function careReaction(kind: PetCareKind, effect: PetCareEffect, habit: PetHabit, food: string, ball: string): PetStageCmd {
  if (kind === 'sleep') return effect === 'none' ? { type: 'motion', name: 'look' } : { type: 'sleep', on: true };
  if (effect === 'none') return { type: 'motion', name: REFUSE[kind] ?? 'look' };
  if (effect === 'overdo') return { type: 'motion', name: kind === 'feed' ? 'rumble' : kind === 'ball' ? 'yawn' : UPSET[habit] ?? 'shake' };
  return { type: 'interact', kind: kind as Exclude<PetCareKind, 'sleep'>, food, ball };
}

/** 按下互動時記下的照顧（完成時才寫入照顧紀錄；issue 156） */
export interface PendingCare { kind: PetCareKind; food?: PetFood; ball?: PetBall }

/** 按下互動：效果好就進入手指互動，等舞台送 interacted 才記；沒效果或過量直接播反應並立刻記 */
export function careStart(kind: PetCareKind, effect: PetCareEffect, habit: PetHabit, food: PetFood, ball: PetBall): { cmd: PetStageCmd; pending: PendingCare | null } {
  const cmd = careReaction(kind, effect, habit, food, ball);
  return { cmd, pending: cmd.type === 'interact' ? { kind, ...(kind === 'feed' ? { food } : {}), ...(kind === 'ball' ? { ball } : {}) } : null };
}

/**
 * 手指互動完成（舞台的 interacted）：要記哪一筆照顧。按鈕開始的用按下時記下的食物、球；
 * 直接在舞台上摸頭、搔癢（沒有按鈕）也算照顧，fromStage＝true 時完成後要依效果補播反應（沒效果、過量）。
 */
export function careDone(kind: PetInteractKind, pending: PendingCare | null): { care: PendingCare; fromStage: boolean } {
  if (pending && pending.kind === kind) return { care: pending, fromStage: false };
  return { care: { kind }, fromStage: true };
}
