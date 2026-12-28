import { APP_NAME } from '../brand';
/**
 * AI 助手意圖 schema（與 poc/gemini-nano IntentSchema.kt 相同）：
 * 本機 Gemini、線上模型與內建規則輸出同一種 JSON，App 只認 schema，不管哪個引擎。
 * 意圖目錄（例句、模組、快速指令）見 ./intentCatalog，#108 新意圖的規則見 ./intentRules。
 */
import { addDays } from '../stock';
import { emptyIntent, INTENT_DEFS, INTENTS, NAV_TARGETS, type Intent, type IntentKind, type LifeTopic, type NavTarget } from './intentCatalog';
import { earlyRules, planRule } from './intentRules';
import { PHONE_SCOPES, phoneCheckScope } from './phoneCheck';
import { seeHearRule } from './readAloud';
import { phoneSecurityRule } from './phoneSecurity';
import { canonicalOf, clean, cnNumber, futureDate, normalize, pick, pickItem, relDate, STORE_ALIASES, timeOf, UNITS } from './intentText';

export * from './intentCatalog';
export * from './phoneCheck';
export * from './readAloud';
export * from './phoneSecurity';
export { BILL_ALIASES, canonicalOf, futureDate, ITEM_ALIASES, pickItem, STORE_ALIASES, timeOf } from './intentText';

/** 模型偶爾會包 ```json 或多講話：抓出第一個完整 JSON 物件 */
export function extractJson(raw: string): string | null {
  const s = raw.replace(/```json/g, '').replace(/```/g, '');
  const start = s.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (esc) { esc = false; continue; }
    if (c === '\\') esc = true;
    else if (c === '"') inStr = !inStr;
    else if (!inStr && c === '{') depth++;
    else if (!inStr && c === '}' && --depth === 0) return s.slice(start, i + 1);
  }
  return null;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() && v.trim() !== 'null' ? v.trim() : null);
const num = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') { const n = Number(v.replace(/[,元\s]/g, '')); return v.trim() && Number.isFinite(n) ? n : null; }
  return null;
};

const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | null => (typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : null);
const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : v === 'true' ? true : v === 'false' ? false : null);
const LIFE_TOPICS: readonly LifeTopic[] = ['weather', 'rain', 'air', 'oil', 'suspension', 'invoice', 'rail', 'bus', 'holiday', 'alert', 'uv', 'sun', 'almanac', 'festival'];
const NAV_KEYS = Object.keys(NAV_TARGETS) as NavTarget[];

/** 必要欄位（舊的 7 種意圖不變；#108 新意圖各自的必要欄位） */
function missingField(r: Intent): string | null {
  switch (r.intent) {
    case 'query_stock': case 'consume': case 'discard': case 'purchase': return r.item ? null : 'item';
    case 'asset_event': return !r.asset ? 'asset' : !r.eventType ? 'event_type' : null;
    case 'ledger_entry': return r.amount == null ? 'amount' : null;
    case 'vehicle_event': return r.recordType ? null : 'record_type';
    case 'plan_event': return !r.title ? 'title' : !r.date ? 'date' : null;
    case 'meal_rsvp': return r.attend == null ? 'attend' : null;
    case 'bill': return !r.title ? 'title' : !r.billAction ? 'bill_action' : null;
    case 'life_query': return r.topic ? null : 'topic';
    case 'contact_action': return r.contact ? null : 'contact';
    case 'navigate': return r.target ? null : 'target';
    case 'phone_check': return r.phoneScope ? null : 'phone_scope';
    case 'circle_lend': return r.item ? null : 'item';
    case 'tool': return r.tool ? null : 'tool';
    case 'shopping_add': return r.item ? null : 'item';
    case 'todo': return r.title ? null : 'title';
    case 'goal': return !r.goalAction ? 'goal_action' : r.goalAction === 'deposit' && r.amount == null ? 'amount' : r.goalAction === 'create' && (!r.title || r.amount == null) ? (r.title ? 'amount' : 'title') : null;
    default: return null;
  }
}

