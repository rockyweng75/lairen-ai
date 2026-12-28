import { ANNIVERSARY_KIND_LABEL, DEFAULT_REMIND_DAYS, type AnniversaryKind, formatNtd, formatQuantity, getModule, helpText, INTENT_DEFS, intentSystemPrompt, LEDGER_CATEGORIES, ledgerCategory, locationPath, NAV_TARGETS, ONLINE_PROVIDERS, parseIntentJson, RECORD_LABEL, pickItem, ruleConfident, ruleParse, ruleSuggestions, toBase, type Intent, type IntentModule, type ModuleKey, type OnlineConfig, type OnlineRequest, type OpDraft, type PhotoResult, type RecordType, type Repeat, monthsFrom, billPeriodLabel, type BillFrequency, type BillKind, PHONE_SCOPE_LABEL, type PhoneScope } from '@home/shared';
import { batchViews, itemViews, locationNodes, type ItemView } from '../modules/inventory/data';
import { mutations, type Mutation } from './mutations';
import { liveRows, type SyncState } from './sync';
import { appModules } from '../modules/registry';
import type { EntryFields, ShoppingRow } from '../modules/ledger/data';
import { allOpenDues, billViews, lastPaymentMethod, paymentViews } from '../modules/ledger/bills';
import { activeVehicles } from '../modules/vehicle/data';
import { goalViews, type GoalView } from '../modules/plans/data';
import { actionFor, contactActions, dmThread, fillFollowUp, followUpFor, fragmentIntent, matchContactName, type ContactAction, type ContactActionKind, type FollowUp } from '@home/shared';
import type { ContactView } from './contacts';

export type Engine = 'local' | 'online' | 'rules' | 'device';
export const ENGINE_LABEL: Record<Engine, string> = { local: '本機 Gemini・離線處理', online: '線上模型・已傳送文字', rules: '內建規則・離線處理', device: '手機上辨識' };
export type CardKind = 'purchase' | 'consume' | 'discard' | 'asset_event' | 'expiry' | 'entry' | 'vehicle' | 'plan' | 'meal' | 'billRemind' | 'billPaid' | 'shopping' | 'todo' | 'goalDeposit' | 'goalCreate' | 'anniversary';
export const CARD_TITLE: Record<CardKind, string> = { purchase: '記採購', consume: '記使用', discard: '記丟棄', asset_event: '記設備', expiry: '補效期', entry: '記一筆', vehicle: '記車輛', plan: '新增行程', meal: '用餐確認', billRemind: '繳費提醒', billPaid: '記繳費', shopping: '加入採購', todo: '新增待辦', goalDeposit: '存入目標', anniversary: '新增紀念日', goalCreate: '新增存錢目標' };
/** ＃108：卡片所屬模組（上鎖時確認前要求解鎖） */
export const CARD_MODULE: Record<CardKind, IntentModule> = { purchase: 'inventory', consume: 'inventory', discard: 'inventory', asset_event: 'inventory', expiry: 'inventory', entry: 'ledger', vehicle: 'vehicle', plan: 'plans', meal: 'plans', billRemind: 'ledger', billPaid: 'ledger', shopping: 'inventory', todo: 'plans', goalDeposit: 'plans', goalCreate: 'plans', anniversary: 'plans' };

/** 固定支出（#81）：依帳單名稱猜類型與家計簿分類 */
const BILL_GUESS: Array<[RegExp, BillKind, string]> = [
  [/電費|水費|瓦斯|天然氣/, 'Utility', 'utility'],
  [/電話|手機|網路|電信|寬頻|第四台|有線電視/, 'Telecom', 'telecom'],
  [/管理費/, 'Management', 'housing'],
  [/房租|房貸|租金/, 'Rent', 'housing'],
  [/健保/, 'HealthInsurance', 'insurance'],
  [/國民年金/, 'NationalPension', 'insurance'],
  [/保費|保險|壽險|醫療險/, 'Insurance', 'insurance'],
  [/學費|補習|安親/, 'Tuition', 'education'],
  [/訂閱|Netflix|Spotify|Disney|YouTube/i, 'Subscription', 'fun'],
  [/稅/, 'Tax', 'tax'],
];
const billGuess = (name: string): { kind: BillKind; category: string } => {
  const hit = BILL_GUESS.find(([re]) => re.test(name));
  return hit ? { kind: hit[1], category: hit[2] } : { kind: 'Other', category: 'other' };
};
const billName = (t: string) => t.trim().replace(/^繳/, '').trim();
/** 已繳：比對家庭共用的固定支出（名稱相同或互相包含），回傳最早一期還沒繳的 */
function openBillDue(s: SyncState, title: string, today: string) {
  const name = billName(title);
  if (!name) return null;
  const bills = billViews(s, null, null).filter((b) => b.active && (b.name === name || b.name.includes(name) || name.includes(b.name)));
  if (!bills.length) return null;
  const dues = allOpenDues(bills, paymentViews(s, null, null), addDaysIso(today, 31)).filter((d) => !d.payment);
  return dues.sort((a, b) => a.due.localeCompare(b.due))[0] ?? null;
}
const addDaysIso = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** 紀念日卡（#80）：標題含這些字且每年重複的行程，改記到紀念日 */
const ANNIV_WORD = /生日|紀念日|週年|忌日/;
/** 傳給全家的說法（家庭訊息 issue 104-A） */
const FAMILY_SAY = /^\s*(跟|和|告訴|通知)(全家|大家|家人|家裡)(人)?(說|講)?[，,：:\s]*/;
/** 出席調查（#80 ②）：問大家能不能來的說法 */
const POLL_WORD = /(大家|有)?誰(能|會|要|可以)?(來|參加|有空)|哪(一)?天(比較)?(方便|可以|有空)|大家(方便|有空)(嗎)?/;
/** 去掉口語的動詞（「新增紀念日 爸爸生日」→「爸爸生日」） */
/** 卡片上的標題：去掉口語動詞，保留「農曆」（確認時據此標成農曆） */
const annivTitle = (t: string) => t.replace(/^(新增|加(一個|個)?|記(一下)?|建立)?\s*紀念日\s+/, '').replace(/^(新增|加(一個|個)?|建立)\s*/, '').trim() || t.trim();
/** 寫入的名稱：再拿掉「農曆」 */
const annivName = (t: string) => annivTitle(t).replace(/\s*農曆\s*/g, ' ').replace(/\s+/g, ' ').trim();
const annivKind = (name: string): AnniversaryKind => (/生日/.test(name) ? 'Birthday' : /結婚|婚/.test(name) ? 'Wedding' : /忌日|紀念日|週年/.test(name) ? 'Memorial' : 'Other');

