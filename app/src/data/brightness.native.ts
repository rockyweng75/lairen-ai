import * as Brightness from 'expo-brightness';

/** 條碼頁：把這個畫面的亮度調到最高（不改系統設定、不需權限），離開時還原成跟隨系統 */
export async function maxBrightness(): Promise<void> {
  try {
    await Brightness.setBrightnessAsync(1);
  } catch {
    /* 不支援時略過 */
  }
}

export async function restoreBrightness(): Promise<void> {
  try {
    await Brightness.restoreSystemBrightnessAsync();
  } catch {
    /* 不支援時略過 */
  }
}