/** 不信任模型輸出：intent 合法、必要欄位齊全、日期格式正確，否則視為失敗（相容只有舊欄位的輸出） */
export function parseIntentJson(raw: string): { ok: true; intent: Intent } | { ok: false; reason: string } {
  const json = extractJson(raw);
  if (!json) return { ok: false, reason: '找不到 JSON' };
  let o: Record<string, unknown>;
  try { o = JSON.parse(json); } catch { return { ok: false, reason: 'JSON 格式錯誤' }; }
  const intent = o.intent as IntentKind;
  if (!INTENTS.includes(intent)) return { ok: false, reason: `intent 不合法：${String(o.intent)}` };
  const et = str(o.event_type ?? o.eventType);
  const r: Intent = { intent, item: str(o.item), quantity: num(o.quantity), unit: str(o.unit), amount: num(o.amount), store: str(o.store), date: str(o.date), asset: str(o.asset), eventType: et === 'maintenance' || et === 'repair' ? et : null };
  if (!['query_stock', 'purchase', 'consume', 'discard', 'asset_event', 'needs_cloud', 'unknown'].includes(intent)) {
    const set = <K extends keyof Intent>(k: K, v: Intent[K] | null | undefined) => { if (v != null) r[k] = v as Intent[K]; };
    set('title', str(o.title));
    set('category', str(o.category));
    set('entryType', oneOf(o.entry_type ?? o.entryType, ['Income', 'Expense'] as const));
    if (bool(o.personal)) r.personal = true;
    set('vehicle', str(o.vehicle));
    set('recordType', oneOf(o.record_type ?? o.recordType, ['Fuel', 'Charge', 'Service', 'Repair', 'Parking'] as const));
    set('odometer', num(o.odometer));
    set('liters', num(o.liters));
    const time = str(o.time);
    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { ok: false, reason: `時間格式錯誤：${time}` };
    set('time', time);
    set('repeat', oneOf(o.repeat, ['None', 'Weekly', 'Monthly', 'Yearly'] as const));
    set('meal', oneOf(o.meal, ['breakfast', 'lunch', 'dinner'] as const));
    set('attend', bool(o.attend));
    set('billAction', oneOf(o.bill_action ?? o.billAction, ['remind', 'paid'] as const));
    const due = num(o.due_day ?? o.dueDay);
    set('dueDay', due != null && Number.isInteger(due) && due >= 1 && due <= 31 ? due : null);
    set('topic', oneOf(o.topic, LIFE_TOPICS));
    set('contact', str(o.contact));
    set('channel', oneOf(o.channel, ['call', 'line', 'sms'] as const));
    set('target', oneOf(o.target, NAV_KEYS));
    set('circle', str(o.circle));
    set('direction', oneOf(o.direction, ['lend', 'borrow', 'return'] as const));
    set('tool', oneOf(o.tool, ['timer', 'dinner'] as const));
    set('goalAction', oneOf(o.goal_action ?? o.goalAction, ['deposit', 'create', 'query'] as const));
    set('phoneScope', oneOf(o.phone_scope ?? o.phoneScope, PHONE_SCOPES));
    const min = num(o.minutes);
    set('minutes', min != null && min > 0 && min <= 1440 ? min : null);
  }
  const missing = missingField(r);
  if (missing) return { ok: false, reason: `缺少必要欄位 ${missing}` };
  if (r.date && !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return { ok: false, reason: `日期格式錯誤：${r.date}` };
  if ((r.amount ?? 0) < 0 || (r.quantity ?? 0) < 0 || (r.odometer ?? 0) < 0) return { ok: false, reason: '數值不可為負' };
  return { ok: true, intent: r };
}

/** 給模型的意圖清單：#289 手機設定只用內建規則（不列給模型） */
const MODEL_INTENTS = INTENTS.filter((k) => k !== 'phone_check' && k !== 'read_aloud' && k !== 'phone_security');

const WEEK = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];

