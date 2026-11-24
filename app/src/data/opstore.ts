import type { Op } from '@home/shared';
import { dataKv } from './persist';

/**
 * 變更紀錄儲存（網頁版：localStorage，依安全等級整份加密，#56）。手機版見 opstore.native.ts（SQLite）。
 * 紀錄只增不改；同一 id 重複寫入會被忽略。
 */
const key = (hid: string) => `ops.${hid}`;

export const opStore = {
  async load(hid: string): Promise<Op[]> {
    const raw = await dataKv.get(key(hid));
    try {
      return raw ? (JSON.parse(raw) as Op[]) : [];
    } catch {
      return [];
    }
  },
  async append(hid: string, ops: Op[]): Promise<void> {
    if (!ops.length) return;
    const cur = await opStore.load(hid);
    const ids = new Set(cur.map((o) => o.id));
    await dataKv.set(key(hid), JSON.stringify([...cur, ...ops.filter((o) => !ids.has(o.id))]));
  },
  async clear(hid: string): Promise<void> {
    await dataKv.set(key(hid), null);
  },
  /** 網頁版的紀錄存在 kv 裡，隨一般資料一起轉換 */
  async convert(_onProgress?: (done: number) => void): Promise<{ converted: number; failed: number }> {
    return { converted: 0, failed: 0 };
  },
};
