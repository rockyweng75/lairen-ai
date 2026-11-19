/** 通知中心（data-model「通知中心」）：本機由資料推導通知，規則（家庭）＋偏好（個人）決定誰收到、怎麼送 */
import type { ModuleKey } from './modules';
import type { Role } from './membership';

export type NotifyCategory = 'Stock' | 'Expiry' | 'Maintenance' | 'Todo' | 'Budget' | 'Vehicle';
export type Audience = 'All' | 'Owner' | 'Admin';
export type Delivery = 'Push' | 'Digest' | 'Off';
export type NotifyState = 'Open' | 'Done' | 'Snoozed' | 'Dismissed';

export const NOTIFY_CATEGORIES: readonly NotifyCategory[] = ['Stock', 'Expiry', 'Maintenance', 'Todo', 'Budget', 'Vehicle'];
export const CATEGORY_LABEL: Record<NotifyCategory, string> = { Stock: '庫存不足', Expiry: '即將到期', Maintenance: '設備保養', Todo: '待辦', Budget: '預算', Vehicle: '車輛' };
export const CATEGORY_MODULE: Record<NotifyCategory, ModuleKey> = { Stock: 'inventory', Expiry: 'inventory', Maintenance: 'inventory', Todo: 'plans', Budget: 'ledger', Vehicle: 'vehicle' };
export const AUDIENCE_LABEL: Record<Audience, string> = { All: '全家', Owner: '負責人', Admin: '管理者' };
export const DELIVERY_LABEL: Record<Delivery, string> = { Push: '推播', Digest: '每日摘要', Off: '關閉' };

export interface NotifyRule { category: NotifyCategory; audience: Audience; leadDays: number | null }
export const DEFAULT_RULES: Record<NotifyCategory, NotifyRule> = {
  Stock: { category: 'Stock', audience: 'All', leadDays: null },
  Expiry: { category: 'Expiry', audience: 'All', leadDays: 3 },
  Maintenance: { category: 'Maintenance', audience: 'All', leadDays: 7 },
  Todo: { category: 'Todo', audience: 'Owner', leadDays: 0 },
  Budget: { category: 'Budget', audience: 'Admin', leadDays: null },
  Vehicle: { category: 'Vehicle', audience: 'All', leadDays: 30 },
};
export const DEFAULT_DELIVERY: Record<NotifyCategory, Delivery> = { Stock: 'Digest', Expiry: 'Push', Maintenance: 'Digest', Todo: 'Push', Budget: 'Digest', Vehicle: 'Digest' };
export interface NotifySettings {
  quietFrom: string | null;
  quietTo: string | null;
  digestTime: string;
  /** 「前一天晚上」提醒的時間（個人，未設定 20:00） */
  eveningTime?: string;
}
export const DEFAULT_EVENING = '20:00';
export const DEFAULT_SETTINGS: NotifySettings = { quietFrom: '22:00', quietTo: '07:00', digestTime: '08:00', eveningTime: DEFAULT_EVENING };

/** 由資料推導出的通知（key 決定同一則；條件改變會產生新的 key） */
export interface NotifyCandidate {
  key: string;
  category: NotifyCategory;
  title: string;
  body: string;
  /** 主要動作代碼與文字（最多一個） */
  action: string | null;
  actionLabel: string | null;
  /** 何時開始通知（YYYY-MM-DD），用於排序與推播時間 */
  date: string;
  /**
   * 指定的提醒時刻（毫秒，家庭計劃提醒、車輛預約）：有值時推播在這個時間（勿擾延後）送出，
   * 不併入每日摘要；null＝使用者選「不提醒」，只出現在通知中心、不推播；未設定＝依類別的推播／摘要
   */
  at?: number | null;
  /** 點推播要開的畫面（未設定＝通知中心） */
  url?: string;
  /** Owner 對象：負責的成員（空＝全家） */
  owners: string[];
  ref: Record<string, string>;
}
export interface NotifyStateRow { key: string; state: NotifyState; readAt: string | null; snoozeUntil: string | null }

export function audienceIncludes(audience: Audience, me: { id: string; role: Role }, owners: string[]): boolean {
  if (audience === 'All') return true;
  if (audience === 'Admin') return me.role === 'Admin';
  return owners.length === 0 || owners.includes(me.id);
}

export interface NotifyView extends NotifyCandidate { read: boolean; module: ModuleKey }