/** 系統指令（刻意寫短：Gemini Nano 輸入上限約 4000 tokens；線上模型用同一份） */
export function intentSystemPrompt(today: string): string {
  const wd = WEEK[new Date(`${today}T00:00:00Z`).getUTCDay()];
  return `你是${APP_NAME} App（一家人的居家管理）的指令解析器。把使用者的一句話轉成 JSON，只輸出 JSON，不要任何說明或 Markdown。
今天是 ${today}（${wd}）。日期換算成 YYYY-MM-DD（過去的事用過去日期，行程與提醒用未來日期）。

JSON 欄位（沒提到的填 null，不要猜）：
{"intent":"${MODEL_INTENTS.join('|')}",
 "item","quantity","unit","amount","store","date","asset","event_type":"maintenance|repair",
 "title","category","entry_type":"Expense|Income","personal":布林,
 "vehicle","record_type":"Fuel|Charge|Service|Repair|Parking","odometer","liters",
 "time":"HH:MM","repeat":"None|Weekly|Monthly|Yearly",
 "meal":"breakfast|lunch|dinner","attend":布林,"bill_action":"remind|paid","due_day",
 "topic":"${LIFE_TOPICS.join('|')}",
 "contact","channel":"call|line|sms","target":"${NAV_KEYS.join('|')}",
 "circle","direction":"lend|borrow|return","tool":"timer|dinner","minutes","goal_action":"deposit|create|query"}

規則：
- query_stock：問物品還有多少、在哪、夠不夠。
- purchase：買了東西（item、amount 元、quantity/unit、store）。
- consume：用掉、拿走、吃掉物品；discard：丟掉、過期、壞掉的耗材。
- asset_event：家電設備保養清洗（maintenance）或維修（repair），asset 填設備。
- ledger_entry：記一筆收支，沒有買物品（「午餐 120」「薪水入帳 52000」「電費 1350」）。category：dining/daily/home/transport/utility/housing/telecom/insurance/tax/education/fun/other/salary/sell/otherInc；說「個人帳」personal=true。
- vehicle_event：加油（Fuel）、充電、保養換機油（Service）、維修、停車費；里程填 odometer。
- plan_event：未來的行程或紀念日（title、date、time；生日紀念日 repeat=Yearly）。
- meal_rsvp：今天或明天回不回家吃飯（attend）。
- bill：帳單提醒（「管理費 2000 每月 10 號」→remind、due_day）或已繳（「繳了電話費」→paid）。只說「電費 1350」是 ledger_entry。
- life_query：問天氣、下雨、空氣、油價、停班停課、發票對獎、火車、公車、放假、紫外線、日出日落、農曆節氣宜忌、節日哪天。
- contact_action：打電話或傳訊息給某人（contact）。
- navigate：打開某個畫面（target）。
- circle_lend：把物品借給親友（direction=lend）、向親友借（borrow）或歸還（return）。
- tool：計時（timer、minutes）或今天吃什麼（dinner）。
- shopping_add：還沒買、要記得買或快沒了，加入採購清單（item、quantity/unit）；已經買了是 purchase。
- todo：待辦或提醒做某件事，沒有幾點（title、date 沒說填 null）；有幾點是 plan_event。
- goal：存錢目標。存錢進某個目標（deposit，title 目標名稱、amount）、新增目標（create，title、amount 目標金額、date 目標日）、問存了多少或還差多少（query，title 沒說填 null）。
- needs_cloud：分析、比較、原因、建議、跨月份統計。
- unknown：以上都不是。`;
}

// ── 內建規則解析：沒有 Gemini 的裝置（網頁、iPhone、不支援的 Android）或本機失敗時使用 ──

export interface RuleContext { today: string; items?: string[]; assets?: string[]; vehicles?: string[]; circles?: string[]; goals?: string[] }

