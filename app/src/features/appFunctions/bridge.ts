import { Platform } from 'react-native';
import { appFunctionsNative } from '../../../modules/expo-app-functions/src';

/**
 * issue 111：手機 AI（Android AppFunctions）原生殼的橋接（原生模組 expo-app-functions）。
 *
 * 原生殼（Android 16 以上、建置旗標 lairen.appFunctions=true 打包時）只做三件事，不碰資料庫與金鑰：
 * - 讀 App 寫好的快照回答唯讀函式（Kotlin AppFnCore，與 @home/shared answerAppFn 有對照測試）
 * - 寫入函式只追加到收件匣（JSON 行），打開 App 後由 drainAppFnInbox 重新驗證
 * - 每次呼叫追加一行存取紀錄（函式名、時間、呼叫者、結果）
 * 沒有打包 AppFunctionService 或 Android 15 以下時 supported＝false：設定照存、不寫快照。
 */
export interface AppFnBridge {
  supported: boolean;
  writeSnapshot(json: string): Promise<void>;
  takeInbox(): Promise<string>;
  takeLog(): Promise<string>;
}

/** AppFunctions 需要 Android 16（API 36）以上 */
export const APP_FN_MIN_SDK = 36;

export function makeAppFnBridge(native: typeof appFunctionsNative, os: string = Platform.OS): AppFnBridge {
  const ok = os === 'android' && !!native && native.registered === true && Number(native.sdk) >= APP_FN_MIN_SDK;
  if (!ok || !native) return { supported: false, writeSnapshot: async () => {}, takeInbox: async () => '', takeLog: async () => '' };
  return {
    supported: true,
    writeSnapshot: (json) => native.writeSnapshot(json),
    takeInbox: () => native.takeInbox(),
    takeLog: () => native.takeLog(),
  };
}

/** 不支援時設定頁要說的原因（支援時為 null） */
export function appFnUnsupportedText(native: typeof appFunctionsNative, os: string = Platform.OS): string | null {
  if (os !== 'android') return '手機 AI 只支援 Android 手機。設定會先保存。';
  if (!native || native.registered !== true) return '這個版本的來人還沒有接上手機 AI（需要 Android 16 以上與支援的手機 AI）。設定會先保存，之後的版本開放時直接生效。';
  if (Number(native.sdk) < APP_FN_MIN_SDK) return '手機 AI 需要 Android 16 以上，這支手機的版本還不支援。設定會先保存，更新系統後直接生效。';
  return null;
}

export const appFnBridge: AppFnBridge = makeAppFnBridge(appFunctionsNative);
export const appFnUnsupported: string | null = appFnUnsupportedText(appFunctionsNative);
