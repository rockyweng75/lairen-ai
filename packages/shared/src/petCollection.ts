import { PET_HABIT_MOTIONS, PET_PART_OPTIONS, PET_PROPS, PET_SCENE_OPTIONS, type PetParts } from './pet';
import { PET_WEATHER_MOTIONS, type PetWeatherMood } from './petWeather';
import { petMilestoneOn, petMilestones } from './petVitals';

/**
 * 收集冊（issue 209）：動作、配件與背景、地點、紀念日。全部由現有資料推算，不另外儲存。
 * 沒拿到的顯示取得方式。
 */
export type PetCollectionTab = 'unlock' | 'places' | 'anniv' | 'motions';
export const PET_COLLECTION_TABS: ReadonlyArray<readonly [PetCollectionTab, string]> = [['unlock', '配件與背景'], ['places', '地點'], ['anniv', '紀念日'], ['motions', '動作']];
export interface PetCollectionItem { key: string; label: string; got: boolean; how: string }
export interface PetCollectionInput { habit: PetParts['habit']; level: number; adoptedAt: string | null | undefined; today: string; districts: number; bestDaySteps: number }

const WEATHER_HOW: Record<PetWeatherMood, string> = { rain: '下雨天在戶外', rainIn: '下雨天在室內', snow: '下雪天', hot: '天氣熱的時候', cold: '天氣冷的時候' };
const DAY = 86400000;
const plusDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** 下一個紀念日（最多往後找 400 天） */
export function petNextMilestone(adoptedAt: string | null | undefined, today: string): { label: string; days: number } | null {
  if (!adoptedAt) return null;
  for (let n = 1; n <= 400; n++) { const m = petMilestoneOn(adoptedAt, plusDays(today, n)); if (m) return { label: m.label, days: n }; }
  return null;
}

export function petCollection(x: PetCollectionInput): Record<PetCollectionTab, PetCollectionItem[]> {
  const lv = (key: string, label: string, need: number): PetCollectionItem => ({ key, label, got: x.level >= need, how: `Lv ${need} 解鎖` });
  const unlock = [
    ...PET_PART_OPTIONS.acc.filter((o) => o[2] > 1).map((o) => lv(`acc:${o[0]}`, o[1], o[2])),
    ...PET_PART_OPTIONS.extra.filter((o) => o[2] > 1).map((o) => lv(`extra:${o[0]}`, o[1], o[2])),
    ...PET_SCENE_OPTIONS.far.filter((o) => o[2] > 1).map((o) => lv(`far:${o[0]}`, o[1], o[2])),
    ...PET_PROPS.filter((o) => o[2] > 1).map((o) => lv(`prop:${o[0]}`, o[1], o[2])),
  ];
  const places: PetCollectionItem[] = [
    ...[5, 10, 20].map((n) => ({ key: `district${n}`, label: `走過 ${n} 個地方`, got: x.districts >= n, how: `帶出門「記下這裡」（目前 ${x.districts} 個）` })),
    { key: 'steps5000', label: '一天 5000 步', got: x.bestDaySteps >= 5000, how: '帶出門散步，一天走到 5000 步' },
  ];
  const past = petMilestones(x.adoptedAt, x.today).reverse().map((m) => ({ key: `anniv:${m.date}`, label: m.label, got: true, how: m.date }));
  const next = petNextMilestone(x.adoptedAt, x.today);
  const anniv = next ? [...past, { key: 'anniv:next', label: next.label, got: false, how: `再 ${next.days} 天` }] : past;
  const motions = [
    ...PET_HABIT_MOTIONS[x.habit].map((m) => ({ key: `habit:${m[0]}`, label: m[1], got: true, how: '平常就會做' })),
    ...(Object.keys(PET_WEATHER_MOTIONS) as PetWeatherMood[]).flatMap((w) => PET_WEATHER_MOTIONS[w].map((m) => ({ key: `wx:${m[0]}`, label: m[1], got: true, how: WEATHER_HOW[w] }))),
  ];
  return { unlock, places, anniv, motions };
}