/** 內建規則解析（離線、無模型也能用；準確度以測試集與 INTENT_DEFS 例句驗證） */
export function ruleParse(input: string, ctx: RuleContext): Intent {
  const t = normalize(input);
  const r = emptyIntent('unknown');
  const items = ctx.items ?? [];
  const assets = ctx.assets ?? [];
  r.date = relDate(t, ctx.today);

  // #292 手機安全：「檢查手機安全」在手機健檢（「檢查手機」）之前
  if (phoneSecurityRule(t)) return emptyIntent('phone_security');
  // #291 看與聽：「字太小看不到」是放大鏡，在手機設定（「字變小」）之前
  const seeHear = seeHearRule(t);
  if (seeHear === 'magnifier') return { ...emptyIntent('navigate'), target: 'magnifier' };
  if (seeHear === 'read') return emptyIntent('read_aloud');
  // #289 手機設定：最先判斷（「為什麼手機沒聲音」不是分析問題）
  const phoneScope = phoneCheckScope(t);
  if (phoneScope) return { ...emptyIntent('phone_check'), phoneScope };
  if (/為什麼|為何|比較|建議|怎麼(抓|規劃|省|分配)|分析|趨勢|統計|平均|哪個月|超支/.test(t) && !/買|用了|丟/.test(t)) return { ...emptyIntent('needs_cloud') };
  // #108：家計簿、車輛、行程、生活資訊…（在倉管規則之前，分開易混淆的句子）
  const early = earlyRules(t, { today: ctx.today, items, assets, vehicles: ctx.vehicles ?? [], circles: ctx.circles ?? [], goals: ctx.goals ?? [] });
  if (early) return early;

  // 數量＋單位（阿拉伯或中文數字）
  const qm = t.match(new RegExp(`(\\d+(?:\\.\\d+)?|[一二兩三四五六七八九十半]{1,3})\\s*(${UNITS})`));
  if (qm) { r.quantity = cnNumber(qm[1]); r.unit = qm[2]; }
  // 金額：「199 元」「NT$199」「花了 1800」「總共 105」，否則句尾沒有單位的數字
  const am = t.match(/(?:NT\$|\$)\s*(\d+(?:\.\d+)?)/) ?? t.match(/(\d+(?:\.\d+)?)\s*(?:元|塊)/) ?? t.match(/(?:花了?|總共|共|付了?)\s*(\d+(?:\.\d+)?)/);
  if (am) r.amount = Number(am[1]);
  else {
    const tail = t.match(/(\d+(?:\.\d+)?)\s*$/);
    if (tail && (!qm || qm.index! + qm[0].length <= tail.index!)) r.amount = Number(tail[1]);
  }

  const assetWord = /清洗|保養|換濾|濾心|濾網|維修|修好|修理|送修|師傅|壞了|故障|除垢|檢查/;
  // 「冷氣洗好了」：已登錄的設備（登錄名「客廳冷氣」也算）＋洗好／洗完也算保養
  const washSubject = /洗(好|完|過)/.test(t) ? t.split(/洗/)[0].replace(/[\s的]/g, '') : '';
  const knownAsset = pick(t, assets) ?? (washSubject.length >= 2 ? assets.find((a) => a.includes(washSubject)) ?? null : null);
  const washed = !!knownAsset && !!washSubject;
  if ((assetWord.test(t) || washed) && (knownAsset || /清洗|保養|濾|維修|修好|修理|師傅/.test(t))) {
    r.intent = 'asset_event';
    r.eventType = /維修|修好|修理|送修|壞了|故障|師傅/.test(t) ? 'repair' : 'maintenance';
    r.asset = knownAsset ?? clean(t.split(/今天|昨天|前天|剛剛|已經|清洗|保養|換|壞了|故障|送修|找|維修|修/)[0]);
    r.quantity = null; r.unit = null;
    return r;
  }

  const item = pickItem(t, items);
  const strip = (s: string) => clean(s.replace(new RegExp(`(\\d+(?:\\.\\d+)?|[一二兩三四五六七八九十半]{1,3})\\s*(${UNITS})`, 'g'), '').replace(/(?:NT\$|\$)?\s*\d+(?:\.\d+)?\s*(元|塊)?/g, '').replace(/總共|共|花了?|付了?/g, ''));

  if (/買了|買到|購買|採購|買/.test(t)) {
    r.intent = 'purchase';
    r.store = canonicalOf(t, STORE_ALIASES) ?? (t.match(/在(.{1,8}?)買/)?.[1] ?? null);
    const after = t.split(/買了|買到|購買|採購|買/).slice(1).join('');
    r.item = item ?? strip(after.replace(/^[^\p{Script=Han}A-Za-z0-9]+/u, ''));
    return r;
  }
  // 「牛奶快過期了」：還沒丟，查庫存（回答會帶最早到期日）
  if (/(快|要|就要|即將)(過期|到期|壞)/.test(t) && !/丟/.test(t)) {
    return { ...emptyIntent('query_stock'), item: item ?? strip(t.replace(/^(冰箱|家裡|櫃子)(裡)?的?/, '').split(/快|要|就要|即將/)[0]) };
  }
  if (/丟掉|丟了|丟棄|過期|壞掉|發霉|臭掉|爛(掉|了)|(?<!遺)丟[一二兩三四五六七八九十\d]/.test(t)) {
    r.intent = 'discard';
    r.item = item ?? strip(t.split(/過期|壞掉|發霉|臭掉|爛掉|爛了|,|丟掉|丟了|丟棄|丟/)[0]) ;
    if (r.quantity == null) r.quantity = 1;
    r.amount = null;
    return r;
  }
  if (/用完|用光|用了|用掉|拿了|拿走|吃了|吃掉|吃完|喝了|喝掉|喝完|開了|消耗/.test(t)) {
    r.intent = 'consume';
    // 「洗衣精上週用完了」：物品在前；「用了 2 包衛生紙」：物品在後
    const parts = t.split(/用完了?|用光了?|用了|用掉|拿了|拿走|吃了|吃掉|吃完了?|喝了|喝掉|喝完了?|開了|消耗/);
    const before = strip(parts[0].replace(/(今天|昨天|前天|剛剛|剛才|(上|這|本|前一)(週|周|禮拜|星期)[一二三四五六日天]?|\d{1,2}[月/]\d{1,2}[日號]?)/g, ''));
    r.item = item ?? (strip(parts.slice(1).join('')) || before);
    if (/用完|用光|吃完|喝完/.test(t) && r.quantity == null) r.allUsed = true;
    r.amount = null;
    return r;
  }
  if (/還有|還剩|剩下?|夠(不夠|用)?|在哪|(放|收)(在)?哪|(還)?(能|可以)用多久|撐多久|多少|幾[包瓶串箱盒罐支個條顆袋卷]|庫存/.test(t)) {
    r.intent = 'query_stock';
    const body = t.replace(/^(冰箱|家裡|櫃子|倉庫)(裡)?/, '');
    // 「衛生紙還剩幾包」取前段；「還有幾瓶鮮奶」取後段
    r.item = item ?? clean(body.split(/還有|還剩|剩|夠|在哪|(?:放|收)(?:在)?哪|還?(?:能|可以)用多久|撐多久|多少|幾|庫存/)[0]) ?? clean(body.replace(new RegExp(`^.*?(還有|還剩|剩下?)(幾|多少)?(${UNITS})?`), '').replace(/[?嗎呢]+$/, ''));
    r.quantity = null; r.unit = null; r.amount = null;
    return r;
  }
  // 「牛奶 2 瓶 130」「全聯 衛生紙 199」：家裡的物品＋金額，沒有其他動作 → 記採購
  if (item && r.amount != null && r.amount > 0) {
    return { ...r, intent: 'purchase', item, store: canonicalOf(t, STORE_ALIASES), date: r.date ?? ctx.today };
  }
  return planRule(t, ctx.today) ?? (r.date ? { ...emptyIntent('unknown') } : r);
}

