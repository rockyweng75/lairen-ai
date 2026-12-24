import { cleanLinkText, LINK_LIMITS, parseLairenLink, type LinkResult } from '../deeplink';

/**
 * issue 111：Android AppFunctions——讓手機上的系統 AI（Gemini 等）呼叫來人。
 *
 * 全程在手機上，不經伺服器。App 開著時把「已過濾的快照」交給原生殼；手機 AI 呼叫時：
 * - 唯讀函式只從快照回答（最小必要欄位：不含價格、金鑰、同步設定、個人帳）
 * - 寫入函式只放進「收件匣」，打開 App 後重新驗證、變成確認卡，使用者按確認才經 mutations 寫入
 * 這裡是純函式（原生殼的回答邏輯與 answerAppFn 對齊，見 docs/security.md）。
 */

/** 可授權給手機 AI 的模組（個人帳、電子寵物不提供；上鎖模組即使授權也拒絕） */
export const APP_FN_MODULES = ['inventory', 'life', 'plans', 'ledger', 'vehicle', 'contacts'] as const;
export type AppFnModule = (typeof APP_FN_MODULES)[number];
export const APP_FN_MODULE_LABEL: Record<AppFnModule, string> = { inventory: '居家倉管', life: '生活資訊', plans: '家庭計劃', ledger: '家計簿（共用帳）', vehicle: '車輛管理', contacts: '通訊錄' };
/** 預設授權：倉管、生活資訊、家庭計劃；家計簿、車輛、通訊錄要另外打開 */
export const APP_FN_DEFAULT_MODULES: readonly AppFnModule[] = ['inventory', 'life', 'plans'];

export const APP_FN_LIFE_KINDS = ['weather', 'oil', 'invoice', 'suspension', 'holiday'] as const;
export type AppFnLifeKind = (typeof APP_FN_LIFE_KINDS)[number];

export const APP_FN_NAMES = ['queryStock', 'searchAll', 'lifeInfo', 'upcoming', 'recordExpense', 'recordPurchase', 'markUsed', 'addShopping', 'addPlan'] as const;
export type AppFnName = (typeof APP_FN_NAMES)[number];

type ParamSpec =
  | { type: 'text'; max: number; required?: boolean }
  | { type: 'number'; min: number; max: number; required?: boolean; int?: boolean }
  | { type: 'enum'; values: readonly string[]; required?: boolean }
  | { type: 'date'; required?: boolean }
  | { type: 'time'; required?: boolean };

export interface AppFnDef {
  name: AppFnName;
  kind: 'read' | 'write';
  /** 需要授權的模組；null＝依結果逐列過濾（searchAll、upcoming） */
  module: AppFnModule | null;
  /** 給手機 AI 看的說明（也是設定頁與說明頁的文字） */
  title: string;
  params: Record<string, ParamSpec>;
}

const T = (max: number, required = false): ParamSpec => ({ type: 'text', max, required });

