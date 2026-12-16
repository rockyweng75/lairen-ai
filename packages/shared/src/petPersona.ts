/**
 * 寵物的個性與親近的家人（issue 201）：全部由資料推算、不存，所有裝置一致。
 * 個性只影響待機動作的比例，不影響照顧效果與生理需求（避免規則不公平）。純函式。
 */
import type { PetCare } from './petVitals';

export type PetPersona = 'clingy' | 'independent' | 'greedy' | 'active' | 'sleepy';
/** [個性, 名稱, 一句描述（只描述樣子）] */
export const PET_PERSONAS: ReadonlyArray<readonly [PetPersona, string, string]> = [
  ['clingy', '黏人', '常常湊過來討摸，看到人就搖尾巴'],
  ['independent', '獨立', '喜歡自己到處逛、理理毛'],
  ['greedy', '貪吃', '老是盯著飯碗，舔舔嘴巴'],
  ['active', '好動', '精力旺盛，跑跑跳跳停不下來'],
  ['sleepy', '愛睡', '動不動就打個盹、伸懶腰'],
];

/** 由寵物 id 推算（與最愛的食物用不同的雜湊，兩者不會綁在一起） */
export function petPersona(petId: string): PetPersona {
  let h = 2166136261;
  for (const ch of petId) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return PET_PERSONAS[h % PET_PERSONAS.length][0];
}
export const petPersonaInfo = (p: PetPersona) => PET_PERSONAS.find((x) => x[0] === p)!;

/** 個性的待機動作（舞台待機時多穿插這些；都是所有物種都能做的動作） */
export const PET_PERSONA_IDLE: Record<PetPersona, readonly string[]> = {
  clingy: ['wave', 'wag', 'wag', 'look'],
  independent: ['walk', 'walk', 'stretch', 'look'],
  greedy: ['lick', 'lick', 'rumble'],
  active: ['run', 'hop', 'dance', 'run'],
  sleepy: ['yawn', 'doze', 'stretch'],
};

export const PET_CLOSE_DAYS = 14;

/**
 * 親近的家人：近 14 天照顧最多次的成員；同樣多時取最近照顧的那位。沒有照顧紀錄時 null。
 */
export function petCloseMember(cares: ReadonlyArray<PetCare & { createdBy?: string | null }>, nowIso: string): string | null {
  const from = Date.parse(nowIso) - PET_CLOSE_DAYS * 86400000;
  const n = new Map<string, { c: number; last: string }>();
  for (const c of cares) {
    if (!c.createdBy || Date.parse(c.at) < from || c.at > nowIso) continue;
    const x = n.get(c.createdBy) ?? { c: 0, last: '' };
    n.set(c.createdBy, { c: x.c + 1, last: c.at > x.last ? c.at : x.last });
  }
  let best: string | null = null, bc = 0, bl = '';
  for (const [m, x] of n) if (x.c > bc || (x.c === bc && x.last > bl)) { best = m; bc = x.c; bl = x.last; }
  return best;
}
