/**
 * 相片權限依平台分流（#79）：
 * - Android 13（API 33）以上：選照片走系統相片挑選器，不需要任何權限 → 不請求（首次設定的「相片」開關只記錄偏好）
 * - Android 12 以下：請求 READ_EXTERNAL_STORAGE（app.json 保留，maxSdkVersion 32）
 * - iOS：照舊請求相簿權限
 * - 網頁：沒有系統權限
 */
export const ANDROID_PHOTO_PICKER_API = 33;

export function photoPermissionNeeded(os: string, version: number | string | undefined): boolean {
  if (os === 'android') {
    const v = typeof version === 'number' ? version : Number(version);
    // 讀不到版本時保守當作舊版（請求一次也不會有額外權限：13 以上已用 blockedPermissions 移除 READ_MEDIA_*）
    return !(Number.isFinite(v) && v >= ANDROID_PHOTO_PICKER_API);
  }
  return os === 'ios';
}
