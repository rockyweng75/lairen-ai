import { isSecretKey } from './secretKeys';

/** 離線快取共用：網頁 kv（localStorage／記憶體）與 JSON 讀寫 */
const mem = new Map<string, string>();

/** 原始 kv：值是字串（明文 JSON 或 `enc1:` 密文） */
export interface Kv {
  get(k: string): Promise<string | null>;
  set(k: string, v: string | null): Promise<void>;
  /** 列出所有鍵（加密轉換用） */
  keys?(): Promise<string[]>;
  /** 值仍等於 expected 時才寫入（加密轉換時避免蓋掉同時寫入的新值）；回傳是否寫入 */
  cas?(k: string, expected: string, next: string): Promise<boolean>;
}

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export const webKv: Kv = {
  async get(k: string): Promise<string | null> {
    try {
      const ls = storage();
      return ls ? ls.getItem(k) : mem.get(k) ?? null;
    } catch {
      return mem.get(k) ?? null;
    }
  },
  async set(k: string, v: string | null): Promise<void> {
    try {
      const ls = storage();
      if (!ls) throw new Error('no storage');
      if (v === null) ls.removeItem(k);
      else ls.setItem(k, v);
    } catch {
      if (v === null) mem.delete(k);
      else mem.set(k, v);
    }
  },
  async keys(): Promise<string[]> {
    try {
      const ls = storage();
      if (ls) return Array.from({ length: ls.length }, (_, i) => ls.key(i)).filter((k): k is string => k !== null);
    } catch {
      /* 退回記憶體 */
    }
    return [...mem.keys()];
  },
  async cas(k: string, expected: string, next: string): Promise<boolean> {
    // localStorage 是同步的：讀與寫之間不會插進別的寫入
    try {
      const ls = storage();
      if (ls) {
        if (ls.getItem(k) !== expected) return false;
        ls.setItem(k, next);
        return true;
      }
    } catch {
      /* 退回記憶體 */
    }
    if (mem.get(k) !== expected) return false;
    mem.set(k, next);
    return true;
  },
};

/** 機密不可經由一般快取讀寫（#56）：改用 secrets.ts */
export function assertNotSecret(key: string) {
  if (isSecretKey(key)) throw new Error(`「${key}」是機密，請改用 secrets.ts（加密區）`);
}

export function makePersist(kv: () => Promise<Kv>) {
  return {
    async read<T>(key: string): Promise<T | null> {
      assertNotSecret(key);
      const raw = await (await kv()).get(key);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    },
    async write(key: string, value: unknown): Promise<void> {
      assertNotSecret(key);
      await (await kv()).set(key, value === null ? null : JSON.stringify(value));
    },
  };
}

