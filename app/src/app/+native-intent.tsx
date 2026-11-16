/** 分享進來的 deeplink（homeinventory://dataUrl=…）不是畫面路徑，交給 ShareIn 處理後停在首頁 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    if (path.includes('dataUrl=')) return '/home';
    return path;
  } catch {
    return '/home';
  }
}
