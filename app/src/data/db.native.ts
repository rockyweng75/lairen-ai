import * as SQLite from 'expo-sqlite';
import { webKv, type Kv } from './kv';

/**
 * 手機版本機快取資料庫 home-cache.db：kv 表（一般資料，依安全等級加密）、vault 表（機密，一律加密）。
 * 測試環境用記憶體。
 */
let conn: Promise<SQLite.SQLiteDatabase> | null = null;
export const cacheDb = () =>
  (conn ??= (async () => {
    const c = await SQLite.openDatabaseAsync('home-cache.db');
    await c.execAsync(
      'CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);' +
        'CREATE TABLE IF NOT EXISTS vault (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);',
    );
    return c;
  })());

function tableKv(table: 'kv' | 'vault'): Kv {
  return {
    async get(k) {
      const row = await (await cacheDb()).getFirstAsync<{ value: string }>(`SELECT value FROM ${table} WHERE key = ?`, k);
      return row?.value ?? null;
    },
    async set(k, v) {
      const c = await cacheDb();
      if (v === null) await c.runAsync(`DELETE FROM ${table} WHERE key = ?`, k);
      else await c.runAsync(`INSERT OR REPLACE INTO ${table} (key, value) VALUES (?, ?)`, k, v);
    },
    async keys() {
      return (await (await cacheDb()).getAllAsync<{ key: string }>(`SELECT key FROM ${table}`)).map((r) => r.key);
    },
    async cas(k, expected, next) {
      const r = await (await cacheDb()).runAsync(`UPDATE ${table} SET value = ? WHERE key = ? AND value = ?`, next, k, expected);
      return r.changes > 0;
    },
  };
}

function memoryKv(): Kv {
  const m = new Map<string, string>();
  return {
    async get(k) { return m.get(k) ?? null; },
    async set(k, v) { if (v === null) m.delete(k); else m.set(k, v); },
    async keys() { return [...m.keys()]; },
    async cas(k, e, n) { if (m.get(k) !== e) return false; m.set(k, n); return true; },
  };
}

const isTest = process.env.NODE_ENV === 'test';
/** 一般資料（原始值，未解密） */
export const cacheKv: Kv = isTest ? webKv : tableKv('kv');
/** 機密區（原始值，一律是密文） */
export const vaultTable: Kv = isTest ? memoryKv() : tableKv('vault');
