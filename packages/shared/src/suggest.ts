/**
 * 主動提醒（#109）：依資料產生「一鍵處理」的建議卡。純函式：資料快照＋設定＋時間 → 建議清單。
 * - 不另寫一套規則：庫存、到期、保養、待辦、預算、車輛、親友借用沿用通知中心的推導（NotifyCandidate），
 *   生活資訊沿用「和你家有關」提醒（LifeTip），其他（保固、停班課、發票中獎）由 App 整理成 SuggestFact
 * - 建議只顯示、不自動寫入；一鍵動作由 App 走 mutations
 * - 設定與「不要再提醒」「稍後提醒」「已處理」只存裝置（SuggestPrefs、SuggestMemory）
 * - 同一件事只提醒一次：key＝來源 id＋日期（通知 key 本身帶條件日期）；同一個來源只留最急的一張
 */
import type { ModuleKey } from './modules';
import type { NotifyCandidate, NotifySettings, PlannedPush } from './notifications';
import { afterQuiet, inQuiet } from './notifications';
import type { LifeTip } from './life/rules';

export type SuggestKind = 'stock' | 'expiry' | 'care' | 'budget' | 'bill' | 'vehicle' | 'plan' | 'life' | 'loan';
export const SUGGEST_KINDS: readonly SuggestKind[] = ['stock', 'expiry', 'care', 'budget', 'bill', 'vehicle', 'plan', 'life', 'loan'];
export const SUGGEST_KIND_LABEL: Record<SuggestKind, string> = {
  stock: '庫存', expiry: '到期', care: '保養與保固', budget: '家計簿預算', bill: '繳費', vehicle: '車輛', plan: '家庭計劃', life: '生活資訊', loan: '親友借用',
};
/** 所屬模組：上鎖遮蔽、模組停用都依這個 */
export const SUGGEST_KIND_MODULE: Record<SuggestKind, ModuleKey> = {
  stock: 'inventory', expiry: 'inventory', care: 'inventory', budget: 'ledger', bill: 'ledger', vehicle: 'vehicle', plan: 'plans', life: 'life', loan: 'inventory',
};

export type SuggestActionType = 'addShopping' | 'useUp' | 'discard' | 'logMaintenance' | 'completeTodo' | 'vehicleTodo' | 'payBill' | 'lifeTip' | 'open' | 'mealEat' | 'mealSkip';
export interface SuggestAction { type: SuggestActionType; label: string; href?: string }

export interface Suggestion {
  /** 去重與「已處理／稍後」的依據：來源 id＋日期 */
  key: string;
  /** 來源 id（item:…、batch:…）：同一個來源只留一張 */
  source: string;
  /** 對應的通知 key（推播時避免和通知重複） */
  notice?: string;
  kind: SuggestKind;
  module: ModuleKey;
  title: string;
  body: string;
  /** 越大越急 */
  urgency: number;
  /** 到期日（排序用） */
  due: string | null;
  /** 主要動作在前，最多兩個 */
  actions: SuggestAction[];
  ref: Record<string, string>;
  /** 負責成員（空＝全家） */
  owners: string[];
  /** 個人帳的建議：個人帳鎖著時不顯示內容 */
  personal?: boolean;
  /** 生活資訊提醒（一鍵動作要先開確認面板） */
  tip?: LifeTip;
}

/** App 整理好的其他來源（保固、停班課、發票中獎…） */
export interface SuggestFact {
  source: string;
  kind: SuggestKind;
  title: string;
  body: string;
  due?: string | null;
  /** 沒有到期日時的急迫度（預設依類別） */
  urgency?: number;
  href: string;
  actionLabel?: string;
  /** 用來區分「同一件事」的日期（預設今天） */
  day?: string;
  personal?: boolean;
}

export interface SuggestSnapshot {
  today: string;
  /** 通知中心推導的通知（已套用對象、模組開關與通知中心的完成／略過） */
  notices: NotifyCandidate[];
  /** 已在採購清單（未勾選）的物品 */
  shoppingItemIds: readonly string[];
  /** 家庭計劃有開且看得到：可以「新增保養行程」 */
  plansOn?: boolean;
  lifeTips?: LifeTip[];
  facts?: SuggestFact[];
  /** 用餐確認（#80）：我還沒回覆、還沒截止的餐（今天） */
  mealAsks?: MealAsk[];
}

/** 用餐確認未回（#80）：key 與通知中心的用餐提醒相同（`meal:<日期>:<餐>:<成員>`） */
export interface MealAsk { key: string; date: string; meal: string; title: string; body: string }

