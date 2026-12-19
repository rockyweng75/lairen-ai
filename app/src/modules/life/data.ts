import {
  addDays, afterQuiet, fetchDiagMessage, cachedDraws, checkPeriod, claimReminderDue, claimWindow, createLifeFetcher, periodLabel, suspensionHash, suspensionPush,
  type LocalInvoice, type RecallItem, type Suspension, planLifePushes, weatherKey, weatherPushes, type Forecast, type NotifySettings, type PlannedPush, DEFAULT_LIFE_SETTINGS, todayTaipei, platformOfUrl,
  type LifeEvent, type LifeFetch, type LifeKeys, type LifeSettings, type LifeStore, type StockLike, withGpsLocation, withoutGpsLocation,
} from '@home/shared';
import { Platform } from 'react-native';
import { diag } from '../../data/diagLog';
import { recordSubscriptionUsage, subscriptionUrl } from '../../data/entitlement';
import { itemViews, type TxRow } from '../inventory/data';
import { persist } from '../../data/persist';
import { loadGps } from '../../data/gps';
import { readSecret, writeSecret } from '../../data/secrets';
import { emitOwnKeyChange, loadKeyShare, mergeLifeKeys, onKeyShareChange, usableShares } from '../../data/keyShare';
import { itemsInRange } from '../plans/data';
import { liveRows, type SyncState } from '../../data/sync';
import { allBookings, vehicles } from '../vehicle/data';

/**
 * 生活資訊（#46）App 端：設定、選用金鑰、快取都只存在這台裝置（不寫進變更紀錄、不同步、預設不分享給家人）。
 * 所有對外請求都經過 @home/shared 的 lifeFetcher（快取、預算、去重、退避）；模組停用時不發任何查詢。
 */
export const LIFE_SETTINGS_KEY = 'life.settings';
export const LIFE_KEYS_KEY = 'life.keys';

/** persist 存 JSON：這裡把字串原樣當成 JSON 字串存 */
export const lifeStore: LifeStore = {
  get: (k) => persist.read<string>(k),
  set: (k, v) => persist.write(k, v),
};

let moduleOn = false;
/** 生活資訊模組是否啟用（由畫面與排程依家庭設定更新） */
export const setLifeEnabled = (on: boolean) => { moduleOn = on; };
export const isLifeEnabled = () => moduleOn;

/**
 * #87：App 啟動與首次設定期間不發任何生活資訊請求（含不受模組開關影響的辦公日曆）。
 * 首頁畫好且互動結束後由 _layout 的 Gate 呼叫 setLifeNetworkReady(true)（見 lifeRefresh.ts markLifeReady）。
 */
let networkReady = false;
export const setLifeNetworkReady = (v: boolean) => { networkReady = v; };
export const isLifeNetworkReady = () => networkReady;

const isOnline = () => {
  if (Platform.OS !== 'web') return true; // 手機版沒有連線狀態套件：失敗時由 lifeFetcher 退避
  try {
    return globalThis.navigator?.onLine !== false;
  } catch {
    return true;
  }
};

const realFetch: LifeFetch = async (url, init) => {
  const r = await fetch(url, init);
  return { status: r.status, headers: { get: (k) => r.headers.get(k) }, text: () => r.text() };
};

/** 送到訂閱代理的請求依平台記用量（依各平台計費規則估算） */
const onResponse = ({ url, bytes }: { url: string; bytes: number }) => {
  const platform = platformOfUrl(url, subscriptionUrl());
  if (platform) void recordSubscriptionUsage(platform, todayTaipei().slice(0, 7), bytes);
};

/** 辦公日曆（國定假日、補班）給家庭計劃月曆用：不論生活資訊模組是否開啟都會抓（一年最多 2 次，#83） */
const baseFetcher = createLifeFetcher({ fetch: realFetch, store: lifeStore, isOnline, enabled: () => moduleOn, alwaysOn: ['calendar'], onResponse, ready: () => networkReady });

/**
 * #86 診斷日誌：每次請求記來源、狀態（fresh／cached／error http-503…）與耗時，不記網址與回應內容。
 * 只讀快取（cacheOnly）與模組停用不記（畫面每次重繪都會讀，太吵）。在 App 端包裝，不改 @home/shared 的 lifeFetcher。
 */
