import {
  APP_FN_LIFE_KINDS, buildAppFnSnapshot, contactCategoryLabel, LEDGER_CATEGORIES, calendarItems, appFnOpenModules, importAppFnInbox, locationPath, nextOccurrence, normalizeAppFnSettings, pushAppFnLog, todayTaipei,
  type AppFnLifeKind, type AppFnLogEntry, type AppFnSearchRow, type AppFnSettings, type AppFnSnapshot, type AppFnSource, type AppFnUpcomingRow, type LifeTopic, type LinkResult,
} from '@home/shared';
import { appFnBridge } from '../features/appFunctions/bridge';
import { billViews } from '../modules/ledger/bills';
import { calSource } from '../modules/plans/calendarSync';
import { anniversaries } from '../modules/plans/anniversaries';
import { contactViews } from './contacts';
import { dueViews } from './history';
import { itemViews, locationNodes } from '../modules/inventory/data';
import { entryViews } from '../modules/ledger/data';
import { liveRows, type SyncState } from './sync';
import { vehicles } from '../modules/vehicle/data';
import { lifeAnswer } from '../modules/life/answer';
import { enabledModuleKeys } from './modules';
import { persist } from './persist';

/**
 * issue 111：讓手機 AI（Android AppFunctions）使用來人——App 端。
 * 設定與存取紀錄只存在這台裝置（persist），不寫變更紀錄、不同步。
 * App 把過濾後的快照交給原生殼；手機 AI 的寫入先進收件匣，打開 App 後重新驗證、變成確認卡。
 */
export const APP_FN_SETTINGS_KEY = 'appfn.settings';
export const APP_FN_LOG_KEY = 'appfn.log';

