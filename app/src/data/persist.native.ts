import * as SQLite from 'expo-sqlite';
import { Kv, makePersist, webKv } from './kv';

/** 離線快取（手機版）：SQLite 的 kv 表 */
let db: Promise<Kv> | null = null;

function open(): Promise<Kv> {
  if (process.env.NODE_ENV === 'test') return Promise.resolve(webKv);
  return (async () => {
    const conn = await SQLite.openDatabaseAsync('home-cache.db');
    await conn.execAsync('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)');
    return {
      async get(k: string) {
        const row = await conn.getFirstAsync<{ value: string }>('SELECT value FROM kv WHERE key = ?', k);
        return row?.value ?? null;
      },
      async set(k: string, v: string | null) {
        if (v === null) await conn.runAsync('DELETE FROM kv WHERE key = ?', k);
        else await conn.runAsync('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', k, v);
      },
    };
  })();
}

/** 一般快取（SQLite kv）原始讀寫；機密資料改用 secure.ts */
export const plainKv = () => (db ??= open());
export const persist = makePersist(plainKv);
