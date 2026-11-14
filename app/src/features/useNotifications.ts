import { todayTaipei } from '@home/shared';
import { useEffect, useMemo, useState } from 'react';
import { myNotifications } from '../data/notifications';
import { useSession } from '../data/session';

/** 我目前的通知（資料變動即時重算；每分鐘重算一次讓「明天再提醒」到時出現） */
export function useNotifications() {
  const { sync, me } = useSession();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((x) => x + 1), 60000);
    return () => clearInterval(id);
  }, []);
  return useMemo(() => {
    if (!me) return [];
    const now = new Date();
    return myNotifications(sync, me, todayTaipei(now), now.toISOString());
  }, [sync, me, tick]); // eslint-disable-line react-hooks/exhaustive-deps
}
