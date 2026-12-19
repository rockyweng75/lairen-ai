import { todayTaipei } from '@home/shared';
import { useEffect, useMemo, useState } from 'react';
import { loanSources } from '../modules/inventory/circles';
import { myNotifications } from '../data/notifications';
import { useBillCalendarTick } from '../modules/ledger/components/useBillCalendar';
import { useSession } from '../data/session';
import { useCircles } from '../modules/inventory/components/circles/useCircles';

/** 我目前的通知（資料變動即時重算；每分鐘重算一次讓「明天再提醒」到時出現）；含親友圈借用（issue 112） */
export function useNotifications() {
  const { sync, me, openPrivate } = useSession();
  // #81 固定支出：辦公日曆快取讀到後重算（假日順延）
  const calTick = useBillCalendarTick();
  const { circles, cache } = useCircles();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((x) => x + 1), 60000);
    return () => clearInterval(id);
  }, []);
  return useMemo(() => {
    if (!me) return [];
    const now = new Date();
    return myNotifications(sync, me, todayTaipei(now), now.toISOString(), loanSources(sync, circles, cache), openPrivate);
  }, [sync, me, tick, circles, cache, openPrivate, calTick]); // eslint-disable-line react-hooks/exhaustive-deps
}
