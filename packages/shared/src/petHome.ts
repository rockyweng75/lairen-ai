/**
 * 寵物的家：季節、室內／戶外兩個空間，以及寵物自己決定待在哪裡。純函式，所有裝置推算結果一致。
 *
 * - 季節「依現在月份」：台北時間 3–5 月春、6–8 月夏、9–11 月秋、12–2 月冬
 * - 待在哪（stay＝自己決定）：睡覺、夜晚、下雨、雷雨、下雪、太熱、太冷時進屋；
 *   其他時候每 90 分鐘依個性決定一次（好動、獨立愛往外跑；黏人、害羞、愛睡愛待在屋裡）
 * - 只影響舞台畫在哪個空間與待機台詞，不寫照顧紀錄、不影響生理需求
 */
import type { PetScene, PetStay } from './pet';
import type { PetTime } from './petArt';
import { petPersona, type PetPersona } from './petPersona';
import type { PetClimate, PetSky } from './petWeather';

export type PetSpace = 'in' | 'out';

/**
 * 某個空間畫得出來的場景：室內＝房間（地板、擺設、位置取 room，遠景用 window）；戶外＝原本的場景。
 * 時段、季節、天氣兩邊共用（室內的天氣只出現在窗外）。
 */
export function petSpaceScene(scene: PetScene, space: PetSpace): PetScene {
  if (space === 'out' || !scene.room) return scene;
  const { room } = scene;
  const { layout: _drop, ...rest } = scene;
  return { ...rest, far: 'window', ground: room.ground, props: room.props, ...(room.layout ? { layout: room.layout } : {}) };
}

/** 晴朗時想出去的機率（每 90 分鐘重新決定一次） */
export const PET_OUT_CHANCE: Record<PetPersona, number> = {
  active: 0.75, independent: 0.65, curious: 0.6, showoff: 0.55, greedy: 0.45, clingy: 0.35, shy: 0.3, sleepy: 0.3,
};
export const PET_STAY_SLOT_MIN = 90;

export type PetStayWhy = 'fixed' | 'sleep' | 'night' | 'rain' | 'storm' | 'snow' | 'hot' | 'cold' | 'play' | 'rest';
export interface PetStayInput {
  petId: string;
  stay: PetStay | undefined;
  /** 已換成實際的天氣（resolvePetScene 之後） */
  sky: PetSky;
  climate: PetClimate;
  time: PetTime;
  /** 作息正在睡（勿擾時段）或被哄睡 */
  sleeping?: boolean;
  nowMs: number;
}

/** 寵物現在待在哪裡、為什麼 */
export function petStayNow(o: PetStayInput): { space: PetSpace; why: PetStayWhy } {
  if (o.stay === 'in' || o.stay === 'out') return { space: o.stay, why: 'fixed' };
  if (o.sleeping) return { space: 'in', why: 'sleep' };
  if (o.time === 'night') return { space: 'in', why: 'night' };
  if (o.sky === 'storm' || o.sky === 'rain' || o.sky === 'snow') return { space: 'in', why: o.sky };
  if (o.climate) return { space: 'in', why: o.climate };
  const slot = Math.floor(o.nowMs / (PET_STAY_SLOT_MIN * 60000));
  let h = 2166136261;
  for (const ch of `stay:${o.petId}:${slot}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const u = (Math.imul(h ^ (h >>> 16), 2246822519) >>> 0) / 4294967296;
  return u < PET_OUT_CHANCE[petPersona(o.petId)] ? { space: 'out', why: 'play' } : { space: 'in', why: 'rest' };
}

/** 換空間時說的話（只描述樣子） */
export const PET_STAY_LINES: Record<PetStayWhy, Record<PetSpace, string>> = {
  fixed: { in: '（回到屋裡）', out: '（跑到外面）' },
  sleep: { in: '（回屋裡準備睡覺）', out: '（跑到外面）' },
  night: { in: '天黑了，回家囉', out: '（跑到外面）' },
  rain: { in: '下雨了，快躲進屋裡', out: '（跑到外面）' },
  storm: { in: '打雷了！趕快跑回屋裡', out: '（跑到外面）' },
  snow: { in: '好冷，回屋裡取暖', out: '（跑到外面）' },
  hot: { in: '好熱，回屋裡吹涼', out: '（跑到外面）' },
  cold: { in: '好冷，回屋裡取暖', out: '（跑到外面）' },
  play: { in: '（回到屋裡）', out: '天氣不錯，出去玩！' },
  rest: { in: '（回屋裡休息一下）', out: '（跑到外面）' },
};

/** 舞台目前顯示哪裡：哪隻寵物、在誰家（'home'＝自己家，否則是朋友寵物 id）、室內或戶外 */
export interface PetStagePlace { pet: string; where: string; space: PetSpace }

/**
 * 舞台要不要播走出去、走進來，以及寵物說的話：
 * 同一隻寵物換了家（去朋友家、回家）或換了室內戶外才播；第一次或換看別隻寵物直接換、不播。
 */
export function petStageMove(prev: PetStagePlace | null, next: PetStagePlace, why: PetStayWhy, friendName?: string): string | null {
  if (!prev || prev.pet !== next.pet) return null;
  if (prev.where !== next.where) return next.where === 'home' ? '回家囉' : `去${friendName ?? '朋友'}家玩！`;
  if (prev.space !== next.space) return PET_STAY_LINES[why][next.space];
  return null;
}
