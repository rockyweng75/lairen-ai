import { useEffect, useState } from 'react';
import { onBillCalendar } from '../data/bills';
import { loadBillCalendar, refreshBillCalendar } from '../data/billCalendar';

/** 辦公日曆（假日順延）讀到或更新時加一，讓計算重跑；refresh＝打開固定支出頁時試著抓新年度 */
export function useBillCalendarTick(refresh = false): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const off = onBillCalendar(() => setTick((n) => n + 1));
    void (refresh ? refreshBillCalendar() : loadBillCalendar());
    return off;
  }, [refresh]);
  return tick;
}