export const lifeFetcher: typeof baseFetcher = {
  ...baseFetcher,
  async request(req) {
    const t0 = Date.now();
    const r = await baseFetcher.request(req);
    if (req.mode !== 'cacheOnly' && r.status !== 'disabled') {
      diag('fetch', r.status === 'error' ? 'warn' : 'info', fetchDiagMessage({ source: req.source, status: r.status, error: r.error, ms: Date.now() - t0 }));
    }
    return r;
  },
};

// ── 變動通知（畫面與推播排程只讀快取，資料更新後重算） ──
const listeners = new Set<() => void>();
export const onLifeChange = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
export const emitLifeChange = () => listeners.forEach((cb) => cb());
// 家人分享的金鑰有變（收到、撤銷、關閉使用）：重算；這台沒有自己的 TDX 金鑰時清掉用分享金鑰換來的權杖快取
onKeyShareChange(() => {
  void loadLifeKeys().then((own) => (own.tdx ? null : persist.write('life.cache.tdx.token', null))).catch(() => null);
  emitLifeChange();
});

/** 生活資訊設定；#92 開啟「目前位置」時，目前位置排在地點第一個（它只存在 life.gps，不寫進 life.settings） */
export async function loadLifeSettings(): Promise<LifeSettings> {
  const s = await persist.read<LifeSettings>(LIFE_SETTINGS_KEY).catch(() => null);
  const merged = { ...DEFAULT_LIFE_SETTINGS, ...(s ?? {}) };
  const manual = withoutGpsLocation(merged.locations);
  return { ...merged, locations: withGpsLocation(manual.length ? manual : DEFAULT_LIFE_SETTINGS.locations, await loadGps()) };
}
export async function saveLifeSettings(s: LifeSettings) {
  await persist.write(LIFE_SETTINGS_KEY, { ...s, locations: withoutGpsLocation(s.locations) });
  emitLifeChange();
}
/** 選用金鑰：只存在裝置的加密區 life.keys（網頁版預設只存本次工作階段） */
export async function loadLifeKeys(): Promise<LifeKeys> {
  return (await readSecret<LifeKeys>(LIFE_KEYS_KEY).catch(() => null)) ?? {};
}
/**
 * #93 實際使用的金鑰：自己的優先，沒有才用家人分享的（這台關閉「使用家人分享的金鑰」時不用）。
 * 設定表單要用 loadLifeKeys（自己的），不能把家人分享的存成自己的。
 */
export async function loadEffectiveLifeKeys(): Promise<{ keys: LifeKeys; own: LifeKeys; sharedBy: Partial<Record<'tdx' | 'cwa' | 'openMeteo', string>> }> {
  const own = await loadLifeKeys();
  const ks = await loadKeyShare().catch(() => null);
  if (!ks) return { keys: own, own, sharedBy: {} };
  return { own, ...mergeLifeKeys(own, usableShares(ks, ks.householdId)) };
}
export async function saveLifeKeys(k: LifeKeys) {
  await writeSecret(LIFE_KEYS_KEY, k);
  emitOwnKeyChange();
  emitLifeChange();
}

/** 失敗原因 → 畫面文字 */
export function lifeErrorText(error: string | undefined, platform: string = Platform.OS): string {
  if (!error) return '';
  if (error === 'network') return platform === 'web' ? '網頁版無法連線，請用手機 App' : '連不上資料來源，稍後再試';
  if (error === 'timeout') return '資料來源回應太慢，稍後自動再試';
  if (error === 'unauthorized') return '金鑰無效、已過期，或解鎖已失效';
  if (error === 'needKey') return '需要金鑰，或改用訂閱線上平台（設定 → 資料來源）';
  if (error === 'locked') return '尚未訂閱（設定 → 資料來源）';
  if (error === 'subscriptionUnavailable') return '訂閱平台尚未開通，暫時請用自己的金鑰';
  if (error === 'parse') return '資料格式改變，暫時無法顯示';
  if (error === 'http-429') return '請求太頻繁，稍後自動再試';
  return '資料來源暫時無法使用';
}

