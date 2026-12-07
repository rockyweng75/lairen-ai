import type { PetCareEffect, PetCareKind, PetHabit } from '@home/shared';
import type { PetStageCmd } from './stage';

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