export interface CardFields {
  item: string;
  quantity: string;
  unit: string;
  amount: string;
  store: string;
  date: string;
  eventType: 'maintenance' | 'repair';
  note: string;
  // ── ＃108（舊對話沒有這些欄位，讀取時一律 ?? ''） ──
  /** 帳目說明、行程標題、帳單名稱 */
  title?: string;
  category?: string;
  entryType?: 'Income' | 'Expense';
  /** '1'＝記到個人帳（只有使用者明說時） */
  personal?: string;
  vehicle?: string;
  recordType?: RecordType;
  odometer?: string;
  liters?: string;
  time?: string;
  /** 已繳卡對到的固定支出與期別（YYYY-MM，#81） */
  billId?: string;
  billPeriod?: string;
  /** 行程、待辦的重複；繳費提醒另可選每兩個月（固定支出 #81） */
  repeat?: Repeat | 'BiMonthly';
  attend?: string;
}
export interface Card {
  kind: CardKind;
  fields: CardFields;
  state: 'pending' | 'confirmed' | 'cancelled';
  result?: { text: string; href: string };
}
export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  at: string;
  engine?: Engine;
  /** 退回內建規則的原因（本機逾時、格式錯誤…） */
  note?: string;
  link?: { label: string; href: string };
  card?: Card;
  /** 線上模型服務名稱（engine 為 online 時） */
  provider?: string;
  /** 使用者傳的照片（只存縮圖網址在這台裝置） */
  photo?: string;
  /** 送出彙總前的同意 */
  consent?: { question: string; summary: string; state: 'pending' | 'sent' | 'declined' };
  /** 收據辨識結果：開啟採購單確認 */
  receipt?: PhotoResult & { opened?: boolean };
  /** 快速回覆 */
  quick?: string[];
  /** #94：問題用到上鎖模組的資料，解鎖後才回答 */
  locked?: { module: string; question: string; state: 'pending' | 'done' };
  /** ＃108 小工具：計時（結束時間 ISO） */
  timer?: { endsAt: string; minutes: number };
  /** ＃108 開畫面：回覆後直接開啟 */
  navigate?: string;
  /** ＃110 來自其他 App 的連結指令（確認卡標示來源） */
  external?: boolean;
  /** issue 106 聯絡：動作圖示列（使用者點了才開撥號畫面或通訊軟體，不自動撥出） */
  contact?: { name: string; actions: ContactAction[]; primary: ContactActionKind | null };
  /** 追問：缺必要欄位時先問一句，使用者的下一句補上這一格（round＝第幾次追問） */
  ask?: FollowUp & { state: 'pending' | 'done'; round: number };
  /** 這則回覆理解成的意圖（「那牛奶呢？」沿用上一句） */
  intent?: Intent;
  /** ＃289 手機設定小幫手：卡片在畫面上讀手機設定並判斷（狀態不存進對話） */
  phoneCheck?: { scope: PhoneScope };
  /** ＃291 念給我聽卡（照片與辨識文字只在卡片畫面上，不存進對話） */
  readAloud?: true;
  /** ＃292 可疑權限健檢卡（結果只在卡片畫面上，不存進對話） */
  securityCheck?: true;
}

/** ＃110 lairen://add-shopping：加入採購確認卡（比對家裡的物品；沒有的用自由文字） */
export function shoppingCard(s: SyncState, item: string, qty: number | null, unit: string | null, today: string): Card {
  const it = matchItem(s, item, 'Consumable');
  return { kind: 'shopping', state: 'pending', fields: { item: it?.name ?? item, quantity: String(qty ?? 1), unit: unit ?? it?.baseUnit ?? '個', amount: '', store: '', date: today, eventType: 'maintenance', note: '' } };
}

// ── 理解：本機 Gemini → 內建規則（有把握）→ 線上模型 ──

/**
 * 送給線上模型的附加內容（issue 249）：各模組用 onlineNames 宣告可送的名稱（例：倉管物品最多 200 個、車名最多 20 個）。
 * 沒宣告的模組一律不送；allowed 回傳 false（#94 上鎖且還沒解鎖）時不送。
 */
export function onlineContext(s: SyncState, allowed: (m: ModuleKey) => boolean): string {
  return appModules()
    .filter((m) => m.onlineNames && allowed(m.key))
    .map((m) => {
      const names = [...new Set(m.onlineNames!.names(s).map((n) => n.trim()).filter(Boolean))].slice(0, m.onlineNames!.max);
      return names.length ? `\n${m.onlineNames!.prompt(names)}` : '';
    })
    .join('');
}

export interface LocalModel {
  available: () => Promise<boolean>;
  generate: (system: string, input: string) => Promise<{ text: string; error: string | null }>;
}
export type EngineMode = 'auto' | 'rules';

export interface OnlineModel { config: OnlineConfig; call: (cfg: OnlineConfig, req: OnlineRequest) => Promise<string> }

/** 內建規則用的家裡名稱（物品、設備、車輛、目標；只在本機比對） */
export function ruleContext(s: SyncState, today: string) {
  const rows = liveRows<{ name: string; trackingType: string }>(s, 'item');
  return { today, goals: goalViews(s, today).goals.map((g) => g.name), items: rows.filter((i) => i.trackingType === 'Consumable').map((i) => i.name), assets: rows.filter((i) => i.trackingType === 'Asset').map((i) => i.name), vehicles: activeVehicles(s).map((v) => v.name) };
}

/**
 * 理解一句話：本機 Gemini（可用時）→ 內建規則（有把握就直接用）→ 線上模型（有開啟才用）→ 規則結果加說明。
 * 規則看得懂的句子不呼叫線上模型；線上模型只送這句話與家裡的物品名稱。
 */
export async function understand(text: string, s: SyncState, today: string, mode: EngineMode, local: LocalModel | null, timeoutMs = 8000, online: OnlineModel | null = null, opts: { hidden?: ReadonlySet<string> } = {}): Promise<{ intent: Intent; engine: Engine; note?: string; provider?: string }> {
  const ctx = ruleContext(s, today);
  const parsed = ruleParse(text, ctx);
  const rules = (note?: string) => ({ intent: parsed, engine: 'rules' as const, note });
  // ＃289 手機設定、＃291 念給我聽與放大鏡、＃292 手機安全：一律用內建規則在手機上處理，不交給模型
  if (mode === 'rules' || parsed.intent === 'phone_check' || parsed.intent === 'read_aloud' || parsed.intent === 'phone_security' || (parsed.intent === 'navigate' && parsed.target === 'magnifier')) return rules();
  let note: string | undefined;
  if (local && (await local.available().catch(() => false))) {
    const res = await Promise.race([local.generate(intentSystemPrompt(today), text), new Promise<null>((r) => setTimeout(() => r(null), timeoutMs))]).catch((e: Error) => ({ text: '', error: e.message }));
    if (!res) note = `本機逾時（> ${timeoutMs / 1000} 秒）`;
    else if (res.error) note = '本機模型發生錯誤';
    else {
      const p = parseIntentJson(res.text);
      if (p.ok) return { intent: p.intent, engine: 'local' };
      note = `本機輸出不合格式（${p.reason}）`;
    }
  } else if (local) note = '本機模型尚未可用';
  // 規則有把握（意圖明確、必要欄位齊全）就不送線上，省用量也不傳資料
  if (ruleConfident(parsed)) return rules(note);
  if (online) {
    const provider = ONLINE_PROVIDERS[online.config.provider].name;
    // 線上模型只送模組宣告可送的名稱（issue 249；data-model §8）：#94 上鎖且還沒解鎖時不送
    const system = `${intentSystemPrompt(today)}${onlineContext(s, (m) => !opts.hidden?.has(m))}`;
    try {
      const raw = await online.call(online.config, { system, text, json: true, maxTokens: 256 });
      const p = parseIntentJson(raw);
      if (p.ok) return { intent: p.intent, engine: 'online', provider };
      return rules(`${provider} 輸出不合格式（${p.reason}）`);
    } catch (e) {
      return rules((e as Error).message);
    }
  }
  return rules(note);
}

// ── 追問（缺什麼就問一句，下一句自動補上） ──

export interface FollowUpOpts { enabled?: (m: IntentModule) => boolean; contacts?: string[] }

