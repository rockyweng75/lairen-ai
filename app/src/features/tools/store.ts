import { TIMER_MAX } from '@home/shared';
import { persist } from '../../data/persist';

/** 小工具的裝置資料（#65，不同步）：進行中的計時器、電費試算的使用時數與自訂電器 */
export interface RunningTimer { id: string; label: string; minutes: number; endsAt: number; /** 已排定時間到通知 */ notified: boolean }
export interface PowerPrefs {
  /** 每台設備（asset id）每天使用時數 */
  hours: Record<string, number>;
  /** 沒建成設備的電器 */
  extra: Array<{ id: string; name: string; watts: number; hoursPerDay: number }>;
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
  return { hours: v?.hours ?? {}, extra: Array.isArray(v?.extra) ? v!.extra : [] };
}
export const savePowerPrefs = (v: PowerPrefs) => persist.write(POWER, v).catch(() => {});
