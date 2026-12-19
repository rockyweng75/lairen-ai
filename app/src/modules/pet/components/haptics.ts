import * as Haptics from 'expo-haptics';
import type { PetHapticKind } from './stage';

/** 舞台要求的震動（摸頭、咬一口、擊掌、撲到球、泡沫搓滿）；不支援的裝置或網頁版略過 */
export function petHaptic(kind: PetHapticKind) {
  const done = kind === 'success'
    ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    : Haptics.impactAsync({ light: Haptics.ImpactFeedbackStyle.Light, medium: Haptics.ImpactFeedbackStyle.Medium, heavy: Haptics.ImpactFeedbackStyle.Heavy }[kind]);
  void Promise.resolve(done).catch(() => {});
}
