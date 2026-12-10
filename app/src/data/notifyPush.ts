import type { PlannedPush } from '@home/shared';
import type { PushAnswer } from './pushAnswer';

/** 網頁版沒有本機推播：通知只出現在通知中心 */
export const pushSupported = false;
export async function schedulePushes(_list: PlannedPush[]): Promise<void> {}
/** 網頁版沒有本機通知：計時器只在畫面開著時倒數 */
export async function scheduleTimer(_id: string, _at: number, _title: string, _body: string): Promise<boolean> { return false; }
export async function cancelTimer(_id: string): Promise<void> {}
export function onPushOpen(_cb: (url: string | null, answer?: PushAnswer) => void): () => void {
  return () => {};
}