/** 與 #108 意圖、#110 連結指令共用：寫入一律轉成連結指令，走同一個確認卡流程 */
export const APP_FN_DEFS: Record<AppFnName, AppFnDef> = {
  queryStock: { name: 'queryStock', kind: 'read', module: 'inventory', title: '查物品庫存與放在哪裡', params: { item: T(LINK_LIMITS.item, true) } },
  searchAll: { name: 'searchAll', kind: 'read', module: null, title: '搜尋物品、共用帳目與固定支出、行程與紀念日、車輛、聯絡人', params: { q: T(LINK_LIMITS.q, true) } },
  lifeInfo: { name: 'lifeInfo', kind: 'read', module: 'life', title: '天氣、油價、發票、停班課、放假（已下載的資料）', params: { kind: { type: 'enum', values: APP_FN_LIFE_KINDS, required: true } } },
  upcoming: { name: 'upcoming', kind: 'read', module: null, title: '近期到期、繳費、行程、保養', params: { days: { type: 'number', min: 1, max: 30, int: true } } },
  recordExpense: { name: 'recordExpense', kind: 'write', module: 'ledger', title: '記一筆支出（送到來人等待確認）', params: { item: T(LINK_LIMITS.item, true), amount: { type: 'number', min: 1, max: 9_999_999, required: true, int: true } } },
  recordPurchase: { name: 'recordPurchase', kind: 'write', module: 'inventory', title: '記錄買了什麼（送到來人等待確認）', params: { item: T(LINK_LIMITS.item, true), qty: { type: 'number', min: 0.01, max: 9999 }, unit: T(LINK_LIMITS.unit), amount: { type: 'number', min: 1, max: 9_999_999, int: true } } },
  markUsed: { name: 'markUsed', kind: 'write', module: 'inventory', title: '記錄用掉了什麼（送到來人等待確認）', params: { item: T(LINK_LIMITS.item, true), qty: { type: 'number', min: 0.01, max: 9999 }, unit: T(LINK_LIMITS.unit) } },
  addShopping: { name: 'addShopping', kind: 'write', module: 'inventory', title: '加入採購清單（送到來人等待確認）', params: { item: T(LINK_LIMITS.item, true), qty: { type: 'number', min: 0.01, max: 9999 }, unit: T(LINK_LIMITS.unit) } },
  addPlan: { name: 'addPlan', kind: 'write', module: 'plans', title: '新增行程（送到來人等待確認）', params: { title: T(LINK_LIMITS.item, true), date: { type: 'date', required: true }, time: { type: 'time' } } },
};

export type AppFnArgs = Record<string, string | number>;
export type AppFnErrorCode = 'unknownFunction' | 'invalidArgument' | 'disabled' | 'notGranted' | 'locked' | 'noData';
export interface AppFnError { ok: false; code: AppFnErrorCode; message: string }
const err = (code: AppFnErrorCode, message: string): AppFnError => ({ ok: false, code, message });

/** 金鑰、同步、家庭設定類參數名稱或看起來像金鑰的值：整個拒絕（與連結指令同一套規則） */
const FORBIDDEN_PARAM = /key|token|secret|password|passwd|pass|auth|relay|sync|household|invite|seed|backup|pin|cred|session|cookie|bearer/i;
const KEYLIKE_VALUE = /\b(sk-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{20,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+|[A-Za-z0-9+/_-]{40,}={0,2}|[0-9a-f]{32,})\b/;

const validDate = (v: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

/** 輸入驗證：只接受定義過的參數；文字去控制字元、限長；數字限範圍；日期、時間格式 */
export function validateAppFnArgs(name: string, raw: unknown): { ok: true; name: AppFnName; args: AppFnArgs } | AppFnError {
  if (!(APP_FN_NAMES as readonly string[]).includes(name)) return err('unknownFunction', '沒有這個功能');
  const def = APP_FN_DEFS[name as AppFnName];
  const input = raw == null ? {} : raw;
  if (typeof input !== 'object' || Array.isArray(input)) return err('invalidArgument', '參數格式錯誤');
  const args: AppFnArgs = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (FORBIDDEN_PARAM.test(k)) return err('invalidArgument', '不接受金鑰或同步設定類參數');
    if (!(k in def.params)) return err('invalidArgument', `不認得的參數：${k}`);
    if (typeof v === 'string' && KEYLIKE_VALUE.test(v)) return err('invalidArgument', '不接受金鑰或同步設定類參數');
    if (v == null || v === '') continue;
    const p = def.params[k];
    switch (p.type) {
      case 'text': {
        if (typeof v !== 'string') return err('invalidArgument', `${k} 要是文字`);
        const c = cleanLinkText(v);
        if (c.length > p.max) return err('invalidArgument', `${k} 超過 ${p.max} 字`);
        if (c) args[k] = c;
        break;
      }
      case 'number': {
        const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,7}(\.\d{1,2})?$/.test(v.trim()) ? Number(v) : NaN;
        if (!Number.isFinite(n) || n < p.min || n > p.max || (p.int && !Number.isInteger(n))) return err('invalidArgument', `${k} 需在 ${p.min}–${p.max}`);
        args[k] = Math.round(n * 100) / 100;
        break;
      }
      case 'enum':
        if (typeof v !== 'string' || !p.values.includes(v)) return err('invalidArgument', `${k} 只能是 ${p.values.join('、')}`);
        args[k] = v;
        break;
      case 'date':
        if (typeof v !== 'string' || !validDate(v)) return err('invalidArgument', `${k} 要是 YYYY-MM-DD`);
        args[k] = v;
        break;
      case 'time':
        if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) return err('invalidArgument', `${k} 要是 HH:MM`);
        args[k] = v;
        break;
    }
  }
  for (const [k, p] of Object.entries(def.params)) if (p.required && args[k] == null) return err('invalidArgument', `缺少 ${k}`);
  return { ok: true, name: name as AppFnName, args };
}

