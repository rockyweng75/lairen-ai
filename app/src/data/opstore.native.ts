import type { Op } from '@home/shared';
import * as SQLite from 'expo-sqlite';

/** 變更紀錄儲存（手機版：SQLite ops 表，只增不改） */
let db: Promise<SQLite.SQLiteDatabase> | null = null;
const open = () =>
  (db ??= (async () => {
    const conn = await SQLite.openDatabaseAsync('home-ops.db');
    await conn.execAsync(
      'CREATE TABLE IF NOT EXISTS ops (id TEXT PRIMARY KEY NOT NULL, household TEXT NOT NULL, device TEXT NOT NULL, seq INTEGER NOT NULL, hlc TEXT NOT NULL, body TEXT NOT NULL);' +
        'CREATE INDEX IF NOT EXISTS ops_household ON ops (household, hlc);',
    );
    return conn;
  })());

export const opStore = {
  async load(hid: string): Promise<Op[]> {
    const conn = await open();
    const rows = await conn.getAllAsync<{ body: string }>('SELECT body FROM ops WHERE household = ? ORDER BY hlc', hid);
    return rows.map((r) => JSON.parse(r.body) as Op);
  },
  async append(hid: string, ops: Op[]): Promise<void> {
    if (!ops.length) return;
    const conn = await open();
    await conn.withTransactionAsync(async () => {
      for (const o of ops) {
        await conn.runAsync('INSERT OR IGNORE INTO ops (id, household, device, seq, hlc, body) VALUES (?, ?, ?, ?, ?, ?)', o.id, hid, o.device, o.seq, o.hlc, JSON.stringify(o));
      }
    });
  },
  async clear(hid: string): Promise<void> {
    const conn = await open();
    await conn.runAsync('DELETE FROM ops WHERE household = ?', hid);
  },
};
