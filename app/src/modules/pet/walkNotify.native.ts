import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

/**
 * issue 284 背景散步的常駐通知：散步中一直顯示，按「回家」或點通知回寵物頁。
 * 只顯示出門時間（App 在背景不執行，無法即時更新步數）；寵物模組上鎖時不顯示寵物名字。
 */
const ID = 'pet-walk';
const ACTION = 'walk-home';
let ready: Promise<boolean> | null = null;

async function ensure(): Promise<boolean> {
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('walk', { name: '散步中', importance: Notifications.AndroidImportance.LOW }).catch(() => undefined);
  await Notifications.setNotificationCategoryAsync('walk', [{ identifier: ACTION, buttonTitle: '回家', options: { opensAppToForeground: true } }]).catch(() => undefined);
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  if (!cur.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

const hhmm = (ms: number) => new Intl.DateTimeFormat('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Taipei' }).format(new Date(ms));

export async function showWalkNotice(petName: string | null, start: number): Promise<void> {
  if (!(await (ready ??= ensure()))) return;
  await Notifications.scheduleNotificationAsync({
    identifier: ID,
    content: {
      title: petName ? `和${petName}散步中` : '散步中',
      body: `${hhmm(start)} 出門・回來按「回家」`,
      data: { url: '/pet' },
      categoryIdentifier: 'walk',
      sticky: true,
      autoDismiss: false,
    },
    trigger: Platform.OS === 'android' ? { channelId: 'walk' } : null,
  }).catch(() => undefined);
}

export async function hideWalkNotice(): Promise<void> {
  await Notifications.dismissNotificationAsync(ID).catch(() => undefined);
}

/** 按了通知上的「回家」（App 在背景被叫起來）：回傳 true 一次後清掉 */
export async function takeWalkHome(): Promise<boolean> {
  const r = await Notifications.getLastNotificationResponseAsync().catch(() => null);
  if (!r || r.actionIdentifier !== ACTION || r.notification.request.identifier !== ID) return false;
  await Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
  return true;
}

/** App 開著時按了「回家」 */
export function onWalkHome(cb: () => void): () => void {
  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    if (r.actionIdentifier === ACTION && r.notification.request.identifier === ID) {
      void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
      cb();
    }
  });
  return () => sub.remove();
}
