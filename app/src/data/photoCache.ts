import type { PhotoResult } from '@home/shared';

/**
 * 照片辨識結果快取（只存在這台裝置，`ai.photoCache`）：同一張照片／同一段收據文字只送線上模型一次。
 * - 以內容雜湊（SHA-256）為鍵；文字與照片分開（鍵前綴 text:／photo:），同內容不會互相命中
 * - 最多 50 筆、30 天過期，超過時淘汰最舊的
 * - 不同步、不寫進變更紀錄；「清除對話紀錄」時一併清除
 */
export type PhotoCacheKind = 'text' | 'photo';
export interface PhotoCacheEntry { key: string; result: PhotoResult; at: number }

export const PHOTO_CACHE_KEY = 'ai.photoCache';
export const PHOTO_CACHE_MAX = 50;
export const PHOTO_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const cacheKey = (kind: PhotoCacheKind, hash: string) => `${kind}:${hash}`;

/** 去掉過期的，留最新的 50 筆（依存入時間） */
export function pruneCache(entries: PhotoCacheEntry[], now: number): PhotoCacheEntry[] {
  return entries
    .filter((e) => now - e.at < PHOTO_CACHE_TTL_MS)
    .sort((a, b) => b.at - a.at)
    .slice(0, PHOTO_CACHE_MAX);
}

export function lookupCache(entries: PhotoCacheEntry[], key: string, now: number): PhotoResult | null {
  const e = entries.find((x) => x.key === key);
  return e && now - e.at < PHOTO_CACHE_TTL_MS ? e.result : null;
}

export function insertCache(entries: PhotoCacheEntry[], key: string, result: PhotoResult, now: number): PhotoCacheEntry[] {
  return pruneCache([{ key, result, at: now }, ...entries.filter((e) => e.key !== key)], now);
}

export interface PhotoCache {
  get: (kind: PhotoCacheKind, hash: string) => Promise<PhotoResult | null>;
  put: (kind: PhotoCacheKind, hash: string, result: PhotoResult) => Promise<void>;
  clear: () => Promise<void>;
}

interface Store { read: <T>(key: string) => Promise<T | null>; write: (key: string, value: unknown) => Promise<void> }

export function makePhotoCache(store: Store, now: () => number = () => Date.now()): PhotoCache {
  const load = async () => (await store.read<PhotoCacheEntry[]>(PHOTO_CACHE_KEY).catch(() => null)) ?? [];
  return {
    async get(kind, hash) {
      return lookupCache(await load(), cacheKey(kind, hash), now());
    },
    async put(kind, hash, result) {
      await store.write(PHOTO_CACHE_KEY, insertCache(await load(), cacheKey(kind, hash), result, now())).catch(() => {});
    },
    async clear() {
      await store.write(PHOTO_CACHE_KEY, null).catch(() => {});
    },
  };
}
