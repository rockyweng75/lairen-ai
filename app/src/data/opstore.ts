import type { Op } from '@home/shared';
import { webKv } from './kv';

/**
 * 變更紀錄儲存（網頁版：localStorage）。手機版見 opstore.native.ts（SQLite）。
 * 紀錄只增不改；同一 id 重複寫入會被忽略。
 */
const key = (hid: string) => `ops.${hid}`;

export const opStore = {
  async load(hid: string): Promise<Op[]> {
    const raw = await webKv.get(key(hid));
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
    await webKv.set(key(hid), JSON.stringify([...cur, ...ops.filter((o) => !ids.has(o.id))]));
  },
  async clear(hid: string): Promise<void> {
    await webKv.set(key(hid), null);
  },
};