export interface SuggestPrefs {
  /** 「不要再提醒這類」 */
  muted: SuggestKind[];
  /** 推播建議（預設關） */
  push: boolean;
  /** 哪幾類推播 */
  pushKinds: SuggestKind[];
  /** 每天最多推播幾則 */
  dailyLimit: number;
  quietFrom: string | null;
  quietTo: string | null;
}
export const DEFAULT_SUGGEST_PREFS: SuggestPrefs = { muted: [], push: false, pushKinds: ['expiry', 'plan', 'life', 'loan', 'vehicle', 'bill'], dailyLimit: 3, quietFrom: '22:00', quietTo: '07:00' };
export const SUGGEST_DAILY_LIMITS = [1, 3, 5] as const;
/** 今天頁最多幾張 */
export const SUGGEST_MAX_CARDS = 3;

export interface SuggestMemory {
  /** 已處理（key → 處理日期），處理後消失、可復原 */
  handled: Record<string, string>;
  /** 稍後提醒（key → 毫秒） */
  snoozed: Record<string, number>;
  /** 已排定的推播（推播 id → 排定時間毫秒）；時間已過＝已送出 */
  pushed: Record<string, number>;
}
export const EMPTY_SUGGEST_MEMORY: SuggestMemory = { handled: {}, snoozed: {}, pushed: {} };

export function normalizeSuggestPrefs(v: Partial<SuggestPrefs> | null | undefined): SuggestPrefs {
  const kinds = (xs: unknown): SuggestKind[] => (Array.isArray(xs) ? xs.filter((x): x is SuggestKind => SUGGEST_KINDS.includes(x as SuggestKind)) : []);
  const time = (x: unknown, d: string | null) => (x === null ? null : typeof x === 'string' && /^\d{2}:\d{2}$/.test(x) ? x : d);
  const limit = Number(v?.dailyLimit);
  return {
    muted: kinds(v?.muted),
    push: v?.push === true,
    pushKinds: v?.pushKinds ? kinds(v.pushKinds) : [...DEFAULT_SUGGEST_PREFS.pushKinds],
    dailyLimit: Number.isFinite(limit) && limit >= 0 ? Math.min(10, Math.floor(limit)) : DEFAULT_SUGGEST_PREFS.dailyLimit,
    quietFrom: v && 'quietFrom' in v ? time(v.quietFrom, DEFAULT_SUGGEST_PREFS.quietFrom) : DEFAULT_SUGGEST_PREFS.quietFrom,
    quietTo: v && 'quietTo' in v ? time(v.quietTo, DEFAULT_SUGGEST_PREFS.quietTo) : DEFAULT_SUGGEST_PREFS.quietTo,
  };
}

// ── 產生 ──

const BASE: Record<SuggestKind, number> = { loan: 60, expiry: 58, plan: 55, stock: 50, care: 45, vehicle: 45, bill: 52, budget: 40, life: 40 };
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** 急迫度：已逾期最急，今天、明天次之；沒有到期日用類別基準 */
export function urgencyOf(kind: SuggestKind, due: string | null | undefined, today: string, base = BASE[kind]): number {
  if (!due) return base;
  const d = dayDiff(today, due);
  if (d < 0) return base + 40 + Math.min(10, -d);
  return base + Math.max(0, 30 - d * 6);
}

const KIND_OF: Record<NotifyCandidate['category'], SuggestKind> = { Stock: 'stock', Expiry: 'expiry', Maintenance: 'care', Todo: 'plan', Budget: 'budget', Vehicle: 'vehicle', Loan: 'loan', Bill: 'bill' };