// ── 授權 ──

/** 只存在這台裝置（persist `appfn.settings`），不寫變更紀錄、不同步 */
export interface AppFnSettings {
  /** 「讓手機 AI 使用來人」總開關（預設關） */
  enabled: boolean;
  modules: AppFnModule[];
  /** AI 存取紀錄（預設開，可關閉） */
  log: boolean;
}
export const DEFAULT_APP_FN_SETTINGS: AppFnSettings = { enabled: false, modules: [...APP_FN_DEFAULT_MODULES], log: true };

export function normalizeAppFnSettings(v: unknown): AppFnSettings {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<AppFnSettings>;
  const mods = Array.isArray(o.modules) ? APP_FN_MODULES.filter((m) => o.modules!.includes(m)) : [...APP_FN_DEFAULT_MODULES];
  return { enabled: o.enabled === true, modules: mods, log: o.log !== false };
}

/** 實際開放的模組：有授權、模組有啟用、沒有上鎖 */
export function appFnOpenModules(settings: AppFnSettings, ctx: { enabled: readonly string[]; locked: readonly string[] }): AppFnModule[] {
  if (!settings.enabled || ctx.locked.includes('assistant')) return [];
  return settings.modules.filter((m) => (m === 'contacts' || ctx.enabled.includes(m)) && !ctx.locked.includes(m));
}

/** 這次呼叫是否可以做（總開關、模組授權、上鎖） */
export function appFnAccess(name: AppFnName, settings: AppFnSettings, ctx: { enabled: readonly string[]; locked: readonly string[] }): { ok: true } | AppFnError {
  if (!settings.enabled) return err('disabled', '來人沒有開放手機 AI 使用，請到來人的設定打開');
  // 「助手」上鎖：AI 存取一律要先解鎖，手機 AI 不提供
  if (ctx.locked.includes('assistant')) return err('locked', '來人的助手已上鎖，請打開來人解鎖');
  const m = APP_FN_DEFS[name].module;
  if (!m) return appFnOpenModules(settings, ctx).length ? { ok: true } : err('notGranted', '沒有開放任何模組給手機 AI');
  if (!settings.modules.includes(m)) return err('notGranted', `「${APP_FN_MODULE_LABEL[m]}」沒有開放給手機 AI`);
  if (ctx.locked.includes(m)) return err('locked', `「${APP_FN_MODULE_LABEL[m]}」已上鎖，請打開來人解鎖`);
  if (m !== 'contacts' && !ctx.enabled.includes(m)) return err('notGranted', `「${APP_FN_MODULE_LABEL[m]}」沒有啟用`);
  return { ok: true };
}

// ── 快照（App 組好交給原生殼；原生殼只讀它回答） ──

export interface AppFnStockRow { name: string; qty: number; unit: string; place: string | null; tags?: string[] }
export interface AppFnSearchRow { m: AppFnModule; kind: '物品' | '設備' | '帳目' | '固定支出' | '行程' | '紀念日' | '車輛' | '聯絡人'; title: string; sub: string }
export interface AppFnUpcomingRow { m: AppFnModule; date: string; title: string }
export interface AppFnSnapshot {
  v: 1;
  /** 產生時間（ISO） */
  at: string;
  today: string;
  /** 總開關與實際開放的模組（原生殼依此再擋一次） */
  enabled: boolean;
  modules: AppFnModule[];
  stock: AppFnStockRow[];
  search: AppFnSearchRow[];
  upcoming: AppFnUpcomingRow[];
  life: Partial<Record<AppFnLifeKind, string>>;
}