export async function loadAppFnSettings(): Promise<AppFnSettings> {
  return normalizeAppFnSettings(await persist.read(APP_FN_SETTINGS_KEY).catch(() => null));
}
const listeners = new Set<(s: AppFnSettings) => void>();
export const onAppFnSettings = (cb: (s: AppFnSettings) => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
export async function saveAppFnSettings(s: AppFnSettings): Promise<void> {
  const v = normalizeAppFnSettings(s);
  await persist.write(APP_FN_SETTINGS_KEY, v);
  listeners.forEach((cb) => cb(v));
}

export async function loadAppFnLog(): Promise<AppFnLogEntry[]> {
  const v = await persist.read<AppFnLogEntry[]>(APP_FN_LOG_KEY).catch(() => null);
  return Array.isArray(v) ? v : [];
}
export async function clearAppFnLog(): Promise<void> { await persist.write(APP_FN_LOG_KEY, []); }

/** 把原生殼記下的呼叫併進存取紀錄（紀錄關閉時丟掉） */
export async function mergeAppFnLog(settings: AppFnSettings): Promise<AppFnLogEntry[]> {
  const raw = await appFnBridge.takeLog().catch(() => '');
  const add: AppFnLogEntry[] = [];
  for (const line of raw.split('\n')) {
    try {
      const o = JSON.parse(line) as Partial<AppFnLogEntry>;
      if (typeof o.fn === 'string' && typeof o.at === 'string' && typeof o.result === 'string') add.push({ fn: o.fn.slice(0, 20), at: o.at.slice(0, 30), caller: String(o.caller ?? '').slice(0, 120), result: o.result as AppFnLogEntry['result'] });
    } catch { /* 略過壞行 */ }
  }
  const log = await loadAppFnLog();
  if (!add.length) return log;
  const next = pushAppFnLog(log, add, settings);
  await persist.write(APP_FN_LOG_KEY, next);
  return next;
}

const LIFE_TOPIC: Record<AppFnLifeKind, LifeTopic> = { weather: 'weather', oil: 'oil', invoice: 'invoice', suspension: 'suspension', holiday: 'holiday' };
const UPCOMING_DAYS = 30;
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/**
 * 從本機資料整理快照原始內容（純同步部分）：庫存與位置、搜尋列（只共用帳、只共用聯絡人）、30 天內的事。
 * 金額在 buildAppFnSnapshot 再去掉一次；個人帳、私人聯絡人不讀。
 */
export function appFnSource(s: SyncState, today: string, me: string | null): Omit<AppFnSource, 'life'> {
  const nodes = locationNodes(s);
  const stock = itemViews(s).filter((i) => i.trackingType !== 'Asset').map((i) => ({ name: i.name, qty: i.stock, unit: i.baseUnit, place: locationPath(nodes, i.defaultLocationId) || null, tags: i.tags }));
  // 搜尋列：本機搜尋的主要範圍（物品、設備、共用帳、共用固定支出、行程、紀念日、車輛、共用聯絡人；電子寵物、出席調查、存錢目標不提供）；查詢由原生殼做
  const search: AppFnSearchRow[] = [];
  for (const i of itemViews(s)) search.push({ m: 'inventory', kind: i.trackingType === 'Asset' ? '設備' : '物品', title: i.name, sub: i.trackingType === 'Asset' ? '' : `還有 ${Math.round(i.stock * 100) / 100} ${i.baseUnit}` });
  for (const e of entryViews(s, null, () => null)) {
    const cat = LEDGER_CATEGORIES.find((c) => c.key === e.category)?.name ?? '';
    search.push({ m: 'ledger', kind: '帳目', title: e.note || cat, sub: e.date.replace(/-/g, '/') });
  }
  for (const b of billViews(s, null, null)) search.push({ m: 'ledger', kind: '固定支出', title: b.name, sub: `每期 ${b.dueDay} 日` });
  for (const p of liveRows<{ title: string; startDate: string }>(s, 'planEvent')) search.push({ m: 'plans', kind: '行程', title: p.title, sub: p.startDate.replace(/-/g, '/') });
  for (const a of anniversaries(s)) search.push({ m: 'plans', kind: '紀念日', title: a.name, sub: `${a.lunar ? '農曆 ' : ''}${a.month}/${a.day}` });
  for (const v of vehicles(s)) search.push({ m: 'vehicle', kind: '車輛', title: v.name, sub: '' });
  const contacts = contactViews(s, me, () => null).filter((c) => !c.private);
  for (const c of contacts) search.push({ m: 'contacts', kind: '聯絡人', title: c.name, sub: contactCategoryLabel(c.category) });
  const upcoming: AppFnUpcomingRow[] = [];
  const to = addDays(today, UPCOMING_DAYS);
  for (const d of dueViews(s, today)) {
    if (d.date > to) continue;
    upcoming.push({ m: d.kind === 'vehicle' ? 'vehicle' : 'inventory', date: d.date, title: d.kind === 'expiry' ? `${d.title}到期` : d.title });
  }
  for (const b of billViews(s, null, null)) {
    if (b.vehicleOff) continue;
    const n = nextOccurrence(b, today, null);
    if (n && n.date <= to) upcoming.push({ m: 'ledger', date: n.date, title: `繳${b.name}` });
  }
  if (me) {
    for (const it of calendarItems(calSource(s, me, today), { plans: true, anniversaries: true, trips: true, bookings: false })) {
      const d = it.start.slice(0, 10);
      if (d >= today && d <= to) upcoming.push({ m: 'plans', date: it.allDay ? d : it.start.replace('T', ' '), title: it.title });
    }
  }
  return { stock, search, upcoming };
}

/** 生活資訊：只讀已下載的快取（不發請求），組成一句話 */
async function lifeLines(today: string): Promise<AppFnSource['life']> {
  const out: AppFnSource['life'] = {};
  for (const k of APP_FN_LIFE_KINDS) {
    try {
      const a = await lifeAnswer(LIFE_TOPIC[k], null, today);
      if (!/^還沒有/.test(a.text)) out[k] = a.text;
    } catch { /* 沒有快取 */ }
  }
  return out;
}

/** 依目前設定與上鎖狀態重寫快照（關閉時寫空快照，原生殼就會拒絕） */
export async function writeAppFnSnapshot(s: SyncState, opts: { me: string | null; locked: readonly string[]; settings: AppFnSettings; now?: Date }): Promise<AppFnSnapshot | null> {
  if (!appFnBridge.supported) return null;
  const today = todayTaipei();
  const open = appFnOpenModules(opts.settings, { enabled: enabledModuleKeys(s), locked: opts.locked });
  const base = opts.settings.enabled && open.length ? appFnSource(s, today, opts.me) : { stock: [], search: [], upcoming: [] };
  const life = open.includes('life') ? await lifeLines(today) : {};
  const snap = buildAppFnSnapshot({ ...base, life }, open, { enabled: opts.settings.enabled, today, at: (opts.now ?? new Date()).toISOString() });
  await appFnBridge.writeSnapshot(JSON.stringify(snap));
  return snap;
}

/** 打開 App 時取出收件匣：重新驗證後回傳要顯示的確認卡（連結指令結果） */
export async function drainAppFnInbox(s: SyncState, opts: { locked: readonly string[]; settings: AppFnSettings }): Promise<{ links: LinkResult[]; rejected: number }> {
  if (!appFnBridge.supported) return { links: [], rejected: 0 };
  const raw = await appFnBridge.takeInbox().catch(() => '');
  if (!raw.trim()) return { links: [], rejected: 0 };
  const r = importAppFnInbox(raw, opts.settings, { enabled: enabledModuleKeys(s), locked: opts.locked, now: new Date().toISOString() });
  return { links: r.accepted.map((a) => a.link), rejected: r.rejected };
}