/** 要不要先追問：模組沒開時不問（交給 respond 說明）；看不懂的片段（「午餐」「繳費」）先猜意圖 */
export function planFollowUp(s: SyncState, intent: Intent, input: string, today: string, opts: FollowUpOpts = {}): { intent: Intent; ask: FollowUp | null } {
  if (FAMILY_SAY.test(input)) return { intent, ask: null }; // 跟全家說…：直接開家庭訊息，不追問
  const guess = intent.intent === 'unknown' ? fragmentIntent(input, today) : null;
  const it = guess ?? intent;
  if (disabledModuleReply(it, opts.enabled)) return { intent, ask: null };
  const ctx = ruleContext(s, today);
  const ask = followUpFor(it, input, { ...ctx, contacts: opts.contacts });
  return { intent: it, ask };
}

export type FollowUpStep = { kind: 'ask'; ask: FollowUp } | { kind: 'respond'; intent: Intent } | { kind: 'cancel' } | { kind: 'new' };

/** 用下一句話補上追問的那一格；還缺別的就再問（最多 3 次，之後直接出卡讓使用者在卡上填） */
export function continueFollowUp(s: SyncState, ask: FollowUp & { round?: number }, reply: string, today: string, opts: FollowUpOpts = {}): FollowUpStep {
  const ctx = { ...ruleContext(s, today), contacts: opts.contacts };
  const r = fillFollowUp(ask, reply, ctx);
  if (r.kind === 'cancel' || r.kind === 'new') return r;
  if (r.kind === 'skip') return { kind: 'respond', intent: r.intent };
  const next = followUpFor(r.intent, ask.input, ctx);
  if (next && next.field !== ask.field && (ask.round ?? 1) < 3) return { kind: 'ask', ask: next };
  return { kind: 'respond', intent: r.intent };
}

// ── 比對家裡的物品 ──

export function matchItem(s: SyncState, name: string | null, tracking: 'Consumable' | 'Asset'): ItemView | null {
  if (!name) return null;
  const q = name.replace(/\s/g, '');
  const list = itemViews(s).filter((i) => i.trackingType === tracking);
  const exact = list.find((i) => i.name === q);
  if (exact) return exact;
  const hits = list.filter((i) => i.name.includes(q) || q.includes(i.name));
  const best = hits.sort((a, b) => Math.abs(a.name.length - q.length) - Math.abs(b.name.length - q.length))[0];
  if (best) return best;
  // 同義說法（「面紙」→ 登記的「衛生紙」）
  const alias = pickItem(q, list.map((i) => i.name));
  return alias ? list.find((i) => i.name === alias) ?? null : null;
}

/** 比對存錢目標：完全相同優先，其次互相包含（「旅遊」對到「日本旅遊」）；只有一個目標時沒說名稱也算 */
export function matchGoal(s: SyncState, name: string | null | undefined, today: string): GoalView | null {
  const list = goalViews(s, today).goals;
  const q = (name ?? '').replace(/\s/g, '').replace(/(存錢|儲蓄)?(目標|基金)$/, '');
  if (!q) return list.length === 1 ? list[0] : null;
  const exact = list.find((g) => g.name === (name ?? '').trim());
  if (exact) return exact;
  const hits = list.filter((g) => g.name.includes(q) || q.includes(g.name.replace(/(存錢|儲蓄)?(目標|基金)$/, '')));
  return hits.length === 1 ? hits[0] : hits.sort((a, b) => Math.abs(a.name.length - q.length) - Math.abs(b.name.length - q.length))[0] ?? null;
}

const goalLine = (g: GoalView) => `「${g.name}」已存 ${formatNtd(g.saved)}／${formatNtd(g.targetAmount)}（${Math.round(g.status.progress * 100)}%）`
  + (g.status.done ? '，已達成' : `，還差 ${formatNtd(g.status.remaining)}${g.status.overdue ? '，已過目標日' : `，每月約存 ${formatNtd(g.status.monthly)}`}`);

