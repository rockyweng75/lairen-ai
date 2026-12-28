import { requireOptionalNativeModule } from 'expo-modules-core';

interface Native {
  /** 這個 APK 有沒有用建置旗標打包 AppFunctionService */
  registered: boolean;
  /** Android API 等級（AppFunctions 需要 36 以上） */
  sdk: number;
  writeSnapshot(json: string): Promise<void>;
  takeInbox(): Promise<string>;
  takeLog(): Promise<string>;
}

/** ＃111-B：沒有原生模組（網頁、iPhone、Expo Go、舊版 APK）時為 null */
export const appFunctionsNative = requireOptionalNativeModule<Native>('ExpoAppFunctions');
