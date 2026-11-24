import type { Op } from '@home/shared';
import * as SQLite from 'expo-sqlite';
import { isSealed, openString, sealString, type DataMode } from './dataCrypto';
import { getCipher, readMeta } from './vault';

/**
 * 變更紀錄儲存（手機版：SQLite ops 表，只增不改）。
 * body（紀錄內容）依安全等級以資料加密金鑰加密（#56，AAD＝`o:<家庭>:<紀錄 id>`）；id、裝置、流水號、HLC 留明文供索引。
 * 測試環境用記憶體。
 */
interface Row { id: string; household: string; device: string; seq: number; hlc: string; body: string }

interface Backend {
  all(hid: string): Promise<Row[]>;
  insert(rows: Row[]): Promise<void>;
  clear(hid: string): Promise<void>;
  /** 還沒轉成目標模式的紀錄（一次最多 limit 筆） */
  pending(to: DataMode, limit: number): Promise<Row[]>;
  /** 一個交易內更新多筆；body 仍等於舊值才更新 */
  update(rows: Array<{ id: string; from: string; to: string }>): Promise<void>;
}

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

const sqlite: Backend = {
  async all(hid) {
    return (await open()).getAllAsync<Row>('SELECT id, household, device, seq, hlc, body FROM ops WHERE household = ? ORDER BY hlc', hid);
  },
  async insert(rows) {
    const conn = await open();
    await conn.withTransactionAsync(async () => {
      for (const r of rows) await conn.runAsync('INSERT OR IGNORE INTO ops (id, household, device, seq, hlc, body) VALUES (?, ?, ?, ?, ?, ?)', r.id, r.household, r.device, r.seq, r.hlc, r.body);
    });
  },
  async clear(hid) {
    await (await open()).runAsync('DELETE FROM ops WHERE household = ?', hid);
  },
  async pending(to, limit) {
    const where = to === 'encrypted' ? "body NOT LIKE 'enc1:%'" : "body LIKE 'enc1:%'";
    return (await open()).getAllAsync<Row>(`SELECT id, household, device, seq, hlc, body FROM ops WHERE ${where} LIMIT ?`, limit);
  },
  async update(rows) {
    const conn = await open();
    await conn.withTransactionAsync(async () => {
      for (const r of rows) await conn.runAsync('UPDATE ops SET body = ? WHERE id = ? AND body = ?', r.to, r.id, r.from);
    });
  },
};

export function memoryBackend(): Backend {
  const rows = new Map<string, Row>();
  return {
    async all(hid) { return [...rows.values()].filter((r) => r.household === hid).sort((a, b) => (a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : 0)); },
    async insert(list) { for (const r of list) if (!rows.has(r.id)) rows.set(r.id, { ...r }); },
    async clear(hid) { for (const [k, r] of rows) if (r.household === hid) rows.delete(k); },
    async pending(to, limit) { return [...rows.values()].filter((r) => isSealed(r.body) !== (to === 'encrypted')).slice(0, limit); },
    async update(list) { for (const u of list) { const r = rows.get(u.id); if (r && r.body === u.from) r.body = u.to; } },
  };
}

const backend: Backend = process.env.NODE_ENV === 'test' ? memoryBackend() : sqlite;
/** 測試用：直接看原始資料列 */
export const opRows = (hid: string) => backend.all(hid);
const aad = (hid: string, id: string) => `o:${hid}:${id}`;

export const opStore = {
  async load(hid: string): Promise<Op[]> {
    const rows = await backend.all(hid);
    if (!rows.some((r) => isSealed(r.body))) return rows.map((r) => JSON.parse(r.body) as Op);
    const c = await getCipher();
    const out: Op[] = [];
    for (const r of rows) {
      const body = await openString(c, r.body, aad(hid, r.id));
      // 解不開（金鑰不同或損壞）的紀錄略過；同步時會從家人那邊再收到
      if (body !== null) out.push(JSON.parse(body) as Op);
    }
    return out;
  },
  async append(hid: string, ops: Op[]): Promise<void> {
    if (!ops.length) return;
    const enc = (await readMeta()).dataMode === 'encrypted';
    const c = enc ? await getCipher() : null;
    const rows: Row[] = [];
    for (const o of ops) {
      const json = JSON.stringify(o);
      rows.push({ id: o.id, household: hid, device: o.device, seq: o.seq, hlc: o.hlc, body: c ? await sealString(c, json, aad(hid, o.id)) : json });
    }
    await backend.insert(rows);
  },
  async clear(hid: string): Promise<void> {
    await backend.clear(hid);
  },
  /** 就地轉成目前模式（每 200 筆一個交易，可中斷重試） */
  async convert(onProgress?: (done: number) => void): Promise<{ converted: number; failed: number }> {
    const to = (await readMeta()).dataMode;
    const c = await getCipher();
    let converted = 0;
    let failed = 0;
    const skip = new Set<string>();
    for (;;) {
      const batch = (await backend.pending(to, 200 + skip.size)).filter((r) => !skip.has(r.id));
      if (!batch.length) break;
      const updates: Array<{ id: string; from: string; to: string }> = [];
      for (const r of batch) {
        const next = to === 'encrypted' ? await sealString(c, r.body, aad(r.household, r.id)) : await openString(c, r.body, aad(r.household, r.id));
        if (next === null) { skip.add(r.id); failed++; } else updates.push({ id: r.id, from: r.body, to: next });
      }
      await backend.update(updates);
      converted += updates.length;
      onProgress?.(converted);
    }
    return { converted, failed };
  },
};
