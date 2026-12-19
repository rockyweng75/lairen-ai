import { useEffect, useState } from 'react';
import { calendarSupported, readCalEvents, type ExternalEvent } from '../../../data/deviceCalendar';
import { loadCalMap, loadCalPrefs, onCalPrefs } from '../calendarSync';
import { useSession } from '../../../data/session';

/**
 * 在家庭計劃月曆顯示手機月曆的行程（#80 ④，選用）：只讀、不存進 App、不同步；
 * 不含 App 自己寫入的事件（避免重複）。網頁版沒有。
 */
export function useExternalEvents(from: string, to: string): ExternalEvent[] {
  const { household } = useSession();
  const [on, setOn] = useState(false);
  const [list, setList] = useState<ExternalEvent[]>([]);
  useEffect(() => {
    if (!calendarSupported) return;
    void loadCalPrefs().then((p) => setOn(p.showExternal));
    return onCalPrefs((p) => setOn(p.showExternal));
  }, []);
  useEffect(() => {
    if (!on || !household) { setList([]); return; }
    let alive = true;
    void (async () => {
      const mine = new Set(Object.values(await loadCalMap(household.id)).map((m) => m.eventId));
      const rows = await readCalEvents(from, to, mine).catch(() => []);
      if (alive) setList(rows);
    })();
    return () => { alive = false; };
  }, [on, household, from, to]);
  return list;
}