/** App 從本機資料整理出的原始內容（還沒過濾） */
export interface AppFnSource {
  stock: AppFnStockRow[];
  search: AppFnSearchRow[];
  upcoming: AppFnUpcomingRow[];
  life: Partial<Record<AppFnLifeKind, string>>;
}

export const APP_FN_SNAPSHOT_LIMITS = { stock: 500, search: 500, upcoming: 100, text: 80 } as const;
const clip = (s: string, n: number = APP_FN_SNAPSHOT_LIMITS.text) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** 去掉金額：快照不放價格（NT$、元） */
export const appFnStripMoney = (s: string) => s.replace(/(NT\$|＄|\$)\s?[\d,]+(\.\d+)?/g, '').replace(/[\d,]+(\.\d+)?\s?元/g, '').replace(/・\s*・/g, '・').replace(/^・|・$/g, '').trim();

/** 依授權過濾、去價格、限長限量；總開關關閉時是空快照 */
export function buildAppFnSnapshot(src: AppFnSource, open: readonly AppFnModule[], opts: { enabled: boolean; today: string; at: string }): AppFnSnapshot {
  const on = (m: AppFnModule) => opts.enabled && open.includes(m);
  const L = APP_FN_SNAPSHOT_LIMITS;
  return {
    v: 1, at: opts.at, today: opts.today, enabled: opts.enabled, modules: opts.enabled ? [...open] : [],
    stock: on('inventory') ? src.stock.slice(0, L.stock).map((r) => ({ name: clip(r.name), qty: Math.round(r.qty * 100) / 100, unit: clip(r.unit, 8), place: r.place ? clip(r.place) : null, ...(r.tags?.length ? { tags: r.tags.slice(0, 5).map((x) => clip(x, 20)) } : {}) })) : [],
    search: src.search.filter((r) => on(r.m)).slice(0, L.search).map((r) => ({ m: r.m, kind: r.kind, title: clip(appFnStripMoney(r.title)), sub: clip(appFnStripMoney(r.sub)) })),
    upcoming: src.upcoming.filter((r) => on(r.m) && /^\d{4}-\d{2}-\d{2}/.test(r.date)).sort((a, b) => a.date.localeCompare(b.date)).slice(0, L.upcoming).map((r) => ({ m: r.m, date: r.date.slice(0, 16), title: clip(appFnStripMoney(r.title)) })),
    life: on('life') ? Object.fromEntries(APP_FN_LIFE_KINDS.filter((k) => src.life[k]).map((k) => [k, clip(src.life[k]!, 200)])) : {},
  };
}

// ── 回答（唯讀從快照；寫入產生待確認） ──

export interface AppFnPending { id: string; fn: AppFnName; args: AppFnArgs; caller: string; at: string }
export type AppFnResult =
  | { ok: true; text: string; items?: string[] }
  | { ok: true; text: string; pending: AppFnPending }
  | AppFnError;