/** 助手新增的目標顏色（tokens 的計劃色；目標頁可再改） */
const GOAL_COLOR = 'plans';
/** 新增目標沒說目標日：一年後 */
const yearLater = (today: string) => `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;

export interface RespondOpts {
  onlineProvider?: string | null;
  question?: string;
  summary?: string;
  /** ＃108：只列開啟的模組（unknown 說明、開畫面） */
  enabled?: (m: IntentModule) => boolean;
  /** issue 106 這台看得到的聯絡人（含本人的私人聯絡人） */
  contacts?: ContactView[];
  /** 我的成員 id（家人沒有聯絡方式時改連家庭訊息私訊，issue 104-A） */
  me?: string | null;
  /** 隨機來源（今天吃什麼；測試用固定值） */
  random?: () => number;
  now?: number;
}

const DINNER = ['滷肉飯', '水餃', '咖哩飯', '牛肉麵', '炒飯', '義大利麵', '火鍋', '便當', '拉麵', '番茄炒蛋配白飯', '三杯雞', '鍋燒意麵'];

/** 依意圖產生回覆：查詢直接回答；寫入類產生待確認卡片 */
/** 意圖所屬模組（INTENT_DEFS）停用時的回覆；開畫面與不涉及模組的意圖回傳 null */
export function disabledModuleReply(intent: Intent, enabled?: (m: IntentModule) => boolean): Pick<ChatMessage, 'text' | 'link'> | null {
  if (!enabled || intent.intent === 'navigate' || intent.intent === 'unknown') return null;
  const mod = INTENT_DEFS[intent.intent].module;
  if (!mod || enabled(mod)) return null;
  return { text: `${getModule(mod)?.name ?? '這個'}模組沒有開啟，可以到家庭與設定開啟。`, link: { label: '前往家庭與設定', href: '/household' } };
}

export function respond(s: SyncState, intent: Intent, today: string, opts: RespondOpts = {}): Pick<ChatMessage, 'text' | 'card' | 'link' | 'consent' | 'timer' | 'navigate' | 'contact' | 'quick' | 'phoneCheck' | 'readAloud' | 'securityCheck'> {
  const blank: CardFields = { item: '', quantity: '', unit: '', amount: '', store: '', date: today, eventType: 'maintenance', note: '' };
  const amt = (n: number | null | undefined) => (n != null ? String(n) : '');
  // issue 249：意圖所屬模組沒有開啟時不回應（開畫面另外處理，會說明是哪個畫面）
  // 「跟全家說今晚吃火鍋」「跟大家說我晚點到」：是要傳家庭訊息（issue 104-A），不管規則猜成什麼；帶入草稿，按送出才傳
  if (FAMILY_SAY.test(opts.question ?? '')) {
    const body = (opts.question ?? '').replace(FAMILY_SAY, '').trim();
    return { text: '幫你打開全家對話，訊息已填好，按送出才會傳：', link: { label: '前往全家對話', href: `/messages?thread=family${body ? `&text=${encodeURIComponent(body)}` : ''}` } };
  }
  const off = disabledModuleReply(intent, opts.enabled);
  if (off) return off;
  switch (intent.intent) {
    case 'ledger_entry': {
      const type = intent.entryType ?? (ledgerCategory(intent.category ?? 'other').type === 'Income' ? 'Income' : 'Expense');
      const cat = LEDGER_CATEGORIES.find((c) => c.key === intent.category && c.type === type)?.key ?? (type === 'Income' ? 'otherInc' : 'other');
      return { text: `幫你整理成一筆${type === 'Income' ? '收入' : '支出'}，確認後才會記進${intent.personal ? '個人帳' : '共用帳'}：`, card: { kind: 'entry', state: 'pending', fields: { ...blank, title: intent.title ?? '', amount: amt(intent.amount), category: cat, entryType: type, personal: intent.personal ? '1' : '', date: intent.date ?? today } } };
    }
    case 'vehicle_event': {
      const list = activeVehicles(s);
      if (!list.length) return { text: '還沒有登記車輛。先到車輛新增一台車，之後就能用一句話記加油、保養。', link: { label: '前往車輛', href: '/vehicle' } };
      const v = list.find((x) => x.name === intent.vehicle) ?? (list.length === 1 ? list[0] : null);
      const type = intent.recordType ?? 'Fuel';
      return { text: `幫你整理成${RECORD_LABEL[type]}紀錄${v ? '' : `，家裡有 ${list.length} 台車，請選是哪一台`}，確認後才會寫入：`, card: { kind: 'vehicle', state: 'pending', fields: { ...blank, vehicle: v?.name ?? '', recordType: type, amount: amt(intent.amount), odometer: amt(intent.odometer), liters: amt(intent.liters), date: intent.date ?? today } } };
    }
    case 'plan_event':
      // 生日、紀念日（每年重複）改記到「紀念日」：算幾歲／第幾年、可改農曆、送禮預算（#80）
      // 「週六聚餐誰能來」：要問大家，改建議發起出席調查（#80 ②）
      if (POLL_WORD.test(intent.title ?? '')) {
        const title = (intent.title ?? '').replace(POLL_WORD, '').replace(/[？?，,\s]+$/, '').trim();
        const q = new URLSearchParams({ new: '1', ...(title ? { title } : {}), ...(intent.date ? { date: intent.date } : {}) });
        return { text: '要先問家人能不能來，可以發起出席調查，大家回覆後再決定：', link: { label: '發起出席調查', href: `/polls?${q.toString()}` } };
      }
      if (intent.repeat === 'Yearly' && ANNIV_WORD.test(intent.title ?? '')) {
        return { text: '幫你記成紀念日，每年會提前提醒；確認後才會加入：', card: { kind: 'anniversary', state: 'pending', fields: { ...blank, title: annivTitle(intent.title ?? ''), date: intent.date ?? today } } };
      }
      return { text: '幫你整理成家庭計劃的行程，確認後才會加入：', card: { kind: 'plan', state: 'pending', fields: { ...blank, title: intent.title ?? '', date: intent.date ?? today, time: intent.time ?? '', repeat: intent.repeat ?? 'None' } } };
    case 'meal_rsvp': {
      const meal = intent.meal === 'breakfast' ? '早餐' : intent.meal === 'lunch' ? '午餐' : '晚餐';
      return { text: '幫你告訴家人，確認後會加到家庭計劃：', card: { kind: 'meal', state: 'pending', fields: { ...blank, title: `${intent.attend === false ? '不回家吃' : '回家吃'}${meal}`, attend: intent.attend === false ? '' : '1', date: intent.date ?? today } } };
    }
    case 'bill':
      if (intent.billAction === 'paid') {
        // 有對應的固定支出：帶入這期金額，確認後標記這期已繳（不會再提醒）
        const due = openBillDue(s, intent.title ?? '', today);
        const amount = intent.amount ?? due?.amount ?? null;
        return { text: due ? `幫你標記固定支出「${due.bill.name}」這期已繳，確認後會記進家計簿：` : '幫你記下這筆繳費，確認後會記進家計簿：', card: { kind: 'billPaid', state: 'pending', fields: { ...blank, title: due?.bill.name ?? intent.title ?? '', amount: amt(amount), category: due?.bill.category ?? billGuess(intent.title ?? '').category, entryType: 'Expense', date: intent.date ?? today, ...(due ? { billId: due.bill.id, billPeriod: due.period } : {}) } } };
      }
      {
        // 固定支出（#81）：每月／每兩個月／每年的帳單建成固定支出（到期前 7 天與前 1 天提醒）；不重複的才是待辦
        const repeat = /每(兩|2|二)個?月|隔月/.test(opts.question ?? '') ? 'BiMonthly' : intent.repeat ?? 'Monthly';
        const recurring = repeat === 'Monthly' || repeat === 'BiMonthly' || repeat === 'Yearly';
        return { text: recurring ? '幫你建成固定支出，到期前會提醒；確認後才會新增：' : '幫你設定繳費提醒，確認後會加到家庭計劃的待辦：', card: { kind: 'billRemind', state: 'pending', fields: { ...blank, title: intent.title ?? '', amount: amt(intent.amount), date: intent.date ?? today, repeat } } };
      }
    case 'shopping_add': {
      const card = shoppingCard(s, intent.item ?? '', intent.quantity, intent.unit, today);
      return { text: '幫你加到採購清單，確認後才會加入：', card };
    }
    case 'todo':
      return { text: '幫你整理成待辦，確認後會加到家庭計劃：', card: { kind: 'todo', state: 'pending', fields: { ...blank, title: intent.title ?? '', date: intent.date ?? today, repeat: intent.repeat ?? 'None' } } };
    case 'goal': {
      const goals = goalViews(s, today).goals;
      if (intent.goalAction === 'create') {
        return { text: '幫你整理成存錢目標，確認後才會新增：', card: { kind: 'goalCreate', state: 'pending', fields: { ...blank, title: intent.title ?? '', amount: amt(intent.amount), date: intent.date && intent.date > today ? intent.date : yearLater(today) } } };
      }
      if (!goals.length) return { text: '還沒有存錢目標。可以說「新增存錢目標 日本旅遊 5萬 明年底」，或到目標頁新增。', link: { label: '前往目標', href: '/plans/goals' } };
      const g = matchGoal(s, intent.title, today);
      if (intent.goalAction === 'deposit') {
        return { text: `幫你存進${g ? `「${g.name}」` : `目標，家裡有 ${goals.length} 個目標，請選是哪一個`}，確認後會記進家計簿的儲蓄：`, card: { kind: 'goalDeposit', state: 'pending', fields: { ...blank, title: g?.name ?? '', amount: amt(intent.amount), date: intent.date ?? today } } };
      }
      if (g && intent.title) return { text: `${goalLine(g)}。`, link: { label: '前往目標', href: '/plans/goals' } };
      if (intent.title) return { text: `沒有叫「${intent.title}」的目標。${goals.slice(0, 3).map(goalLine).join('；')}。`, link: { label: '前往目標', href: '/plans/goals' } };
      return { text: `${goals.slice(0, 3).map(goalLine).join('；')}${goals.length > 3 ? `，還有 ${goals.length - 3} 個目標` : ''}。`, link: { label: '前往目標', href: '/plans/goals' } };
    }
    case 'phone_check': {
      const scope = intent.phoneScope ?? 'all';
      return { text: scope === 'all' ? '幫你檢查手機的設定：' : `幫你檢查跟${PHONE_SCOPE_LABEL[scope]}有關的設定：`, phoneCheck: { scope } };
    }
    case 'phone_security':
      return { text: '幫你檢查有沒有 App 拿了危險的權限：', securityCheck: true };
    case 'read_aloud':
      return { text: '拍一張要念的東西，我念給你聽：', readAloud: true };
    case 'life_query':
      // 實際內容由畫面讀生活資訊快取回答（lifeAnswer）；這裡只是沒有快取時的退路
      return { text: '生活資訊在這裡看：', link: { label: '前往生活資訊', href: '/life' } };
    case 'contact_action': {
      const verb = intent.channel === 'line' ? '傳 LINE' : intent.channel === 'sms' ? '傳簡訊' : '打電話';
      const c = matchContactName(opts.contacts ?? [], intent.contact ?? '');
      if (!c) return { text: `通訊錄裡沒有「${intent.contact}」。可以先到通訊錄新增，之後說「${verb === '打電話' ? '打給' : `${verb}給`}${intent.contact}」就能直接聯絡。`, link: { label: '前往通訊錄', href: '/contacts' } };
      const actions = contactActions(c);
      const want = actionFor(actions, intent.channel);
      if (!actions.length) {
        // 家人：沒有電話或 LINE 也能用家庭訊息私訊（端對端加密）
        if (c.memberId && !c.mine && opts.me) return { text: `「${c.name}」還沒有分享電話或 LINE，可以先用家庭訊息私訊。`, link: { label: `私訊${c.name}`, href: `/messages?thread=${encodeURIComponent(dmThread(opts.me, c.memberId))}` } };
        return { text: `「${c.name}」還沒有填聯絡方式${c.memberId && !c.mine ? '，或本人還沒分享給家人' : ''}。`, link: { label: '前往通訊錄', href: '/contacts' } };
      }
      return {
        text: want ? `要${verb}給「${c.name}」嗎？點下方按鈕開啟${want.kind === 'call' ? '撥號畫面（不會直接撥出）' : want.label}。` : `「${c.name}」沒有填${verb === '傳 LINE' ? ' LINE' : verb === '傳簡訊' ? '手機' : '電話'}，可以改用下面的方式聯絡。`,
        contact: { name: c.name, actions, primary: want?.kind ?? null },
      };
    }
    case 'navigate': {
      const nav = intent.target ? NAV_TARGETS[intent.target] : null;
      if (!nav) return { text: '這個畫面還沒有推出。' };
      if (nav.module && opts.enabled && !opts.enabled(nav.module)) return { text: `「${nav.label}」模組沒有開啟，可以到家庭與設定開啟。`, link: { label: '前往家庭與設定', href: '/household' } };
      return { text: `開啟「${nav.label}」。`, link: { label: `前往${nav.label}`, href: nav.href }, navigate: nav.href };
    }
    case 'circle_lend':
      if (intent.direction === 'return') return { text: `「${intent.item}」歸還要由借出的一方在親友圈按「確認已歸還」，開啟親友圈：`, link: { label: '前往親友圈', href: '/circles' } };
      return { text: intent.direction === 'borrow' ? `向「${intent.circle}」借「${intent.item}」要在親友圈確認對方有登記可借，開啟親友圈：` : `借「${intent.item}」給「${intent.circle}」要在親友圈選擇借用請求後確認，開啟親友圈：`, link: { label: '前往親友圈', href: '/circles' } };
    case 'tool':
      if (intent.tool === 'timer' && intent.minutes) {
        const label = intent.minutes < 1 ? `${Math.round(intent.minutes * 60)} 秒` : `${intent.minutes} 分鐘`;
        return { text: `開始計時 ${label}。這個計時只在畫面開著時倒數。`, timer: { endsAt: new Date((opts.now ?? Date.now()) + intent.minutes * 60_000).toISOString(), minutes: intent.minutes } };
      }
      return { text: `今天吃「${DINNER[Math.floor((opts.random ?? Math.random)() * DINNER.length) % DINNER.length]}」如何？不喜歡就再問一次。` };
    case 'query_stock': {
      const it = matchItem(s, intent.item, 'Consumable');
      if (!it) return { text: `家裡沒有登記「${intent.item}」。要新增的話可以到物品頁按 ＋。`, link: { label: '前往物品', href: '/items' } };
      const loc = locationPath(locationNodes(s), it.defaultLocationId);
      const soon = batchViews(s, it.id).find((b) => b.remaining > 0 && b.expiryDate);
      const parts = [`${it.name}還有 ${formatQuantity(it.stock, it.baseUnit, it.conversions)}`];
      if (loc) parts.push(`放在${loc}`);
      if (it.safetyStock != null) parts.push(it.low ? `低於安全存量 ${it.safetyStock} ${it.baseUnit}，已在採購清單` : `安全存量 ${it.safetyStock} ${it.baseUnit}`);
      if (soon) parts.push(`最早 ${soon.expiryDate!.replace(/-/g, '/')} 到期`);
      return { text: `${parts.join('，')}。`, link: { label: `查看「${it.name}」`, href: `/item/${it.id}` } };
    }
    case 'purchase':
    case 'consume':
    case 'discard': {
      const it = matchItem(s, intent.item, 'Consumable');
      const fields: CardFields = { ...blank, item: it?.name ?? intent.item ?? '', quantity: intent.quantity != null ? String(intent.quantity) : intent.allUsed && it && it.stock > 0 ? String(Math.round(it.stock * 100) / 100) : '1', unit: intent.unit ?? it?.baseUnit ?? '', amount: intent.amount != null ? String(intent.amount) : '', store: intent.store ?? '', date: intent.date ?? today };
      const text = intent.intent === 'purchase' ? '幫你整理成採購紀錄，確認後才會寫入：' : intent.intent === 'consume' ? '幫你整理成使用紀錄，確認後才會扣庫存：' : '幫你整理成丟棄紀錄，確認後才會扣庫存：';
      return { text, card: { kind: intent.intent, fields, state: 'pending' } };
    }
    case 'asset_event': {
      const it = matchItem(s, intent.asset, 'Asset');
      return { text: '幫你整理成設備紀錄，確認後才會寫入：', card: { kind: 'asset_event', fields: { ...blank, item: it?.name ?? intent.asset ?? '', amount: intent.amount != null ? String(intent.amount) : '', date: intent.date ?? today, eventType: intent.eventType ?? 'maintenance' }, state: 'pending' } };
    }
    case 'needs_cloud':
      if (opts.onlineProvider && opts.summary != null) {
        return { text: `這類分析需要把彙總數字送到 ${opts.onlineProvider}。只會送出共用帳近 3 個月的分類支出與本月預算，不含個別帳目、備註或個人帳。要送出嗎？`, consent: { question: opts.question ?? '', summary: opts.summary, state: 'pending' } };
      }
      return { text: '這類分析問題需要線上模型。可以到助手設定開啟線上模型，或先看報表與預算頁的趨勢和提示。', link: { label: '前往報表', href: '/ledger/report' } };
    default: {
      const help = helpText(opts.enabled, appModules().flatMap((m) => (m.assistHelp ? [{ module: m.key, line: m.assistHelp }] : [])));
      // 沒有 AI 模型也能接話：依句中的物品、金額、日期提出看得懂的說法（點了直接送出）
      const quick = opts.question ? ruleSuggestions(opts.question, { today, items: liveRows<{ name: string; trackingType: string }>(s, 'item').filter((i) => i.trackingType === 'Consumable').map((i) => i.name), goals: goalViews(s, today).goals.map((g) => g.name) }) : [];
      return quick.length ? { text: `是不是想說下面這幾句？點一下就能送出。\n\n${help}`, quick } : { text: help };
    }
  }
}

const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(/,/g, '')));

/** 確認後會：列出連動結果 */
export function cardEffects(s: SyncState, c: Card): string[] {
  const f = c.fields;
  switch (c.kind) {
    case 'entry': case 'billPaid': {
      const n = num(f.amount ?? '');
      const bill = c.kind === 'billPaid' && f.billId ? billViews(s, null, null).find((b) => b.id === f.billId) : null;
      if (bill && f.billPeriod) return [`固定支出「${bill.name}」${billPeriodLabel(bill, f.billPeriod)}標記已繳，不會再提醒`, `共用帳記一筆支出${n ? ` ${formatNtd(n)}` : ''}（${ledgerCategory(bill.category, 'Expense').name}）`];
      return [`${f.personal ? '個人帳' : '共用帳'}記一筆${f.entryType === 'Income' ? '收入' : '支出'}${n ? ` ${formatNtd(n)}` : ''}（${ledgerCategory(f.category ?? 'other', f.entryType ?? 'Expense').name}）`];
    }
    case 'vehicle': {
      const n = num(f.amount ?? '');
      const out = [`記錄${RECORD_LABEL[f.recordType ?? 'Fuel']}${f.vehicle ? `（${f.vehicle}）` : ''}`];
      if (n) out.push(`記帳 ${formatNtd(n)}（交通）`);
      if (num(f.odometer ?? '')) out.push(`里程更新為 ${num(f.odometer ?? '')!.toLocaleString('en-US')} km`);
      return out;
    }
    case 'plan': return [`加入家庭計劃 ${f.date.replace(/-/g, '/')}${f.time ? ` ${f.time}` : ''}${f.repeat === 'Yearly' ? '，每年重複' : f.repeat === 'Monthly' ? '，每月重複' : f.repeat === 'Weekly' ? '，每週重複' : ''}`];
    case 'meal': return [`家庭計劃 ${f.date.replace(/-/g, '/')} 顯示「${f.title}」，家人都看得到`];
    case 'todo': return [`加入待辦，${f.date.replace(/-/g, '/')} 到期${f.repeat === 'Yearly' ? '，每年重複' : f.repeat === 'Monthly' ? '，每月重複' : f.repeat === 'Weekly' ? '，每週重複' : ''}`];
    case 'anniversary': {
      const k = annivKind(f.title ?? '');
      return [`新增${ANNIVERSARY_KIND_LABEL[k]}，每年${/農曆/.test(f.title ?? '') ? '農曆' : ''} ${Number(f.date.slice(5, 7))}/${Number(f.date.slice(8, 10))}`, '提前 7 天與當天提醒；要改農曆、送禮預算到紀念日頁編輯'];
    }
    case 'goalDeposit': {
      const n = num(f.amount ?? '');
      return [`存入「${f.title || '未選'}」${n ? formatNtd(n) : ''}`, '家計簿記一筆儲蓄轉帳（不算支出）'];
    }
    case 'goalCreate': {
      const n = num(f.amount ?? '');
      return [`新增存錢目標，${f.date.replace(/-/g, '/')} 前存到${n ? ` ${formatNtd(n)}` : '目標金額'}`];
    }
    case 'shopping': {
      const it = matchItem(s, f.item, 'Consumable');
      return [`加入採購清單「${it?.name ?? f.item}」${f.quantity} ${f.unit}${it ? '' : '（家裡沒有登記，先用文字記下）'}`];
    }
    case 'billRemind': {
      const name = billName(f.title ?? '');
      if (f.repeat === 'Monthly' || f.repeat === 'BiMonthly' || f.repeat === 'Yearly') {
        const d = Number(f.date.slice(8, 10)); const m = Number(f.date.slice(5, 7));
        const when = f.repeat === 'Monthly' ? `每月 ${d} 號` : f.repeat === 'Yearly' ? `每年 ${m}/${d}` : `每兩個月（${monthsFrom('BiMonthly', m)[0] % 2 ? '單' : '雙'}月）${d} 號`;
        return [`新增固定支出「${name}」，${when}截止`, `到期前 7 天與前 1 天提醒；繳了說「繳了${name}」就會標記這期已繳`];
      }
      return [`加入待辦「繳${name}」，${f.date.replace(/-/g, '/')} 前一天提醒`];
    }
    default: break;
  }
  if (c.kind === 'asset_event') {
    const out = [`記錄${f.eventType === 'repair' ? '維修' : '保養'}`];
    if (num(f.amount)) out.push(`記帳 ${formatNtd(num(f.amount)!)}（居家維護）`);
    return out;
  }
  const it = matchItem(s, f.item, 'Consumable');
  const q = num(f.quantity) ?? 0;
  if (c.kind === 'purchase') {
    const out: string[] = [];
    if (it) {
      const base = toBase(q, it.baseUnit, it.conversions, f.unit || it.baseUnit);
      out.push(`入庫 ${q} ${f.unit || it.baseUnit}${base != null && (f.unit || it.baseUnit) !== it.baseUnit ? `（${base} ${it.baseUnit}）` : ''}`);
      if (liveRows<ShoppingRow>(s, 'shopping').some((r) => r.status === 'Pending' && r.itemId === it.id)) out.push(`劃掉採購清單「${it.name}」`);
    } else out.push('家裡沒有這個物品，只記帳不入庫');
    if (num(f.amount)) out.push(`記帳 ${formatNtd(num(f.amount)!)}（日用品）`);
    return out;
  }
  // 沒登記的物品：確認時會擋下，先在卡上說明（可改成已登記的名稱）
  if (!it) return [f.item.trim() ? `家裡沒有登記「${f.item.trim()}」，請改成已登記的物品名稱，或先到物品頁新增` : '請輸入物品名稱'];
  const all = c.kind === 'consume' && q >= it.stock;
  return [all ? `全部用完（${q} ${f.unit || it.baseUnit}），用完日 ${f.date.replace(/-/g, '/')}` : `扣除 ${q} ${f.unit || it.baseUnit}（先扣最早到期的批次）`, ...(all ? ['加入採購清單'] : [])];
}

/** 加上來源對話（SourceMessageId），追溯資料由哪段對話產生 */
function tagSource(ops: OpDraft[], msgId: string): OpDraft[] {
  return ops.map((o) => (o.kind === 'create' && (o.entity === 'transaction' || o.entity === 'assetEvent' || o.entity === 'ledgerEntry' || o.entity === 'purchaseLine' || o.entity === 'vehicleRecord' || o.entity === 'planEvent') ? { ...o, fields: { ...o.fields, sourceMessageId: msgId } } : o));
}

/** 確認寫入：驗證欄位並產生 Mutation；缺必要欄位回傳 { field, error } */
export interface ConfirmCtx {
  /** 目前成員（行程指派、車輛紀錄、個人帳） */
  me?: string | null;
  meName?: string;
  /** 今天（YYYY-MM-DD；測試用，預設裝置日期） */
  today?: string;
  /** 個人帳加密（session.sealPersonal）；沒有時不能記個人帳 */
  seal?: (f: EntryFields) => string;
}

export function confirmCard(s: SyncState, c: Card, msgId: string, ctx: ConfirmCtx = {}): { mutation: Mutation; result: { text: string; href: string } } | { field: keyof CardFields; error: string } {
  const f = c.fields;
  const q = num(f.quantity);
  const amount = num(f.amount);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return { field: 'date', error: '日期格式應為 YYYY-MM-DD' };
  if (amount != null && !(amount > 0)) return { field: 'amount', error: '金額需大於 0' };

  if (c.kind === 'billPaid' && f.billId && f.billPeriod) {
    if (amount == null) return { field: 'amount', error: '請輸入金額' };
    const bill = billViews(s, null, null).find((b) => b.id === f.billId);
    if (!bill) return { field: 'title', error: '這筆固定支出已被刪除' };
    const payments = paymentViews(s, null, null);
    if (payments.some((p) => p.billId === bill.id && p.period === f.billPeriod)) return { field: 'title', error: `「${bill.name}」${billPeriodLabel(bill, f.billPeriod)}已經標記過` };
    const m = mutations.payBill(bill, f.billPeriod, { amount, date: f.date, paymentMethod: lastPaymentMethod(bill, payments) }, ctx.me ?? null);
    if (typeof m === 'string') return { field: 'amount', error: m };
    return { mutation: { ...m, ops: tagSource(m.ops, msgId) }, result: { text: `已繳「${bill.name}」${formatNtd(amount)}`, href: '/ledger/bills' } };
  }
  if (c.kind === 'entry' || c.kind === 'billPaid') {
    if (amount == null) return { field: 'amount', error: '請輸入金額' };
    const type = f.entryType ?? 'Expense';
    const title = (f.title ?? '').trim();
    const fields: EntryFields = { type, amount, date: f.date, category: ledgerCategory(f.category ?? 'other', type).key, paymentMethod: 'Cash', note: c.kind === 'billPaid' ? `繳${title.replace(/^繳/, '')}` : title, source: 'Manual', sourceRefId: null };
    const personal = !!f.personal;
    if (personal && (!ctx.me || !ctx.seal)) return { field: 'personal', error: '個人帳要先在家計簿設定個人帳金鑰' };
    const m = mutations.addEntry(fields, personal ? ctx.me! : null, personal ? ctx.seal : undefined);
    if (typeof m === 'string') return { field: 'amount', error: m };
    return { mutation: { ...m, ops: tagSource(m.ops, msgId) }, result: { text: `已記一筆 ${formatNtd(amount)}${fields.note ? `・${fields.note}` : ''}`, href: '/ledger' } };
  }
  if (c.kind === 'shopping') {
    if (!f.item.trim()) return { field: 'item', error: '請輸入品項' };
    if (!(q != null && q > 0)) return { field: 'quantity', error: '數量需大於 0' };
    const it = matchItem(s, f.item, 'Consumable');
    if (it && liveRows<ShoppingRow>(s, 'shopping').some((r) => r.status === 'Pending' && r.itemId === it.id)) return { field: 'item', error: `「${it.name}」已在採購清單` };
    const m = mutations.addShopping({ itemId: it?.id ?? null, name: it?.name ?? f.item.trim(), quantity: q, unit: (f.unit || it?.baseUnit || '個').trim() });
    return { mutation: m, result: { text: `已把「${it?.name ?? f.item.trim()}」加入採購清單`, href: '/shopping' } };
  }
  if (c.kind === 'goalDeposit') {
    const today = ctx.today ?? new Date().toISOString().slice(0, 10);
    const goals = goalViews(s, today).goals;
    const g = matchGoal(s, f.title, today);
    if (!g) return { field: 'title', error: goals.length ? `請選擇目標（${goals.map((x) => x.name).join('、')}）` : '還沒有存錢目標' };
    if (amount == null) return { field: 'amount', error: '請輸入金額' };
    const m = mutations.deposit(g, amount, f.date, ctx.me ?? null);
    if (typeof m === 'string') return { field: 'amount', error: m };
    return { mutation: { ...m, ops: tagSource(m.ops, msgId) }, result: { text: `已存入「${g.name}」${formatNtd(amount)}`, href: '/plans/goals' } };
  }
  if (c.kind === 'anniversary') {
    const name = annivName(f.title ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return { field: 'date', error: '請輸入日期，例如 2027-06-12' };
    const today = ctx.today ?? new Date().toISOString().slice(0, 10);
    // 「奶奶生日農曆 3/5」：月日照說的數字，標成農曆
    const m = mutations.saveAnniversary(null, { name, kind: annivKind(name), month: Number(f.date.slice(5, 7)), day: Number(f.date.slice(8, 10)), year: null, lunar: /農曆/.test(f.title ?? ''), remindDays: [...DEFAULT_REMIND_DAYS] }, Number(today.slice(0, 4)));
    if (typeof m === 'string') return { field: m.includes('名稱') ? 'title' : 'date', error: m };
    return { mutation: { ...m, ops: tagSource(m.ops, msgId) }, result: { text: `已新增紀念日「${name}」`, href: m.ids?.id ? `/anniversaries?open=${m.ids.id}` : '/anniversaries' } };
  }
  if (c.kind === 'goalCreate') {
    if (amount == null) return { field: 'amount', error: '請輸入目標金額' };
    const today = ctx.today ?? new Date().toISOString().slice(0, 10);
    const m = mutations.saveGoal(null, { name: f.title ?? '', targetAmount: amount, targetDate: f.date, color: GOAL_COLOR, startDate: today });
    if (typeof m === 'string') return { field: m.includes('名稱') ? 'title' : m.includes('金額') ? 'amount' : 'date', error: m };
    return { mutation: { ...m, ops: tagSource(m.ops, msgId) }, result: { text: `已新增目標「${(f.title ?? '').trim()}」`, href: '/plans/goals' } };
  }
  if (c.kind === 'vehicle') {
    const list = activeVehicles(s);
    const v = list.find((x) => x.name === (f.vehicle ?? '').trim());
    if (!v) return { field: 'vehicle', error: list.length ? `請選擇車輛（${list.map((x) => x.name).join('、')}）` : '還沒有登記車輛' };
    if (amount == null) return { field: 'amount', error: '請輸入金額' };
    const type = f.recordType ?? 'Fuel';
    const odo = num(f.odometer ?? '');
    const liters = num(f.liters ?? '');
    const m = mutations.addRecord(v, { type, date: f.date, odometer: odo, amount, liters, fullTank: false, note: '', isRegularService: type === 'Service' }, ctx.me ?? null);
    if (typeof m === 'string') return { field: m.includes('里程') ? 'odometer' : m.includes('數量') ? 'liters' : 'amount', error: m };
    return { mutation: { ...m, ops: tagSource(m.ops, msgId) }, result: { text: `已記錄${v.name}${RECORD_LABEL[type]} ${formatNtd(amount)}`, href: '/vehicle' } };
  }
  if (c.kind === 'billRemind' && (f.repeat === 'Monthly' || f.repeat === 'BiMonthly' || f.repeat === 'Yearly')) {
    const name = billName(f.title ?? '');
    if (!name) return { field: 'title', error: '請輸入帳單名稱' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return { field: 'date', error: '請輸入下次繳費日，例如 2027-01-10' };
    if (billViews(s, null, null).some((b) => b.name === name)) return { field: 'title', error: `已經有固定支出「${name}」，可以到固定支出修改` };
    const today = ctx.today ?? new Date().toISOString().slice(0, 10);
    const month = Number(f.date.slice(5, 7));
    const frequency: BillFrequency = f.repeat;
    const g = billGuess(name);
    const m = mutations.saveBill(null, {
      name, kind: g.kind, category: g.category, frequency, months: frequency === 'Monthly' ? [] : frequency === 'Yearly' ? [month] : monthsFrom('BiMonthly', month),
      dueDay: Number(f.date.slice(8, 10)), windowStart: null, dueOffset: 0, amount, estimate: amount == null, remindDays: [7, 1], paymentMethod: null, vehicleId: null, policyId: null, taxKey: null, startDate: today, endDate: null, firstAmount: null, active: true,
    }, null);
    if (typeof m === 'string') return { field: m.includes('日') ? 'date' : m.includes('金額') ? 'amount' : 'title', error: m };
    return { mutation: { ...m, ops: tagSource(m.ops, msgId) }, result: { text: `已新增固定支出「${name}」`, href: '/ledger/bills' } };
  }
  if (c.kind === 'plan' || c.kind === 'meal' || c.kind === 'billRemind' || c.kind === 'todo') {
    const time = (f.time ?? '').trim();
    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { field: 'time', error: '時間格式應為 HH:MM' };
    const title = (f.title ?? '').trim();
    if (!title) return { field: 'title', error: c.kind === 'billRemind' ? '請輸入帳單名稱' : c.kind === 'todo' ? '請輸入待辦內容' : '請輸入標題' };
    const fullTitle = c.kind === 'meal' ? `${ctx.meName ? `${ctx.meName} ` : ''}${title}` : c.kind === 'billRemind' ? `繳${title.replace(/^繳/, '')}${amount ? ` ${formatNtd(amount)}` : ''}` : title;
    const m = mutations.savePlan(null, {
      kind: c.kind === 'billRemind' || c.kind === 'todo' ? 'Todo' : 'Event', title: fullTitle, startDate: f.date, endDate: null,
      allDay: c.kind !== 'plan' || !time, startTime: c.kind === 'plan' && time ? time : null,
      repeat: c.kind === 'meal' || f.repeat === 'BiMonthly' ? 'None' : f.repeat ?? 'None', remind: c.kind === 'billRemind' ? 'Day1' : c.kind === 'todo' ? 'None' : c.kind === 'plan' && time ? 'Min30' : 'None',
      assignees: c.kind === 'meal' && ctx.me ? [ctx.me] : [],
    });
    if (typeof m === 'string') return { field: m.includes('時間') ? 'time' : m.includes('標題') ? 'title' : 'date', error: m };
    return { mutation: { ...m, ops: tagSource(m.ops, msgId) }, result: { text: `已加入「${fullTitle}」`, href: c.kind === 'billRemind' || c.kind === 'todo' ? '/plans/todos' : '/plans' } };
  }

  if (c.kind === 'expiry') {
    const it = matchItem(s, f.item, 'Consumable');
    if (!it) return { field: 'item', error: `家裡沒有登記「${f.item}」` };
    const batches = batchViews(s, it.id).filter((b) => b.remaining > 0);
    if (!batches.length) return { field: 'item', error: `「${it.name}」目前沒有庫存，入庫時再填效期` };
    // 先補沒有效期的批次（最早入庫的），都有效期時更新最新一批
    const target = batches.filter((b) => !b.expiryDate).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0] ?? [...batches].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    const ops: OpDraft[] = [...mutations.updateBatch(target.id, { expiryDate: f.date }).ops];
    if (!it.trackExpiry) ops.push(...mutations.updateItem(it, { trackExpiry: true }).ops);
    return { mutation: { label: `補「${it.name}」效期`, ops: tagSource(ops, msgId) }, result: { text: `已補上「${it.name}」效期 ${f.date.replace(/-/g, '/')}`, href: `/item/${it.id}` } };
  }

  if (c.kind === 'asset_event') {
    const it = matchItem(s, f.item, 'Asset');
    if (!it?.asset) return { field: 'item', error: `找不到設備「${f.item}」` };
    const m = mutations.assetEvent(s, it.asset, { type: f.eventType === 'repair' ? 'Repair' : 'Maintenance', eventDate: f.date, description: f.note.trim(), cost: amount });
    if (typeof m === 'string') return { field: 'item', error: m };
    return { mutation: { ...m, ops: tagSource(m.ops, msgId) }, result: { text: `已記錄「${it.name}」${f.eventType === 'repair' ? '維修' : '保養'}`, href: `/asset/${it.id}` } };
  }

  if (!f.item.trim()) return { field: 'item', error: '請輸入物品' };
  if (!(q != null && q > 0)) return { field: 'quantity', error: '數量需大於 0' };
  const it = matchItem(s, f.item, 'Consumable');

  if (c.kind === 'purchase') {
    if (amount == null) return { field: 'amount', error: '請輸入金額' };
    const pending = it ? liveRows<ShoppingRow>(s, 'shopping').find((r) => r.status === 'Pending' && r.itemId === it.id) : undefined;
    const m = mutations.purchase(s, { date: f.date, store: f.store.trim(), paymentMethod: 'Cash', ownerUserId: null, total: amount, lines: [{ itemId: it?.id ?? null, freeText: it ? null : f.item.trim(), quantity: q, unit: f.unit || it?.baseUnit || '個', amount, shoppingListItemId: pending?.id ?? null }], source: 'Assistant' });
    if (typeof m === 'string') return { field: m.includes('單位') ? 'unit' : 'item', error: m };
    return { mutation: { ...m, ops: tagSource(m.ops, msgId) }, result: { text: `已記錄採購「${it?.name ?? f.item.trim()}」${formatNtd(amount)}`, href: `/purchase/${m.purchaseId}` } };
  }

  if (!it) return { field: 'item', error: `家裡沒有登記「${f.item}」` };
  const base = toBase(q, it.baseUnit, it.conversions, f.unit || it.baseUnit);
  const m = c.kind === 'consume' && base != null && base >= it.stock - 1e-9
    ? mutations.markUsedUp(s, it, { amount: 'all', date: f.date })
    : mutations.transaction(s, it, { type: c.kind === 'consume' ? 'Use' : 'Discard', quantity: q, unit: f.unit || it.baseUnit, reason: c.kind === 'discard' ? '過期或損壞' : null, occurredOn: f.date });
  if (typeof m === 'string') return { field: m.includes('單位') ? 'unit' : 'quantity', error: m };
  return { mutation: { ...m, ops: tagSource(m.ops, msgId) }, result: { text: `已${c.kind === 'consume' ? '扣除' : '丟棄'}「${it.name}」${q} ${f.unit || it.baseUnit}`, href: `/item/${it.id}` } };
}

/** 照片辨識結果 → 回覆：收據開啟採購單、效期產生補效期卡片、商品給快速回覆 */
export function photoReply(s: SyncState, r: PhotoResult, today: string): Pick<ChatMessage, 'text' | 'card' | 'receipt' | 'quick'> {
  const blank: CardFields = { item: '', quantity: '', unit: '', amount: '', store: '', date: today, eventType: 'maintenance', note: '' };
  if (r.kind === 'receipt') {
    const n = r.items.length;
    return { text: `讀到一張${r.store ? `「${r.store}」的` : ''}收據${r.date ? `（${r.date.replace(/-/g, '/')}）` : ''}：${n ? `${n} 個品項` : '沒有讀到品項'}${r.total != null ? `，總額 ${formatNtd(r.total)}` : ''}。開啟採購單逐項確認後才會寫入。`, receipt: r };
  }
  if (r.kind === 'expiry') {
    const it = matchItem(s, r.product, 'Consumable');
    return { text: `讀到有效期限 ${r.expiryDate!.replace(/-/g, '/')}${r.product ? `（${r.product}）` : ''}。確認是哪個物品後補上：`, card: { kind: 'expiry', fields: { ...blank, item: it?.name ?? r.product ?? '', date: r.expiryDate! }, state: 'pending' } };
  }
  if (r.kind === 'product' && r.product) {
    const it = matchItem(s, r.product, 'Consumable');
    const name = it?.name ?? r.product;
    return { text: `看起來是「${r.product}」${it ? `，家裡登記為「${it.name}」` : '，家裡還沒有登記'}。要做什麼？`, quick: [`${name}還剩多少`, `${name}用完了`, `買了${name}`] };
  }
  return { text: '看不出是收據、效期標籤或商品，換個角度或拍清楚一點再試試。' };
}
