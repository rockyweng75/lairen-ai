/**
 * 離線快取（網頁版）：localStorage；不可用時退回記憶體。
 * 手機版見 persist.native.ts（SQLite）。存放同步快照與待送佇列。
 */
const mem = new Map<string, string>();

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export const webKv = {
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
};

export type Kv = typeof webKv;

export function makePersist(kv: () => Promise<Kv>) {
  return {
    async read<T>(key: string): Promise<T | null> {
      const raw = await (await kv()).get(key);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    },
    async write(key: string, value: unknown): Promise<void> {
      await (await kv()).set(key, value === null ? null : JSON.stringify(value));
    },
  };
}

export const persist = makePersist(async () => webKv);
