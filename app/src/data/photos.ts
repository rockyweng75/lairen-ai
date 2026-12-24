import * as Crypto from 'expo-crypto';
import { persist } from './persist';

/**
 * 照片本機儲存：依內容雜湊命名（同一張不重複）；同步時照雜湊以家庭金鑰加密搬運（syncManager `photos`），只有家人解得開。
 * 目前以 data URL 存在本機資料庫；檔案大小靠拍照時的壓縮品質控制。
 */
export async function savePhoto(uri: string): Promise<{ hash: string; mimeType: string }> {
  const blob = await (await fetch(uri)).blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, dataUrl);
  await persist.write(`photo.${hash}`, dataUrl);
  return { hash, mimeType: blob.type || 'image/jpeg' };
}

const cache = new Map<string, string>();

/** 離開家庭：刪掉這個家庭引用的照片（只刪裝置上的快取；家人的裝置與同步位置不受影響） */
export async function forgetPhotos(hashes: readonly string[]): Promise<void> {
  for (const h of new Set(hashes)) {
    cache.delete(h);
    await persist.write(`photo.${h}`, null).catch(() => undefined);
  }
}
export async function loadPhoto(hash: string): Promise<string | null> {
  if (cache.has(hash)) return cache.get(hash)!;
  const v = await persist.read<string>(`photo.${hash}`);
  if (v) cache.set(hash, v);
  return v;
}
