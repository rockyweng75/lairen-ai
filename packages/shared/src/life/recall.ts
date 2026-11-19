import type { LifeFetcher, LifeMode, LifeResult } from './fetcher';
import { LIFE_SOURCES, LIFE_TTL } from './sources';

/**
 * 食品回收警訊（#49）：食藥署開放資料（data.fda.gov.tw，免申請），每天最多抓 1 次。
 * 只在手機上和物品清單比對（物品清單不上傳）；不自動改庫存，使用者可標記丟棄、或按「不是這個」記住。
 * 欄位依公開資料集說明（標題名稱、內容、附檔、更新日期），2026-11-19 未能實測，採寬鬆解析。
 */
export interface RecallNotice { id: string; title: string; content: string; date: string | null; url: string | null }

const pick = (r: Record<string, unknown>, keys: string[]) => {
  for (const k of keys) { const v = r[k]; if (typeof v === 'string' && v.trim()) return v.trim(); }
  return null;
};

export function parseRecalls(text: string): RecallNotice[] {
  const j = JSON.parse(text) as unknown;
  const rows = (Array.isArray(j) ? j : Object.values(j as Record<string, unknown>).find(Array.isArray) ?? []) as Array<Record<string, unknown>>;
  const out: RecallNotice[] = [];
  for (const r of rows) {
    const title = pick(r, ['標題名稱', '標題', '產品名稱', '品名', 'title']);
    if (!title) continue;
    const content = pick(r, ['內容', '說明', '回收原因', 'content']) ?? '';
    const rawDate = pick(r, ['更新日期', '公告日期', '發布日期', '日期']);
    const m = rawDate?.match(/(\d{3,4})[/-](\d{1,2})[/-](\d{1,2})/);
    const date = m ? `${Number(m[1]) < 1911 ? Number(m[1]) + 1911 : m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null;
    const url = pick(r, ['附檔', '連結', '網址', 'url']);
    out.push({ id: `${date ?? ''}:${title}`.slice(0, 120), title, content, date, url: url && /^https?:\/\//.test(url) ? url : null });
  }
  return out;
}

/** 正規化：全半形、大小寫、去掉空白與標點 */
export function normalizeName(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
}

export interface RecallItem { id: string; name: string; barcodes?: string[] }
export interface RecallHit { notice: RecallNotice; itemId: string; itemName: string; by: 'barcode' | 'name' }

/**
 * 比對規則：條碼（8–14 碼）出現在公告標題或內容；或物品名稱（正規化後 3 個字以上，避免「米」「蛋」誤判）出現在標題。
 * ignored：「不是這個」記住的（公告 id:物品 id）。
 */
export function matchRecalls(notices: RecallNotice[], items: RecallItem[], ignored: Set<string> = new Set()): RecallHit[] {
  const out: RecallHit[] = [];
  for (const n of notices) {
    const title = normalizeName(n.title);
    const body = `${n.title} ${n.content}`;
    for (const i of items) {
      if (ignored.has(`${n.id}:${i.id}`)) continue;
      const code = (i.barcodes ?? []).find((b) => /^\d{8,14}$/.test(b) && body.includes(b));
      const name = normalizeName(i.name);
      const byName = name.length >= 3 && title.includes(name);
      if (code || byName) out.push({ notice: n, itemId: i.id, itemName: i.name, by: code ? 'barcode' : 'name' });
    }
  }
  return out;
}

export function fetchRecalls(f: LifeFetcher, mode: LifeMode = 'auto'): Promise<LifeResult<RecallNotice[]>> {
  return f.request({ key: 'recall', source: 'recall', url: LIFE_SOURCES.recall.endpoint, ttl: LIFE_TTL.recall, mode, parse: parseRecalls });
}
