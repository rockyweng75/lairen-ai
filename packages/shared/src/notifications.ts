/** 通知中心（data-model「通知中心」）：本機由資料推導通知，規則（家庭）＋偏好（個人）決定誰收到、怎麼送 */
import type { ModuleKey } from './modules';
import type { Role } from './membership';

export type NotifyCategory = 'Stock' | 'Expiry' | 'Maintenance' | 'Todo' | 'Budget' | 'Vehicle' | 'Loan' | 'Bill';
export type Audience = 'All' | 'Owner' | 'Admin';
export type Delivery = 'Push' | 'Digest' | 'Off';
export type NotifyState = 'Open' | 'Done' | 'Snoozed' | 'Dismissed';

export const NOTIFY_CATEGORIES: readonly NotifyCategory[] = ['Stock', 'Expiry', 'Maintenance', 'Todo', 'Budget', 'Vehicle', 'Loan', 'Bill'];
export const CATEGORY_LABEL: Record<NotifyCategory, string> = { Stock: '庫存不足', Expiry: '即將到期', Maintenance: '設備保養與保固', Todo: '待辦', Budget: '預算', Vehicle: '車輛', Loan: '親友借用', Bill: '繳費' };
/** 親友圈借用（#112）歸在倉管：倉管上鎖時一起遮蔽 */
export const CATEGORY_MODULE: Record<NotifyCategory, ModuleKey> = { Stock: 'inventory', Expiry: 'inventory', Maintenance: 'inventory', Todo: 'plans', Budget: 'ledger', Vehicle: 'vehicle', Loan: 'inventory', Bill: 'ledger' };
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
  Loan: { category: 'Loan', audience: 'All', leadDays: 1 },
  // #81 固定支出：每張帳單有自己的提醒天數（leadDays 不用）；個人帳只給本人
  Bill: { category: 'Bill', audience: 'All', leadDays: null },
};
export const DEFAULT_DELIVERY: Record<NotifyCategory, Delivery> = { Stock: 'Digest', Expiry: 'Push', Maintenance: 'Digest', Todo: 'Push', Budget: 'Digest', Vehicle: 'Digest', Loan: 'Push', Bill: 'Push' };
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
  /** 到期日（YYYY-MM-DD，#109 主動提醒排序用；沒有到期日的不填） */
  due?: string;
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

// ── 親友圈借用提醒（#112） ──

/** 借出（物主端，自家紀錄 circleLoan 狀態「借出中」）或借入（申請者端，物主回覆「借出中」） */
export interface LoanDue {
  /** 借用紀錄（申請）id */
  id: string;
  circle: string;
  itemName: string;
  /** 對方家庭暱稱（借出＝借用的家庭；借入＝物主） */
  nick: string;
  dueDate: string | null;
  itemId?: string;
}
/** 別家申請借我的物品（還沒回覆） */
export interface LoanAsk {
  id: string;
  circle: string;
  itemId: string;
  itemName: string;
  nick: string;
  dueDate?: string | null;
  message?: string;
  at: string;
}
export interface LoanSources { lent: LoanDue[]; borrowed: LoanDue[]; requests: LoanAsk[] }
export const NO_LOANS: LoanSources = { lent: [], borrowed: [], requests: [] };

const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const dueText = (d: number, verb: string) => (d < 0 ? `已逾期 ${-d} 天` : d === 0 ? `今天${verb}` : d === 1 ? `明天${verb}` : `${d} 天後${verb}`);
const add = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/**
 * 借用提醒：借出／借入在到期前 leadDays 天起（含逾期）提醒；借用申請一收到就列在待處理。
 * key 帶到期日：改了到期日是新的一則；歸還（不再是借出中）就消失。沒有到期日的借用不提醒。
 */
export function loanCandidates(src: LoanSources, today: string, leadDays = 1): NotifyCandidate[] {
  const out: NotifyCandidate[] = [];
  const lead = Math.max(0, leadDays);
  const url = (circle: string) => `/circles/${circle}`;
  for (const l of src.lent) {
    if (!l.dueDate || l.dueDate > add(today, lead)) continue;
    const d = dayDiff(today, l.dueDate);
    out.push({
      key: `loan:out:${l.id}:${l.dueDate}`, category: 'Loan', title: `${l.nick}借的「${l.itemName}」${dueText(d, '到期')}`, body: `借給 ${l.nick}・預計 ${md(l.dueDate)} 歸還`,
      action: 'openCircle', actionLabel: '查看借用', date: add(l.dueDate, -lead), due: l.dueDate, owners: [], ref: { circleId: l.circle, loanId: l.id, ...(l.itemId ? { itemId: l.itemId } : {}) }, url: url(l.circle),
    });
  }
  for (const l of src.borrowed) {
    if (!l.dueDate || l.dueDate > add(today, lead)) continue;
    const d = dayDiff(today, l.dueDate);
    out.push({
      key: `loan:in:${l.id}:${l.dueDate}`, category: 'Loan', title: `向${l.nick}借的「${l.itemName}」${dueText(d, '要還')}`, body: `預計 ${md(l.dueDate)} 歸還給 ${l.nick}`,
      action: 'openCircle', actionLabel: '查看借用', date: add(l.dueDate, -lead), due: l.dueDate, owners: [], ref: { circleId: l.circle, loanId: l.id }, url: url(l.circle),
    });
  }
  for (const r of src.requests) {
    out.push({
      key: `loan:req:${r.id}`, category: 'Loan', title: `${r.nick}想借「${r.itemName}」`, body: [r.dueDate ? `預計 ${md(r.dueDate)} 歸還` : '沒填歸還日', r.message].filter(Boolean).join('・'),
      action: 'openCircle', actionLabel: '查看申請', date: today, owners: [], ref: { circleId: r.circle, loanId: r.id, itemId: r.itemId }, url: url(r.circle),
    });
  }
  return out;
}

/** 物品頁的借出狀態文字：「借給 王家・12/05 到期」「借給 王家・已逾期 2 天」 */
export function lentLabel(nick: string | null | undefined, dueDate: string | null | undefined, today: string): { text: string; overdue: boolean } {
  const who = `借給 ${nick || '親友'}`;
  if (!dueDate) return { text: `${who}・沒有約定歸還日`, overdue: false };
  const d = dayDiff(today, dueDate);
  return { text: d < 0 ? `${who}・已逾期 ${-d} 天（${md(dueDate)} 到期）` : `${who}・${md(dueDate)} 到期`, overdue: d < 0 };
}
