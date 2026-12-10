import { DEFAULT_WHEEL_PREFS, TIMER_MAX, type DeviceCandidate, type WheelPrefs } from '@home/shared';
import { persist } from '../../data/persist';

/** 小工具的裝置資料（#65，不同步）：進行中的計時器、新設備耗電評估的候選設備 */
export interface RunningTimer { id: string; label: string; minutes: number; endsAt: number; /** 已排定時間到通知 */ notified: boolean; /** 洗衣、烘衣連到的設備（結束時可記一筆使用） */ assetId?: string | null }
export interface PowerPrefs {
  candidates: DeviceCandidate[];
}

const TIMERS = 'tools.timers';
const POWER = 'tools.power';

export async function loadTimers(): Promise<RunningTimer[]> {
  const v = await persist.read<RunningTimer[]>(TIMERS).catch(() => null);
  return Array.isArray(v) ? v.filter((x) => x && typeof x.endsAt === 'number').slice(0, TIMER_MAX) : [];
}
export const saveTimers = (v: RunningTimer[]) => persist.write(TIMERS, v.slice(0, TIMER_MAX)).catch(() => {});

export async function loadPowerPrefs(): Promise<PowerPrefs> {
  const v = await persist.read<Partial<PowerPrefs>>(POWER).catch(() => null);
  return {
    candidates: Array.isArray(v?.candidates) ? v!.candidates.filter((c) => c && typeof c.name === 'string') : [],
  };
}
export const savePowerPrefs = (v: PowerPrefs) => persist.write(POWER, v).catch(() => {});

// ── 晚餐轉盤（裝置資料：排除偏好、最近抽過）──
const DINNER = 'tools.dinner';
export type DinnerSource = 'builtin' | 'mine' | 'eatout';
export interface DinnerPrefs {
  prefs: WheelPrefs;
  sources: DinnerSource[];
  /** 最近抽中或煮過：{ 菜名, 日期 } */
  recent: Array<{ name: string; date: string }>;
}
export async function loadDinner(): Promise<DinnerPrefs> {
  const v = await persist.read<Partial<DinnerPrefs>>(DINNER).catch(() => null);
  const p = v?.prefs;
  return {
    prefs: { exclude: Array.isArray(p?.exclude) ? p!.exclude.filter((x) => typeof x === 'string') : [], vegetarian: !!p?.vegetarian, cats: Array.isArray(p?.cats) && p!.cats.length ? p!.cats : [...DEFAULT_WHEEL_PREFS.cats] },
    sources: Array.isArray(v?.sources) && v!.sources.length ? v!.sources : ['builtin', 'mine'],
    recent: Array.isArray(v?.recent) ? v!.recent.slice(-30) : [],
  };
}
export const saveDinner = (v: DinnerPrefs) => persist.write(DINNER, { ...v, recent: v.recent.slice(-30) }).catch(() => {});