export const APP_FN_PENDING_TEXT = '已送到來人等待確認，打開來人按確認後才會寫入。';
export const APP_FN_MAX_ITEMS = 10;
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}${iso.length > 10 ? ` ${iso.slice(11, 16)}` : ''}`;
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');

/**
 * 執行一次呼叫（原生殼的 Kotlin 版與此對齊）：驗證 → 快照授權 → 回答。
 * 快照的 enabled／modules 是 App 寫入時算好的；上鎖或關閉後 App 會重寫快照。
 */
export function answerAppFn(snap: AppFnSnapshot | null, name: string, raw: unknown, ctx: { caller: string; at: string; id: string }): AppFnResult {
  const v = validateAppFnArgs(name, raw);
  if (!v.ok) return v;
  const def = APP_FN_DEFS[v.name];
  if (!snap || !snap.enabled) return err('disabled', '來人沒有開放手機 AI 使用，請到來人的設定打開');
  if (def.module && !snap.modules.includes(def.module)) return err('notGranted', `「${APP_FN_MODULE_LABEL[def.module]}」沒有開放給手機 AI，或已上鎖`);
  if (!def.module && !snap.modules.length) return err('notGranted', '沒有開放任何模組給手機 AI');
  const a = v.args;
  if (def.kind === 'write') return { ok: true, text: APP_FN_PENDING_TEXT, pending: { id: ctx.id, fn: v.name, args: a, caller: clip(ctx.caller, 120), at: ctx.at } };
  switch (v.name) {
    case 'queryStock': {
      const q = norm(String(a.item));
      const rows = snap.stock.filter((r) => norm(r.name).includes(q) || r.tags?.some((t) => norm(t).includes(q)));
      if (!rows.length) return err('noData', `來人裡沒有「${a.item}」`);
      const exact = rows.filter((r) => norm(r.name) === q);
      const list = (exact.length ? exact : rows).slice(0, APP_FN_MAX_ITEMS).map((r) => `${r.name}：還有 ${r.qty} ${r.unit}${r.place ? `，放在${r.place}` : ''}`);
      return { ok: true, text: list.join('；'), items: list };
    }
    case 'searchAll': {
      const q = norm(String(a.q));
      const rows = snap.search.filter((r) => norm(r.title).includes(q) || norm(r.sub).includes(q));
      if (!rows.length) return err('noData', `找不到「${a.q}」`);
      const list = rows.sort((x, y) => (norm(x.title) === q ? 0 : 1) - (norm(y.title) === q ? 0 : 1)).slice(0, APP_FN_MAX_ITEMS).map((r) => `${r.kind}・${r.title}${r.sub ? `（${r.sub}）` : ''}`);
      return { ok: true, text: list.join('；'), items: list };
    }
    case 'lifeInfo': {
      const t = snap.life[a.kind as AppFnLifeKind];
      return t ? { ok: true, text: t } : err('noData', '還沒有這項資料，打開來人的生活資訊更新一下');
    }
    case 'upcoming': {
      const days = Number(a.days ?? 7), to = addDays(snap.today, days);
      const rows = snap.upcoming.filter((r) => r.date.slice(0, 10) <= to);
      if (!rows.length) return { ok: true, text: `接下來 ${days} 天沒有要注意的事。`, items: [] };
      const list = rows.slice(0, APP_FN_MAX_ITEMS).map((r) => `${md(r.date)} ${r.title}`);
      return { ok: true, text: list.join('；'), items: list };
    }
    default:
      return err('unknownFunction', '沒有這個功能');
  }
}

// ── 待確認 → 確認卡（轉成 #110 連結指令，再用 parseLairenLink 驗證一次） ──

const q = (v: string | number) => encodeURIComponent(String(v));
/** 待確認轉成連結指令（寫入類全部變成「記一筆」或「加入採購」，由確認卡確認） */
export function appFnPendingLink(p: Pick<AppFnPending, 'fn' | 'args'>): string | null {
  const a = p.args;
  const qty = a.qty != null ? ` ${a.qty}${a.unit ? ` ${a.unit}` : ''}` : '';
  switch (p.fn) {
    case 'recordExpense': return `lairen://record?text=${q(`記一筆 ${a.item} ${a.amount} 元`)}`;
    case 'recordPurchase': return `lairen://record?text=${q(`買了${a.item}${qty}${a.amount != null ? ` ${a.amount} 元` : ''}`)}`;
    case 'markUsed': return `lairen://record?text=${q(`用了${a.item}${qty || ' 1'}${!a.qty && a.unit ? ` ${a.unit}` : ''}`)}`;
    case 'addShopping': return `lairen://add-shopping?item=${q(a.item)}${a.qty != null ? `&qty=${q(a.qty)}` : ''}${a.unit ? `&unit=${q(a.unit)}` : ''}`;
    case 'addPlan': {
      const d = String(a.date);
      return `lairen://record?text=${q(`提醒我 ${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日${a.time ? ` ${a.time}` : ''} ${a.title}`)}`;
    }
    default: return null;
  }
}