/**
 * 內建規則看不懂時的建議說法（沒有 AI 模型也能用）：依句中的物品、金額、日期改寫成看得懂的句子，
 * 每句都再用內建規則驗證一次（有把握才列），最多 3 句；都沒有時用字面最像的例句。
 */
export function ruleSuggestions(input: string, ctx: RuleContext): string[] {
  const t = normalize(input).replace(/[?!。]/g, '');
  const items = ctx.items ?? [];
  const out: string[] = [];
  const item = pickItem(t, items);
  const amount = t.match(/(\d+(?:\.\d+)?)\s*(?:元|塊)?\s*$/)?.[1] ?? t.match(/(\d+(?:\.\d+)?)\s*(?:元|塊)/)?.[1] ?? null;
  const rest = clean(t.replace(/(?:NT\$|\$)?\s*\d+(?:\.\d+)?\s*(元|塊)?/g, ' ').replace(/(幫我|請|一下|記一筆|記帳|今天|昨天|剛剛)/g, ' ').replace(/[,\s]+/g, ''));
  if (item) {
    out.push(amount ? `買了${item} ${amount} 元` : `${item}還剩多少`, `記得買${item}`, `${item}用完了`);
  }
  if (amount && !item) {
    const title = rest && rest.length <= 8 ? rest : null;
    if (title) out.push(`${title} ${amount}`);
    else out.push(`雜支 ${amount}`);
    if (ctx.goals?.length && /存/.test(t)) out.push(`存 ${amount} 到${ctx.goals[0]}`);
  }
  if (!amount && !item && rest && rest.length <= 12) {
    const when = futureDate(t, ctx.today) || timeOf(t);
    const task = clean(rest.replace(/(今天|明天|後天|下週.?|週.|禮拜.|晚上|早上|下午|中午|\d+點|要|記得)/g, ''));
    if (when && task && task.length >= 2) {
      out.push(`${t.match(/明天|後天|下週.?|週.|禮拜./)?.[0] ?? '明天'} ${task}`);
      out.push(`提醒我${t.match(/明天|後天/)?.[0] ?? ''}${task}`);
    }
  }
  const ok = (s: string) => { const r = ruleParse(s, ctx); return r.intent !== 'unknown' && r.intent !== 'needs_cloud' && ruleConfident(r); };
  const picked = [...new Set(out)].filter((s) => s !== t && ok(s)).slice(0, 3);
  if (picked.length) return picked;
  // 字面最像的例句（兩字詞重疊）
  const grams = (s: string) => new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
  const g = grams(t);
  if (!g.size) return [];
  return Object.values(INTENT_DEFS).flatMap((d) => d.examples)
    .map((ex) => ({ ex, n: [...grams(ex)].filter((x) => g.has(x)).length }))
    .filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 3).map((x) => x.ex);
}

