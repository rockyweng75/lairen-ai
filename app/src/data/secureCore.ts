import type { Kv } from './kv';

/**
 * 機密資料（金鑰、權杖、解鎖碼）的讀寫：存在加密儲存區（Android Keystore），不放一般快取資料庫。
 * 舊版存在一般快取（明文）的資料：第一次讀取時搬進加密區，並刪掉明文。
 * 加密區讀不出來（例：從備份還原到新手機，金鑰無法解開）時視為沒有資料，不讓 App 壞掉。
 */
export interface SecureKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string | null): Promise<void>;
}

/** 加密儲存區的鍵只能用英數與「. - _」 */
export const secureKeyName = (key: string) => key.replace(/[^A-Za-z0-9._-]/g, '_');

export function makeSecure(secure: () => Promise<SecureKv>, plain: () => Promise<Kv>) {
  return {
    async read<T>(key: string): Promise<T | null> {
      const k = secureKeyName(key);
      let raw: string | null = null;
      try {
        raw = await (await secure()).get(k);
      } catch {
        raw = null;
      }
      if (raw === null) {
        // 舊版明文：搬進加密區後刪掉
        const kv = await plain();
        const legacy = await kv.get(key);
        if (!legacy) return null;
        try {
          await (await secure()).set(k, legacy);
          await kv.set(key, null);
        } catch {
          // 加密區寫不進去：保留明文，下次再試
        }
        raw = legacy;
      }
      try {
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    },
    async write(key: string, value: unknown): Promise<void> {
      const k = secureKeyName(key);
      const v = value === null || value === undefined ? null : JSON.stringify(value);
      await (await secure()).set(k, v);
      // 確保不留明文
      await (await plain()).set(key, null);
    },
  };
}

export type Secure = ReturnType<typeof makeSecure>;