/** 我看得到的通知：依規則對象過濾，完成／略過隱藏，明天再提醒到時間才出現 */
export function visibleNotifications(cands: NotifyCandidate[], rules: Record<NotifyCategory, NotifyRule>, states: Map<string, NotifyStateRow>, me: { id: string; role: Role }, nowIso: string): NotifyView[] {
  const out: NotifyView[] = [];
  for (const c of cands) {
    if (!audienceIncludes(rules[c.category].audience, me, c.owners)) continue;
    const st = states.get(c.key);
    if (st?.state === 'Done' || st?.state === 'Dismissed') continue;
    if (st?.state === 'Snoozed' && st.snoozeUntil && st.snoozeUntil > nowIso) continue;
    out.push({ ...c, read: !!st?.readAt && st.state !== 'Snoozed', module: CATEGORY_MODULE[c.category] });
  }
  return out.sort((a, b) => Number(a.read) - Number(b.read) || a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
}

// ── 時間（台北時區，分鐘） ──
const TZ = 8 * 60;
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const localMin = (ms: number) => Math.floor(((ms / 60000 + TZ) % 1440 + 1440) % 1440);
const localDayStart = (ms: number) => ms - localMin(ms) * 60000 - (ms % 60000);

export function inQuiet(ms: number, s: NotifySettings): boolean {
  if (!s.quietFrom || !s.quietTo) return false;
  const m = localMin(ms);
  const f = toMin(s.quietFrom);
  const t = toMin(s.quietTo);
  return f <= t ? m >= f && m < t : m >= f || m < t;
}
/** 勿擾時段內的時間延到勿擾結束 */
export function afterQuiet(ms: number, s: NotifySettings): number {
  if (!inQuiet(ms, s)) return ms;
  const day = localDayStart(ms);
  let end = day + toMin(s.quietTo!) * 60000;
  if (end <= ms) end += 86400000;
  return end;
}
/** 下一次摘要時間（嚴格晚於 now） */
export function nextDigest(ms: number, s: NotifySettings): number {
  let at = localDayStart(ms) + toMin(s.digestTime) * 60000;
  if (at <= ms) at += 86400000;
  return at;
}
/** 某日（台北）的某時刻（毫秒） */
export const dateAt = (iso: string, hhmm: string) => Date.parse(`${iso}T00:00:00Z`) - TZ * 60000 + toMin(hhmm) * 60000;

export interface PlannedPush { id: string; at: number; title: string; body: string; keys: string[]; url?: string }

/**
 * 推播計畫：Push 類別每則一個推播（不早於通知日的摘要時間，避開勿擾）；
 * Digest 類別合併成下一次摘要時間的一則；Off 不送。已送過的 key 不重送。
 * 有指定提醒時刻（at）的不論推播或摘要都準時送（Off 仍不送）；at 為 null（不提醒）不推播。
 */
export function planDeliveries(list: NotifyView[], prefs: Record<NotifyCategory, Delivery>, s: NotifySettings, nowMs: number, delivered: Set<string>): PlannedPush[] {
  const out: PlannedPush[] = [];
  const digest: NotifyView[] = [];
  for (const n of list) {
    if (n.read || delivered.has(n.key)) continue;
    if (n.at === null) continue;
    const d = prefs[n.category];
    if (d === 'Off') continue;
    // 指定時刻的提醒（家庭計劃、車輛預約）準時送出，不等摘要
    if (n.at !== undefined) {
      out.push({ id: n.key, at: afterQuiet(Math.max(nowMs, n.at), s), title: n.title, body: n.body, keys: [n.key], ...(n.url ? { url: n.url } : {}) });
      continue;
    }
    if (d === 'Digest') { digest.push(n); continue; }
    const at = afterQuiet(Math.max(nowMs, dateAt(n.date, s.digestTime)), s);
    out.push({ id: n.key, at, title: n.title, body: n.body, keys: [n.key] });
  }
  if (digest.length) {
    const at = afterQuiet(nextDigest(nowMs, s), s);
    const head = digest.slice(0, 3).map((n) => n.title).join('、');
    out.push({ id: `digest:${at}`, at, title: `今日摘要：${digest.length} 則提醒`, body: digest.length > 3 ? `${head} 等 ${digest.length} 則` : head, keys: digest.map((n) => n.key) });
  }
  return out.sort((a, b) => a.at - b.at);
}