/**
 * 打開 App 時處理收件匣（原生殼寫的 JSON 行）：不信任內容，每一筆重新驗證參數與授權，
 * 通過的轉成連結指令結果（確認卡），其餘只計數。一次最多 5 筆，過期（超過 1 天）丟掉。
 */
export const APP_FN_INBOX_MAX = 5;
export function importAppFnInbox(raw: string, settings: AppFnSettings, ctx: { enabled: readonly string[]; locked: readonly string[]; now: string }): { accepted: Array<{ pending: AppFnPending; link: LinkResult }>; rejected: number } {
  const out: Array<{ pending: AppFnPending; link: LinkResult }> = [];
  let rejected = 0;
  const nowMs = Date.parse(ctx.now);
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let o: Partial<AppFnPending>;
    try { o = JSON.parse(line) as Partial<AppFnPending>; } catch { rejected++; continue; }
    const v = typeof o?.fn === 'string' ? validateAppFnArgs(o.fn, o.args) : null;
    const at = typeof o?.at === 'string' ? Date.parse(o.at) : NaN;
    if (!v?.ok || APP_FN_DEFS[v.name].kind !== 'write' || !Number.isFinite(at) || nowMs - at > 86_400_000 || at - nowMs > 300_000 || !appFnAccess(v.name, settings, ctx).ok || out.length >= APP_FN_INBOX_MAX) { rejected++; continue; }
    const link = appFnPendingLink({ fn: v.name, args: v.args });
    const parsed = link ? parseLairenLink(link) : null;
    if (!parsed?.ok) { rejected++; continue; }
    out.push({ pending: { id: typeof o.id === 'string' ? o.id.slice(0, 40) : `${at}`, fn: v.name, args: v.args, caller: typeof o.caller === 'string' ? clip(cleanLinkText(o.caller), 120) : '', at: new Date(at).toISOString() }, link: parsed });
  }
  return { accepted: out, rejected };
}

// ── AI 存取紀錄（本機；只記函式名、時間、呼叫者套件、結果） ──

export interface AppFnLogEntry { fn: string; at: string; caller: string; result: 'ok' | AppFnErrorCode }
export const APP_FN_LOG_MAX = 200;
export function appFnLogEntry(fn: string, caller: string, at: string, r: AppFnResult): AppFnLogEntry {
  return { fn: (APP_FN_NAMES as readonly string[]).includes(fn) ? fn : 'unknown', at, caller: clip(cleanLinkText(caller || ''), 120), result: r.ok ? 'ok' : r.code };
}
/** 新的在前，最多 200 筆；紀錄關閉時不記 */
export function pushAppFnLog(log: readonly AppFnLogEntry[], e: AppFnLogEntry | readonly AppFnLogEntry[], settings: Pick<AppFnSettings, 'log'>): AppFnLogEntry[] {
  if (!settings.log) return [...log];
  const add = (Array.isArray(e) ? [...e] : [e]) as AppFnLogEntry[];
  return [...add.sort((a, b) => b.at.localeCompare(a.at)), ...log].slice(0, APP_FN_LOG_MAX);
}
/** 紀錄列表文字：「查庫存・Gemini・成功」 */
export const APP_FN_SHORT: Record<AppFnName, string> = { queryStock: '查庫存', searchAll: '搜尋', lifeInfo: '生活資訊', upcoming: '近期提醒', recordExpense: '記一筆', recordPurchase: '記錄購買', markUsed: '記錄用掉', addShopping: '加入採購', addPlan: '新增行程' };
export const APP_FN_RESULT_LABEL: Record<AppFnLogEntry['result'], string> = { ok: '成功', unknownFunction: '不認得', invalidArgument: '參數錯誤', disabled: '未開放', notGranted: '未授權', locked: '已上鎖', noData: '沒有資料' };
