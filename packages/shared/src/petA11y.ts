import type { PetCareEffect, PetCareKind, PetVitals } from './petVitals';

/**
 * 無障礙描述（issue 211）：螢幕閱讀器讀得出寵物的狀態與照顧後的反應。
 */
const LOW = 40;

/** 狀態一句話：「有點餓、想玩」；都還好時「心情很好」 */
export function petNeedsText(v: Pick<PetVitals, 'hunger' | 'clean' | 'energy' | 'fun' | 'health' | 'phase'> | null): string {
  if (!v) return '心情很好';
  if (v.phase === 'dead') return '已經離開了';
  if (v.phase === 'down') return '病倒了，需要照顧';
  const out: string[] = [];
  if (v.health < LOW) out.push('不太舒服');
  if (v.hunger < LOW) out.push('有點餓');
  if (v.clean < LOW) out.push('身上髒髒的');
  if (v.energy < LOW) out.push('想睡覺');
  if (v.fun < LOW) out.push('想玩');
  return out.length ? out.join('、') : '心情很好';
}

export const petStageLabel = (name: string, v: Parameters<typeof petNeedsText>[0]) => `${name}，${petNeedsText(v)}`;

const GOOD: Record<PetCareKind, string> = {
  feed: '開心地吃光了', bath: '洗得乾乾淨淨，抖了抖身體', sleep: '睡著了', ball: '開心地追著球跑',
  pat: '舒服地瞇起眼睛', tickle: '癢得扭來扭去', five: '和你擊掌',
};

/** 照顧後的反應（讀給螢幕閱讀器） */
export function petCareA11y(name: string, kind: PetCareKind, effect: PetCareEffect): string {
  if (effect === 'none') return `${name}現在不需要${kind === 'feed' ? '吃東西' : kind === 'sleep' ? '睡覺' : '這個'}`;
  if (effect === 'overdo') return `${name}有點受不了了，讓牠休息一下`;
  return `${name}${GOOD[kind]}${effect === 'weak' ? '（效果小一點）' : ''}`;
}

/** 開著螢幕閱讀器時，摸頭、搔癢等手勢改成按一下就完成：舞台改播這個動作 */
export const PET_A11Y_MOTION: Record<PetCareKind, string> = { feed: 'lick', bath: 'shake', sleep: 'yawn', ball: 'hop', pat: 'wag', tickle: 'spin', five: 'wave' };

/** 家事反應（issue 199）的文字 */
export function petReactA11y(name: string, kind: 'todo' | 'purchase' | 'discard' | 'care'): string {
  return { todo: `完成待辦，${name}開心地跳了起來`, purchase: `買東西回來了，${name}湊過去聞一聞`, discard: `${name}皺了皺鼻子`, care: `${name}歪著頭看`}[kind];
}
