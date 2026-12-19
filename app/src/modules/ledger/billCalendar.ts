import { cachedCalendar, officeCalendar, refreshCalendar, type OfficeCalendar } from '@home/shared';
import { billCalendar, setBillCalendar } from './bills';
import { lifeFetcher } from '../life/data';

/** 固定支出的假日順延（#81）：讀 lifeFetcher 的辦公日曆快取（#49），沒有資料時不順延並標示 */
export async function loadBillCalendar(nowMs = Date.now()): Promise<OfficeCalendar | null> {
  try {
    const list = await cachedCalendar(lifeFetcher, nowMs);
    setBillCalendar(list.length ? officeCalendar(list) : null);
  } catch {
    /* 沒有快取：不順延並標示 */
  }
  return billCalendar();
}

/** 固定支出頁打開時：辦公日曆一年最多試 2 次（同家庭計劃月曆），再讀快取 */
export async function refreshBillCalendar(nowMs = Date.now()): Promise<OfficeCalendar | null> {
  await refreshCalendar(lifeFetcher, nowMs).catch(() => undefined);
  return loadBillCalendar(nowMs);
}
