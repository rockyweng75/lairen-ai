import type { LifeFetcher, LifeMode, LifeResult } from './fetcher';
import { LIFE_SOURCES, LIFE_TTL } from './sources';
import { tagBlocks } from './markup';

/**
 * 天然災害停止上班及上課情形（#49）：人事行政總處公告頁（www.dgpa.gov.tw/typh/daily/nds.html，免申請，只有網頁）。
 * 不設地點、不依地點過濾：列出公告的全部縣市與原文，有停班或停課的排前面。
 * 只在開 App 時查：有公告每 30 分鐘、沒公告每 6 小時最多 1 次，不背景輪詢；手動 ≥ 60 秒（lifeFetcher）。
 * 頁面結構未能在 2026-11-19 實測：解析逐列讀表格，第一格是縣市（含「地區」列），其餘格是狀態原文。
 */
export const TW_COUNTIES = ['基隆市', '臺北市', '新北市', '桃園市', '新竹市', '新竹縣', '苗栗縣', '臺中市', '彰化縣', '南投縣', '雲林縣', '嘉義市', '嘉義縣', '臺南市', '高雄市', '屏東縣', '宜蘭縣', '花蓮縣', '臺東縣', '澎湖縣', '金門縣', '連江縣'];

export type SuspensionStatus = 'stop' | 'partial' | 'school' | 'work' | 'other' | 'normal';
export const SUSPENSION_LABEL: Record<SuspensionStatus, string> = { stop: '停班停課', partial: '部分區域', school: '停課', work: '停班', other: '公告', normal: '照常' };

export interface SuspensionEntry { county: string; text: string; status: SuspensionStatus }
export interface Suspension { active: boolean; updatedAt: string | null; entries: SuspensionEntry[] }

const strip = (s: string) => s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

export function statusOf(text: string): SuspensionStatus {
  const stop = /停止上班|停止辦公|停止上課|停班|停課/.test(text);
  // 列出鄉鎮區、或「其餘照常」的是部分區域
  if (stop && /其餘|部分|以下|[鄉鎮區里](?:[、，]|停止|及)/.test(text)) return 'partial';
  if (/停止上班|停止辦公|停班/.test(text) && /停止上課|停課/.test(text)) return 'stop';
  if (/停止上課|停課/.test(text)) return 'school';
  if (/停止上班|停止辦公|停班/.test(text)) return 'work';
  if (/照常|正常|尚未列入/.test(text)) return 'normal';
  return 'other';
}

const ORDER: SuspensionStatus[] = ['stop', 'partial', 'school', 'work', 'other', 'normal'];
const countyOf = (cell: string) => TW_COUNTIES.find((c) => cell.replace('台', '臺').startsWith(c)) ?? (/地區$/.test(cell) ? cell : null);

export function parseSuspension(html: string): Suspension {
  if (!/<table|<tr/i.test(html) && !/無停班停課訊息/.test(html)) throw new Error('格式不符');
  const updated = strip(html).match(/更新時間[：:]\s*(\d{4}\/\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?)/)?.[1] ?? null;
  const entries: SuspensionEntry[] = [];
  for (const row of tagBlocks(html, ['tr'])) {
    const cells = tagBlocks(row, ['td', 'th']).map(strip).filter(Boolean);
    if (cells.length < 2) continue;
    const county = countyOf(cells[0]);
    if (!county) continue;
    const text = cells.slice(1).join(' ');
    entries.push({ county, text, status: statusOf(text) });
  }
  const none = /無停班停課訊息/.test(html) && !entries.length;
  return { active: !none && entries.length > 0, updatedAt: updated, entries: sortSuspension(entries) };
}

/** 有停班或停課的縣市排前面（同狀態依北到南） */
export function sortSuspension(list: SuspensionEntry[]): SuspensionEntry[] {
  const rank = (c: string) => { const i = TW_COUNTIES.indexOf(c); return i < 0 ? 99 : i; };
  return [...list].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || rank(a.county) - rank(b.county));
}

export const affected = (s: Suspension) => s.entries.filter((e) => e.status !== 'normal' && e.status !== 'other');

/** 有公告時 30 分鐘、沒公告 6 小時 */
export const suspensionTtl = (last: Suspension | null) => (last?.active ? LIFE_TTL.suspensionActive : LIFE_TTL.suspensionIdle);

/** 內容雜湊：同一次公告只在內容變動時再推播 */
export function suspensionHash(s: Suspension): string {
  const src = s.entries.map((e) => `${e.county}|${e.text}`).join('\n');
  let h = 5381;
  for (let i = 0; i < src.length; i++) h = ((h << 5) + h + src.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** 推播判斷：有影響的縣市且內容和上次推過的不同 */
export function suspensionPush(s: Suspension | null, lastHash: string | null): { key: string; title: string; body: string } | null {
  if (!s?.active) return null;
  const hit = affected(s);
  if (!hit.length) return null;
  const hash = suspensionHash(s);
  if (hash === lastHash) return null;
  return { key: `life.suspension.${hash}`, title: `停班停課公告・${hit.length} 縣市`, body: hit.slice(0, 4).map((e) => `${e.county}${SUSPENSION_LABEL[e.status]}`).join('、') + (hit.length > 4 ? '…' : '') };
}

export async function fetchSuspension(f: LifeFetcher, mode: LifeMode = 'auto'): Promise<LifeResult<Suspension>> {
  const last = (await f.cached<Suspension>('suspension'))?.data ?? null;
  return f.request({ key: 'suspension', source: 'suspension', url: LIFE_SOURCES.suspension.endpoint, ttl: suspensionTtl(last), mode, parse: parseSuspension });
}
