import { planDeliveries, todayTaipei } from '@home/shared';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { myNotifications, prefsOf } from '../data/notifications';
import { onPushOpen, pushSupported, schedulePushes } from '../data/notifyPush';
import { persist } from '../data/persist';
import { useSession } from '../data/session';

type Sent = Record<string, number>;

/**
 * 依通知與個人偏好排定本機推播。已排定且時間已過的視為已送出，之後不重送；
 * 資料或規則改變時 2 秒後重排。
 */
export function PushScheduler() {
  const { sync, me, household } = useSession();
  const router = useRouter();
  useEffect(() => onPushOpen(() => router.push('/notifications')), [router]);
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
      const plan = planDeliveries(list, delivery, settings, now, delivered);
      await schedulePushes(plan);
      const next: Sent = Object.fromEntries(Object.entries(sent).filter(([k, at]) => at <= now && list.some((n) => n.key === k)));
      for (const p of plan) for (const k of p.keys) next[k] = p.at;
      await persist.write(key, next);
    }, 2000);
    return () => clearTimeout(id);
  }, [sync, me, household]);
  return null;
}
