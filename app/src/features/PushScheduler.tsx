import { planDeliveries, todayTaipei, upcomingPushes } from '@home/shared';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { myNotifications, myUpcomingReminders, prefsOf } from '../data/notifications';
import { onPushOpen, pushSupported, schedulePushes } from '../data/notifyPush';
import { persist } from '../data/persist';
import { useSession } from '../data/session';

type Sent = Record<string, number>;

/**
 * 依通知與個人偏好排定本機推播。已排定且時間已過的視為已送出，之後不重送；
 * 資料或規則改變時 2 秒後重排（全部取消後重排：完成、刪除、延後的待辦不會再推）。
 * 家庭計劃提醒與車輛預約另外預排未來 14 天內的（App 關著也會準時送），只排給這台裝置的成員。
 * 點推播依每則的網址開畫面（待辦開待辦、預約開調配），沒有網址開通知中心。
 */
export function PushScheduler() {
  const { sync, me, household } = useSession();
  const router = useRouter();
  useEffect(() => onPushOpen((url) => router.push((url ?? '/notifications') as never)), [router]);
  useEffect(() => {
    if (!pushSupported || !me || !household) return;
    const id = setTimeout(async () => {
      const key = `notify.sent.${household.id}.${me.id}`;
      const sent = (await persist.read<Sent>(key)) ?? {};
      const now = Date.now();
      const delivered = new Set(Object.entries(sent).filter(([, at]) => at <= now).map(([k]) => k));
      const d = new Date(now);
      const list = myNotifications(sync, me, todayTaipei(d), d.toISOString());
      const { delivery, settings } = prefsOf(sync, me.id);
      const current = planDeliveries(list, delivery, settings, now, delivered);
      const taken = new Set([...delivered, ...list.map((n) => n.key)]);
      const plan = [...current, ...upcomingPushes(myUpcomingReminders(sync, me, now), delivery, settings, now, taken)].sort((a, b) => a.at - b.at);
      await schedulePushes(plan);
      // 只記已送出且通知還在的（還沒到的預排推播下次重算，不先記成已送出）
      const next: Sent = Object.fromEntries(Object.entries(sent).filter(([k, at]) => at <= now && list.some((n) => n.key === k)));
      for (const p of plan) for (const k of p.keys) next[k] = p.at;
      await persist.write(key, next);
    }, 2000);
    return () => clearTimeout(id);
  }, [sync, me, household]);
  return null;
}
