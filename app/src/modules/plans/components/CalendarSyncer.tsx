import { useEffect, useState } from 'react';
import { DEFAULT_CAL_SYNC, type CalSyncPrefs } from '@home/shared';
import { calendarSupported } from '../../../data/deviceCalendar';
import { loadCalPrefs, onCalPrefs, runCalendarSync } from '../calendarSync';
import { useSession } from '../../../data/session';

/**
 * 同步到手機月曆（#80 ④）：開啟後，資料變動 3 秒後把差異寫入手機月曆（新增、修改、刪除）。
 * 只在這台手機、這位成員；網頁版不做事（改為匯出 .ics）。
 */
export function CalendarSyncer() {
  const { sync, me, household } = useSession();
  const [prefs, setPrefs] = useState<CalSyncPrefs>(DEFAULT_CAL_SYNC);
  useEffect(() => {
    if (!calendarSupported) return;
    void loadCalPrefs().then(setPrefs);
    return onCalPrefs(setPrefs);
  }, []);
  useEffect(() => {
    if (!calendarSupported || !prefs.enabled || !me || !household) return;
    const id = setTimeout(() => { void runCalendarSync(sync, me.id, household.id, prefs).catch(() => undefined); }, 3000);
    return () => clearTimeout(id);
  }, [sync, me, household, prefs]);
  return null;
}