/**
 * 內建規則「有把握」：意圖不是 unknown／needs_cloud，且依意圖必要欄位都有，才直接採用、不送線上模型。
 * - 查庫存：品項
 * - 記採購：品項＋金額（確認卡片缺金額會擋）
 * - 記使用：品項＋數量（或「用完了」全部用完）
 * - 記丟棄：品項＋數量
 * - 記設備：設備＋保養或維修
 * - 加入採購要品項；待辦要標題；存錢目標：問進度直接採用、存入要金額、新增要名稱＋金額
 * - #108：記一筆要金額；車輛要種類；行程要標題＋日期；用餐要回不回；繳費要名稱＋動作；生活資訊要主題；聯絡要對象；開畫面要目標；借用要物品＋對象；小工具要種類
 */
export function ruleConfident(r: Intent): boolean {
  const has = (v: string | null) => v != null && v.trim() !== '';
  switch (r.intent) {
    case 'query_stock': return has(r.item);
    case 'purchase': return has(r.item) && r.amount != null && r.amount > 0;
    case 'consume': return has(r.item) && ((r.quantity != null && r.quantity > 0) || r.allUsed === true);
    case 'discard': return has(r.item) && r.quantity != null && r.quantity > 0;
    case 'asset_event': return has(r.asset) && r.eventType != null;
    case 'ledger_entry': return r.amount != null && r.amount > 0;
    case 'vehicle_event': return r.recordType != null;
    case 'plan_event': return has(r.title ?? null) && !!r.date;
    case 'meal_rsvp': return r.attend != null;
    case 'bill': return has(r.title ?? null) && r.billAction != null;
    case 'life_query': return r.topic != null;
    case 'contact_action': return has(r.contact ?? null);
    case 'navigate': return r.target != null;
    case 'circle_lend': return has(r.item) && has(r.circle ?? null);
    case 'tool': return r.tool != null;
    case 'shopping_add': return has(r.item);
    case 'todo': return has(r.title ?? null);
    case 'phone_check': return r.phoneScope != null;
    case 'read_aloud': case 'phone_security': return true;
    case 'goal': return r.goalAction === 'query' || (r.goalAction === 'deposit' && r.amount != null && r.amount > 0) || (r.goalAction === 'create' && has(r.title ?? null) && r.amount != null && r.amount > 0);
    default: return false;
  }
}