/** 通知 → 建議（沒有可以一鍵處理的、已經處理中的回傳 null） */
function fromNotice(n: NotifyCandidate, snap: SuggestSnapshot): Suggestion | null {
  const kind = KIND_OF[n.category];
  const shopping = new Set(snap.shoppingItemIds);
  let source = n.key;
  let actions: SuggestAction[] = [];
  let body = n.body;
  switch (n.category) {
    case 'Stock':
      // 已在採購清單＝已經在處理，不再建議
      if (!n.ref.itemId || shopping.has(n.ref.itemId) || n.action === 'openShopping') return null;
      source = `item:${n.ref.itemId}`;
      actions = [{ type: 'addShopping', label: '加入採購' }];
      break;
    case 'Expiry':
      source = `batch:${n.ref.batchId}`;
      actions = [{ type: 'useUp', label: '標記用掉' }, { type: 'discard', label: '丟棄' }];
      break;
    case 'Maintenance':
      // 設備保固（同類別）：和 App 的保固建議同一個來源，只留一張；沒有一鍵動作，開設備頁看憑證
      if (n.action === 'openAsset') { source = `wty:${n.ref.assetId}`; actions = [{ type: 'open', label: '查看設備', href: n.url ?? '/items' }]; break; }
      source = `schedule:${n.ref.scheduleId}`;
      actions = [{ type: 'logMaintenance', label: '記保養' }];
      break;
    case 'Todo':
      // 用餐提醒（#80）：和 mealAsks 同一張卡（同一個來源），一鍵回覆吃／不吃
      if (n.action === 'openMeal' && !n.key.startsWith('meal:chg:')) return fromMealAsk({ key: n.key, date: n.ref.date, meal: n.ref.meal, title: n.title, body: n.body }, snap.today);
      // 紀念日提醒（#80）：和「紀念日快到」建議同一個來源，只留一張
      if (n.action === 'openAnniversary') { source = `anniv:${n.ref.anniversaryId}`; actions = [{ type: 'open', label: '準備', href: n.url ?? '/anniversaries' }]; break; }
      if (n.action === 'completeTodo') { source = `todo:${n.ref.eventId}:${n.ref.date}`; actions = [{ type: 'completeTodo', label: '完成' }]; }
      else actions = [{ type: 'open', label: n.actionLabel ?? '查看', href: n.url ?? '/plans' }];
      break;
    case 'Budget':
      source = `budget:${n.ref.category}`;
      actions = [{ type: 'open', label: '查看明細', href: '/ledger/budget' }];
      break;
    case 'Vehicle':
      // #165-B 強制險過期：首頁「今天」已有置頂警示卡，不再出建議卡
      if (n.key.startsWith('veh:lapse:')) return null;
      source = n.ref.vehicleItem ? `vehicle:${n.ref.vehicleId}:${n.ref.vehicleItem}` : n.key;
      actions = n.ref.vehicleItem && snap.plansOn
        ? [{ type: 'vehicleTodo', label: n.ref.vehicleItemKind === 'service' ? '新增保養行程' : '加入待辦' }, { type: 'open', label: '查看', href: n.url ?? '/vehicle' }]
        : [{ type: 'open', label: n.actionLabel ?? '查看', href: n.url ?? '/vehicle' }];
      break;
    case 'Bill':
      // #81 繳費：一鍵「標記已繳」（帶入金額記一筆支出＋繳費紀錄，可復原）；沒有金額時開輸入面板
      source = `bill:${n.ref.billId}:${n.ref.period}`;
      actions = [{ type: 'payBill', label: '標記已繳' }, { type: 'open', label: '查看', href: '/ledger/bills' }];
      break;
    case 'Loan':
      source = `loan:${n.ref.loanId}`;
      actions = [{ type: 'open', label: n.key.startsWith('loan:out:') ? '提醒歸還' : n.actionLabel ?? '查看借用', href: n.url ?? '/circles' }];
      break;
  }
  return {
    key: n.key, source, notice: n.key, kind, module: SUGGEST_KIND_MODULE[kind], title: n.title, body, urgency: urgencyOf(kind, n.due, snap.today),
    due: n.due ?? null, actions, ref: n.ref, owners: n.owners, ...(n.ref.personal === '1' ? { personal: true } : {}),
  };
}

const TIP_URGENCY: Partial<Record<LifeTip['kind'], number>> = { storm: 85, rain: 60, oilUp: 55, cold: 50, hot: 50, air: 50, mask: 50 };

function fromTip(tip: LifeTip, today: string): Suggestion {
  const href = tip.action.type === 'open' ? tip.action.route : undefined;
  return {
    key: `life:${tip.id}@${today}`, source: `life:${tip.id}`, kind: 'life', module: 'life', title: tip.title, body: tip.body,
    urgency: TIP_URGENCY[tip.kind] ?? BASE.life, due: null, ref: {}, owners: [], tip,
    actions: [href ? { type: 'open', label: tip.actionLabel ?? '開啟詳情', href } : { type: 'lifeTip', label: tip.actionLabel ?? '開啟詳情' }],
  };
}

