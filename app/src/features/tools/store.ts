import { TIMER_MAX, type DeviceCandidate } from '@home/shared';
import { persist } from '../../data/persist';

/** 小工具的裝置資料（#65，不同步）：進行中的計時器、新設備耗電評估的候選設備 */
export interface RunningTimer { id: string; label: string; minutes: number; endsAt: number; /** 已排定時間到通知 */ notified: boolean }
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
