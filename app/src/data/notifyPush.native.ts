import { redact, type PlannedPush } from '@home/shared';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { isMealAsk, type PushAnswer } from './pushAnswer';

export const pushSupported = true;
let ready: Promise<boolean> | null = null;

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: true }),
});

async function ensure(): Promise<boolean> {
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('reminders', { name: '提醒', importance: Notifications.AndroidImportance.DEFAULT });
  // #80 用餐提醒：推播內直接回答吃／不吃（不必打開 App）
  await Notifications.setNotificationCategoryAsync('meal', [
    { identifier: 'eat', buttonTitle: '吃', options: { opensAppToForeground: false } },
    { identifier: 'skip', buttonTitle: '不吃', options: { opensAppToForeground: false } },
  ]).catch(() => undefined);
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  if (!cur.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** 重新排定本機推播（全部取消後重排，規則或資料改變後下一次提醒即生效） */
export async function schedulePushes(list: PlannedPush[]): Promise<void> {
  if (!list.length) {
    await Notifications.cancelAllScheduledNotificationsAsync();
    return;
  }
  if (!(await (ready ??= ensure()))) return;
  await Notifications.cancelAllScheduledNotificationsAsync();
  const now = Date.now();
  for (const p of list.slice(0, 30)) {
    await Notifications.scheduleNotificationAsync({
      identifier: p.id,
      // #57：推播會出現在鎖定畫面，內容先遮蔽（金額、號碼、Email 等）
      content: { title: redact(p.title), body: redact(p.body), data: { url: p.url ?? '/notifications' }, ...(isMealAsk(p.id) ? { categoryIdentifier: 'meal' } : {}) },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(Math.max(p.at, now + 2000)), channelId: 'reminders' },
    });
  }
}

/** 點推播：依推播帶的網址開畫面（待辦、預約），沒有網址開通知中心 */
export function onPushOpen(cb: (url: string | null, answer?: PushAnswer) => void): () => void {
  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    const url = r.notification.request.content.data?.url;
    const id = r.notification.request.identifier;
    const action = r.actionIdentifier;
    if ((action === 'eat' || action === 'skip') && isMealAsk(id)) {
      void Notifications.dismissNotificationAsync(id).catch(() => undefined);
      cb(null, { id, action });
      return;
    }
    cb(typeof url === 'string' && url.startsWith('/') ? url : null);
  });
  return () => sub.remove();
}
