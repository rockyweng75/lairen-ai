import { inQuiet, type NotifySettings } from './notifications';

/**
 * 寵物作息（issue 206）：家人的勿擾時段就是牠的睡覺時間；早上伸懶腰、中午打瞌睡。
 * 只影響舞台表現，不影響生理數值。台北時間。
 */
export type PetRoutine = 'quiet' | 'morning' | 'noon' | 'day';

export function petRoutine(nowMs: number, s: Pick<NotifySettings, 'quietFrom' | 'quietTo'> | null): PetRoutine {
  if (s && inQuiet(nowMs, s as NotifySettings)) return 'quiet';
  const h = new Date(nowMs + 8 * 3600000).getUTCHours();
  return h >= 6 && h < 9 ? 'morning' : h >= 12 && h < 14 ? 'noon' : 'day';
}