function fromFact(f: SuggestFact, today: string): Suggestion {
  return {
    key: `${f.source}@${f.day ?? f.due ?? today}`, source: f.source, kind: f.kind, module: SUGGEST_KIND_MODULE[f.kind], title: f.title, body: f.body,
    urgency: f.urgency ?? urgencyOf(f.kind, f.due, today), due: f.due ?? null, ref: {}, owners: [], personal: f.personal,
    actions: [{ type: 'open', label: f.actionLabel ?? '開啟詳情', href: f.href }],
  };
}

function fromMealAsk(a: MealAsk, today: string): Suggestion {
  return {
    key: a.key, source: `meal:${a.date}:${a.meal}`, notice: a.key, kind: 'plan', module: 'plans', title: a.title, body: a.body,
    urgency: urgencyOf('plan', a.date, today), due: a.date, ref: { date: a.date, meal: a.meal }, owners: [],
    actions: [{ type: 'mealEat', label: '回來吃' }, { type: 'mealSkip', label: '不吃' }],
  };
}

const order = (a: Suggestion, b: Suggestion) => b.urgency - a.urgency || (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.key.localeCompare(b.key);

/** 由快照產生所有建議（同一個來源只留最急的一張），依急迫度排序 */
export function buildSuggestions(snap: SuggestSnapshot): Suggestion[] {
  const all: Suggestion[] = [];
  for (const n of snap.notices) { const s = fromNotice(n, snap); if (s) all.push(s); }
  for (const t of snap.lifeTips ?? []) all.push(fromTip(t, snap.today));
  for (const f of snap.facts ?? []) all.push(fromFact(f, snap.today));
  for (const a of snap.mealAsks ?? []) all.push(fromMealAsk(a, snap.today));
  const best = new Map<string, Suggestion>();
  for (const s of all) {
    const prev = best.get(s.source);
    if (!prev || order(s, prev) < 0) best.set(s.source, s);
  }
  return [...best.values()].sort(order);
}

/** 要顯示的建議：去掉「不要再提醒」的類別、已處理的、還在稍後提醒時間內的 */
export function visibleSuggestions(list: Suggestion[], prefs: SuggestPrefs, mem: SuggestMemory, nowMs: number): Suggestion[] {
  const muted = new Set(prefs.muted);
  return list.filter((s) => !muted.has(s.kind) && !mem.handled[s.key] && !((mem.snoozed[s.key] ?? 0) > nowMs)).sort(order);
}

export interface LockedSuggestGroup { module: ModuleKey | 'personal'; count: number }

/**
 * 上鎖遮蔽：上鎖且還沒解鎖的模組、鎖著的個人帳，建議不顯示內容，只算數量（畫面寫「家計簿有 1 則建議」）。
 */
export function maskSuggestions(list: Suggestion[], hidden: ReadonlySet<string>, personalOpen: boolean): { shown: Suggestion[]; locked: LockedSuggestGroup[] } {
  const shown: Suggestion[] = [];
  const count = new Map<ModuleKey | 'personal', number>();
  for (const s of list) {
    const k = hidden.has(s.module) ? s.module : s.personal && !personalOpen ? 'personal' : null;
    if (k) count.set(k, (count.get(k) ?? 0) + 1);
    else shown.push(s);
  }
  return { shown, locked: [...count.entries()].map(([module, n]) => ({ module, count: n })) };
}

// ── 稍後提醒 ──

const TZ = 8 * 3600000;
const taipeiDay = (ms: number) => new Date(ms + TZ).toISOString().slice(0, 10);
const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00+08:00`);
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

export type SnoozeChoice = 'tonight' | 'tomorrow';
export const SNOOZE_LABEL: Record<SnoozeChoice, string> = { tonight: '今晚', tomorrow: '明天' };

/** 今晚＝今天晚上提醒時間（預設 20:00）；明天＝明天早上摘要時間（預設 08:00） */
export function snoozeUntil(choice: SnoozeChoice, nowMs: number, times: Pick<NotifySettings, 'digestTime' | 'eveningTime'> = { digestTime: '08:00', eveningTime: '20:00' }): number {
  const today = taipeiDay(nowMs);
  if (choice === 'tonight') return at(today, times.eveningTime ?? '20:00');
  return at(nextDay(today), times.digestTime);
}
/** 可選的稍後時間：過了今晚的時間只剩「明天」 */
export function snoozeChoices(nowMs: number, times?: Pick<NotifySettings, 'digestTime' | 'eveningTime'>): SnoozeChoice[] {
  return snoozeUntil('tonight', nowMs, times) > nowMs ? ['tonight', 'tomorrow'] : ['tomorrow'];
}

export const markHandled = (m: SuggestMemory, key: string, today: string): SuggestMemory => ({ ...m, handled: { ...m.handled, [key]: today } });
export function unmarkHandled(m: SuggestMemory, key: string): SuggestMemory {
  const handled = { ...m.handled };
  delete handled[key];
  return { ...m, handled };
}
export const snooze = (m: SuggestMemory, key: string, untilMs: number): SuggestMemory => ({ ...m, snoozed: { ...m.snoozed, [key]: untilMs } });
export function unsnooze(m: SuggestMemory, key: string): SuggestMemory {
  const snoozed = { ...m.snoozed };
  delete snoozed[key];
  return { ...m, snoozed };
}
export const muteKind = (p: SuggestPrefs, kind: SuggestKind, on = true): SuggestPrefs => ({ ...p, muted: on ? [...new Set([...p.muted, kind])] : p.muted.filter((k) => k !== kind) });

/** 清理裝置上的紀錄：已不存在的建議 14 天後忘記、過期的稍後提醒、兩天前的推播紀錄 */
export function pruneSuggestMemory(m: SuggestMemory, current: ReadonlySet<string>, today: string, nowMs: number): SuggestMemory {
  const old = (day: string) => dayDiff(day, today) > 14;
  return {
    handled: Object.fromEntries(Object.entries(m.handled).filter(([k, d]) => current.has(k) || !old(d))),
    snoozed: Object.fromEntries(Object.entries(m.snoozed).filter(([k, ms]) => ms > nowMs - 86400000 && current.has(k))),
    pushed: Object.fromEntries(Object.entries(m.pushed).filter(([, ms]) => ms > nowMs - 2 * 86400000)),
  };
}

// ── 推播 ──

export const suggestPushId = (key: string) => `sug:${key}`;
const suggestQuiet = (p: SuggestPrefs): NotifySettings => ({ quietFrom: p.quietFrom, quietTo: p.quietTo, digestTime: '08:00' });
export const inSuggestQuiet = (ms: number, p: SuggestPrefs) => inQuiet(ms, suggestQuiet(p));

/**
 * 建議的推播（選用，預設關）：
 * - 只推開了推播的類別、沒被「不要再提醒」、沒處理過、沒推過的；稍後提醒的到時間才推
 * - 只推給相關成員（有負責人的只推負責人）；通知中心已經會推的（exclude）不重複推
 * - 勿擾時段延到結束；每天（台北日期）最多 dailyLimit 則，依急迫度挑
 * - 上鎖模組的文字遮蔽由 App 以 maskPush 處理（推播 key 前綴 sug:）
 */
export function planSuggestionPushes(list: Suggestion[], prefs: SuggestPrefs, mem: SuggestMemory, nowMs: number, opts: { me: string; exclude?: ReadonlySet<string> }): PlannedPush[] {
  if (!prefs.push || prefs.dailyLimit <= 0) return [];
  const muted = new Set(prefs.muted);
  const kinds = new Set(prefs.pushKinds);
  const used = new Map<string, number>();
  // 已送出＝排定時間已過（還沒到的預排每次重算，不算已送）
  const sent = (id: string) => mem.pushed[id] !== undefined && mem.pushed[id] <= nowMs;
  for (const ms of Object.values(mem.pushed)) if (ms <= nowMs) used.set(taipeiDay(ms), (used.get(taipeiDay(ms)) ?? 0) + 1);
  const quiet = suggestQuiet(prefs);
  const out: PlannedPush[] = [];
  for (const s of [...list].sort(order)) {
    const id = suggestPushId(s.key);
    if (sent(id) || muted.has(s.kind) || !kinds.has(s.kind) || mem.handled[s.key]) continue;
    if (s.owners.length && !s.owners.includes(opts.me)) continue;
    if (s.notice && opts.exclude?.has(s.notice)) continue;
    const when = afterQuiet(Math.max(nowMs, mem.snoozed[s.key] ?? 0), quiet);
    const day = taipeiDay(when);
    if ((used.get(day) ?? 0) >= prefs.dailyLimit) continue;
    used.set(day, (used.get(day) ?? 0) + 1);
    const action = s.actions[0]?.label;
    out.push({ id, at: when, title: s.title, body: action ? `${s.body}・可「${action}」` : s.body, keys: [id], url: '/home' });
  }
  return out.sort((a, b) => a.at - b.at);
}