/** 未來 7 天的行程、預約採購、車輛預約（降雨提醒用） */
export function lifeEvents(s: SyncState, today = todayTaipei()): Array<LifeEvent & { occurrence?: string }> {
  const to = addDays(today, 6);
  const out: Array<LifeEvent & { occurrence?: string }> = [];
  for (const x of itemsInRange(s, today, to, null)) {
    if (x.done) continue;
    const shopping = x.event.source?.kind === 'shopping';
    // 待辦只看預約採購；行程全部
    if (x.event.kind === 'Todo' && !shopping) continue;
    out.push({ id: x.event.id, kind: shopping ? 'shopping' : 'plan', title: x.event.title, date: x.date, time: x.event.allDay ? null : x.event.startTime, occurrence: x.occurrence });
  }
  const names = new Map(vehicles(s).map((v) => [v.id, v.name]));
  for (const b of allBookings(s)) {
    const date = b.start.slice(0, 10);
    if (b.cancelled || b.kind !== 'Use' || date < today || date > to) continue;
    out.push({ id: b.id, kind: 'booking', title: `用車・${names.get(b.vehicleId) ?? '車輛'}`, date, time: b.start.slice(11, 16) });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** 防災物品、除濕盒存量比對用 */
export function stockList(s: SyncState): StockLike[] {
  return itemViews(s).filter((i) => i.trackingType !== 'Asset').map((i) => ({ id: i.id, name: i.name, stock: i.stock, safetyStock: i.safetyStock ?? null, tags: i.tags }));
}

/** #64 節日採購建議用：近兩年的入庫（採購）紀錄（只有名稱、單位與日期；倉管上鎖時呼叫端傳空陣列） */
export function purchaseList(s: SyncState, today: string): Array<{ itemId: string; name: string; unit: string; date: string }> {
  const items = new Map(itemViews(s).map((i) => [i.id, i]));
  const since = `${Number(today.slice(0, 4)) - 2}${today.slice(4)}`;
  const out: Array<{ itemId: string; name: string; unit: string; date: string }> = [];
  for (const t of liveRows<TxRow>(s, 'transaction')) {
    if (t.type !== 'In') continue;
    const it = items.get(t.itemId);
    const date = t.occurredOn ?? t.createdAt.slice(0, 10);
    if (!it || date < since) continue;
    out.push({ itemId: it.id, name: it.name, unit: t.inputUnit || it.baseUnit, date });
  }
  return out;
}

/** 家裡車輛的油品（依車種：汽油車預設 95；機車 92；電動車不顯示） */
export function vehicleFuels(s: SyncState): Array<{ name: string; fuel: '92' | '95' | null }> {
  return liveRows<{ name: string; kind: string; isDeleted: boolean }>(s, 'vehicle').map((v) => ({ name: v.name, fuel: v.kind === 'EV' || v.kind === 'EMotorcycle' ? null : v.kind === 'Motorcycle' ? '92' : '95' }));
}

/** 生活資訊推播（降雨、大雨強風）：模組啟用且設定開啟時，由快取的早上預報計算 */
export async function lifePushes(s: SyncState, enabled: boolean, settings: NotifySettings, nowMs: number, delivered: Set<string>): Promise<PlannedPush[]> {
  if (!enabled) return [];
  const st = await loadLifeSettings();
  const home = st.locations[0];
  if (st.push === false || !home) return [];
  const f = (await lifeFetcher.cached<Forecast>(weatherKey(home)))?.data ?? null;
  const today = todayTaipei(new Date(nowMs));
  return planLifePushes(weatherPushes(f, today, lifeEvents(s, today)), today, settings.digestTime, nowMs, delivered, (ms) => afterQuiet(ms, settings));
}

// ── #49 發票對獎、回收警示（只在手機上比對，不上傳） ──

interface InvoiceRowLite { id: string; number: string; date?: string | null; operationId?: string | null }
interface PurchaseLite { id: string; operationId: string; date: string; store: string | null; ownerUserId: string | null }

/**
 * 手機上的發票（掃發票、採購紀錄）：全家共用的都對；個人帳的只有本人裝置對。
 */
export function localInvoices(s: SyncState, me: string | null): LocalInvoice[] {
  const purchases = new Map(liveRows<PurchaseLite>(s, 'purchase').map((p) => [p.operationId, p]));
  const out: LocalInvoice[] = [];
  for (const i of liveRows<InvoiceRowLite>(s, 'invoice')) {
    const p = i.operationId ? purchases.get(i.operationId) : undefined;
    if (p?.ownerUserId && p.ownerUserId !== me) continue;
    const date = i.date ?? p?.date;
    if (!date || !i.number) continue;
    out.push({ id: i.id, number: i.number, date: date.slice(0, 10), store: p?.store ?? null, purchaseId: p?.id ?? null, personal: !!p?.ownerUserId });
  }
  return out;
}

/** 已領獎（只存在裝置；記收入時一併寫家計簿） */
export const LIFE_CLAIMED_KEY = 'life.invoiceClaimed';
export const loadClaimed = async () => (await persist.read<Record<string, string>>(LIFE_CLAIMED_KEY).catch(() => null)) ?? {};
export async function setClaimed(ids: string[], entryId: string | null) {
  const cur = await loadClaimed();
  for (const id of ids) { if (entryId) cur[id] = entryId; else delete cur[id]; }
  await persist.write(LIFE_CLAIMED_KEY, cur);
  emitLifeChange();
}

/** 回收警示「不是這個」（公告 id:物品 id，只存在裝置） */
export const LIFE_RECALL_IGNORED_KEY = 'life.recallIgnored';
export const loadRecallIgnored = async () => new Set((await persist.read<string[]>(LIFE_RECALL_IGNORED_KEY).catch(() => null)) ?? []);
export async function setRecallIgnored(key: string, ignored: boolean) {
  const cur = await loadRecallIgnored();
  if (ignored) cur.add(key); else cur.delete(key);
  await persist.write(LIFE_RECALL_IGNORED_KEY, [...cur]);
  emitLifeChange();
}

/** 回收比對用的物品（耗材名稱與綁定條碼） */
export function recallItems(s: SyncState): RecallItem[] {
  const codes = new Map<string, string[]>();
  for (const b of liveRows<{ itemId: string; barcode: string }>(s, 'itemBarcode')) (codes.get(b.itemId) ?? codes.set(b.itemId, []).get(b.itemId)!).push(b.barcode);
  return itemViews(s).filter((i) => i.trackingType === 'Consumable').map((i) => ({ id: i.id, name: i.name, barcodes: codes.get(i.id) ?? [] }));
}

const LIFE_PUSH_STATE = 'life.pushState';

/**
 * #49 推播：中獎（每期一次）、領獎期限前 14 天（每期一次）、停班停課新公告（內容變動才再推）。只讀快取。
 */
export async function lifePushes49(s: SyncState, me: string | null, nowMs: number, delivered: Set<string>): Promise<PlannedPush[]> {
  const today = todayTaipei(new Date(nowMs));
  const out: PlannedPush[] = [];
  const draws = await cachedDraws(lifeFetcher);
  const claimed = await loadClaimed();
  const invoices = localInvoices(s, me);
  for (const d of draws) {
    const r = checkPeriod(d, invoices);
    const open = r.wins.filter((w) => !claimed[w.id]);
    if (!open.length) continue;
    const total = open.reduce((n, w) => n + w.amount, 0);
    const k1 = `life.invoice.${d.period}`;
    if (!delivered.has(k1) && today <= claimWindow(d.period).to) out.push({ id: k1, at: nowMs, title: `發票中獎 ${open.length} 張・共 $${total.toLocaleString('en-US')}`, body: `${periodLabel(d.period)}，領獎到 ${claimWindow(d.period).to.replace(/-/g, '/')}`, keys: [k1], url: '/life/invoice' });
    const k2 = `life.claim.${d.period}`;
    if (!delivered.has(k2) && claimReminderDue(d.period, today)) out.push({ id: k2, at: nowMs, title: '發票領獎期限快到了', body: `${periodLabel(d.period)} 還有 ${open.length} 張沒領，期限 ${claimWindow(d.period).to.replace(/-/g, '/')}`, keys: [k2], url: '/life/invoice' });
  }
  const sus = (await lifeFetcher.cached<Suspension>('suspension'))?.data ?? null;
  const st = (await persist.read<{ suspension?: string }>(LIFE_PUSH_STATE).catch(() => null)) ?? {};
  const p = suspensionPush(sus, st.suspension ?? null);
  if (p && !delivered.has(p.key)) {
    out.push({ id: p.key, at: nowMs, title: p.title, body: p.body, keys: [p.key], url: '/life/suspension' });
    await persist.write(LIFE_PUSH_STATE, { ...st, suspension: suspensionHash(sus!) });
  }
  return out;
}
