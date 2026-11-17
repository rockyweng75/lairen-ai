/**
 * 畫面之間傳遞一次性的資料（不寫入資料庫）：
 * - 收據辨識結果 → 補登購買頁預先填好
 * - 從其他 App 分享進來的文字或照片 → 助手頁
 * - 助手照片讀到的電子發票 QR → 掃描頁的發票確認
 */
import type { PhotoResult } from '@home/shared';

let receipt: { r: PhotoResult; takenAt: number | null } | null = null;
export const setReceiptDraft = (r: PhotoResult) => { receipt = { r, takenAt: null }; };
/** 導航時畫面可能掛載兩次：取出後 3 秒內再取仍拿得到，之後清掉 */
export const takeReceiptDraft = (now = Date.now()): PhotoResult | null => {
  if (!receipt) return null;
  if (receipt.takenAt == null) receipt.takenAt = now;
  else if (now - receipt.takenAt > 3000) { receipt = null; return null; }
  return receipt.r;
};

export interface SharedIn { text?: string | null; image?: { uri: string; mimeType: string } | null }
let shared: SharedIn | null = null;
const listeners = new Set<() => void>();
export const setSharedIn = (v: SharedIn) => { shared = v; listeners.forEach((l) => l()); };
export const takeSharedIn = (): SharedIn | null => { const v = shared; shared = null; return v; };
export const onSharedIn = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

let codes: { list: string[]; takenAt: number | null } | null = null;
export const setScanCodes = (list: string[]) => { codes = { list, takenAt: null }; };
/** 同收據草稿：取出後 3 秒內再取仍拿得到（畫面可能掛載兩次） */
export const takeScanCodes = (now = Date.now()): string[] | null => {
  if (!codes) return null;
  if (codes.takenAt == null) codes.takenAt = now;
  else if (now - codes.takenAt > 3000) { codes = null; return null; }
  return codes.list;
};
