import { addDays, todayTaipei } from '@home/shared';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

/**
 * 會換日的「今天」（台北日期）：畫面常駐（分頁不會重新建立）時，
 * App 回到前景或跨過台北午夜都會更新，避免週五打開、週日回來還停在週五。
 */

/** 距離下一個台北午夜的毫秒數（多留 0.5 秒，確保已換日） */
export function msUntilNextTaipeiDay(nowMs: number): number {
  const today = todayTaipei(new Date(nowMs));
  const next = Date.parse(`${addDays(today, 1)}T00:00:00+08:00`);
  return Math.max(1000, next - nowMs + 500);
}

/** 換日時：原本停在舊的今天（或本月）的值跟著移到新的今天；使用者自己選的其他日期不動 */
export function followToday(value: string, prevToday: string, nextToday: string): string {
  if (value === prevToday) return nextToday;
  if (value.length === 7 && value === prevToday.slice(0, 7)) return nextToday.slice(0, 7);
  return value;
}

export function useToday(): string {
  const [today, setToday] = useState(() => todayTaipei());
  useEffect(() => {
    const check = () => setToday(todayTaipei());
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { check(); schedule(); }, msUntilNextTaipeiDay(Date.now()));
    };
    schedule();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') { check(); schedule(); } });
    return () => { if (timer) clearTimeout(timer); sub.remove(); };
  }, []);
  return today;
}

/** 讓狀態（選取日、顯示的月份）跟著換日：值停在舊的今天／本月時才移動 */
export function useFollowToday(today: string, value: string, setValue: (v: string) => void): void {
  const prev = useRef(today);
  useEffect(() => {
    if (prev.current === today) return;
    const next = followToday(value, prev.current, today);
    prev.current = today;
    if (next !== value) setValue(next);
  }, [today]); // eslint-disable-line react-hooks/exhaustive-deps
}