/** 24 題中文測試集（與 poc/gemini-nano TestCases.kt 相同；日期依當天計算；#108 起「今天天氣如何」是 life_query；後 6 題是中文金額、加入採購、待辦、存錢目標） */
export function benchmarkCases(today: string): Array<{ input: string } & Partial<Intent> & { intent: IntentKind }> {
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  const lastSat = addDays(today, -(((dow - 6 + 7) % 7) || 7));
  return [
    { input: '衛生紙還剩幾包？', intent: 'query_stock', item: '衛生紙' },
    { input: '冰箱還有幾瓶鮮奶', intent: 'query_stock', item: '鮮奶' },
    { input: '洗衣精還夠用嗎', intent: 'query_stock', item: '洗衣精' },
    { input: '昨天在全聯買了洗衣精 199 元', intent: 'purchase', item: '洗衣精', amount: 199, store: '全聯', date: addDays(today, -1) },
    { input: '好市多買了一箱衛生紙 589', intent: 'purchase', item: '衛生紙', quantity: 1, unit: '箱', amount: 589, store: '好市多' },
    { input: '上週六在家樂福買雞蛋兩盒 130 元', intent: 'purchase', item: '雞蛋', quantity: 2, unit: '盒', amount: 130, store: '家樂福', date: lastSat },
    { input: '剛剛買了三罐鮪魚罐頭，總共 105', intent: 'purchase', item: '鮪魚', quantity: 3, unit: '罐', amount: 105 },
    { input: '用了 2 包衛生紙', intent: 'consume', item: '衛生紙', quantity: 2, unit: '包' },
    { input: '拿了三罐罐頭', intent: 'consume', item: '罐頭', quantity: 3, unit: '罐' },
    { input: '鮮奶過期了，丟掉一瓶', intent: 'discard', item: '鮮奶', quantity: 1, unit: '瓶' },
    { input: '冷氣清洗好了，花了 1800', intent: 'asset_event', asset: '冷氣', eventType: 'maintenance', amount: 1800 },
    { input: '洗衣機壞了，找師傅修好花 2500', intent: 'asset_event', asset: '洗衣機', eventType: 'repair', amount: 2500 },
    { input: '淨水器今天換濾心了', intent: 'asset_event', asset: '淨水器', eventType: 'maintenance', date: today },
    { input: '這個月日用品為什麼超支？', intent: 'needs_cloud' },
    { input: '幫我比較這三個月的餐飲花費', intent: 'needs_cloud' },
    { input: '下個月預算怎麼抓比較好', intent: 'needs_cloud' },
    { input: '今天天氣如何', intent: 'life_query' },
    { input: '講個笑話', intent: 'unknown' },
    { input: '午餐一百二', intent: 'ledger_entry', amount: 120 },
    { input: '記得買牛奶', intent: 'shopping_add', item: '牛奶' },
    { input: '提醒我倒垃圾', intent: 'todo' },
    { input: '存 500 到旅遊基金', intent: 'goal', amount: 500 },
    { input: '新增存錢目標 換車 30萬 明年底', intent: 'goal', amount: 300000 },
    { input: '旅遊基金存多少了', intent: 'goal' },
  ];
}

/** 評分：intent 相同且列出的欄位都對（item／store／asset 用包含比對） */
export function scoreIntent(expected: Partial<Intent> & { intent: IntentKind }, got: Intent): { ok: boolean; wrong: string[] } {
  const wrong: string[] = [];
  if (got.intent !== expected.intent) wrong.push(`intent=${got.intent}`);
  for (const k of ['item', 'store', 'asset'] as const) if (expected[k] && !got[k]?.includes(expected[k]!)) wrong.push(`${k}=${got[k]}`);
  for (const k of ['quantity', 'amount', 'unit', 'date', 'eventType'] as const) if (expected[k] != null && got[k] !== expected[k]) wrong.push(`${k}=${got[k]}`);
  return { ok: wrong.length === 0, wrong };
}
