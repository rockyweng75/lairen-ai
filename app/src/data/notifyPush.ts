import type { PlannedPush } from '@home/shared';
import type { PushAnswer } from './pushAnswer';

/** 網頁版沒有本機推播：通知只出現在通知中心 */
export const pushSupported = false;
export async function schedulePushes(_list: PlannedPush[]): Promise<void> {}
export function onPushOpen(_cb: (url: string | null, answer?: PushAnswer) => void): () => void {
  return () => {};
}
