import { APP_NAME } from '../brand';
/**
 * AI 助手意圖 schema（與 poc/gemini-nano IntentSchema.kt 相同）：
 * 本機 Gemini 與內建規則輸出同一種 JSON，App 只認 schema，不管哪個引擎。
 */
import { addDays } from '../stock';

export type IntentKind = 'query_stock' | 'purchase' | 'consume' | 'discard' | 'asset_event' | 'needs_cloud' | 'unknown';
export const INTENTS: readonly IntentKind[] = ['query_stock', 'purchase', 'consume', 'discard', 'asset_event', 'needs_cloud', 'unknown'];

export interface Intent {
  intent: IntentKind;
  item: string | null;
  quantity: number | null;
  unit: string | null;
  amount: number | null;
  store: string | null;
  date: string | null;
  asset: string | null;
  eventType: 'maintenance' | 'repair' | null;
  /** 「用完了」沒說數量：全部用完（只有內建規則會設） */
  allUsed?: boolean;
}
export const emptyIntent = (intent: IntentKind): Intent => ({ intent, item: null, quantity: null, unit: null, amount: null, store: null, date: null, asset: null, eventType: null });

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

/** 不信任模型輸出：intent 合法、必要欄位齊全、日期格式正確，否則視為失敗 */
export function parseIntentJson(raw: string): { ok: true; intent: Intent } | { ok: false; reason: string } {
  const json = extractJson(raw);
  if (!json) return { ok: false, reason: '找不到 JSON' };
  let o: Record<string, unknown>;
  try { o = JSON.parse(json); } catch { return { ok: false, reason: 'JSON 格式錯誤' }; }
  const intent = o.intent as IntentKind;
  if (!INTENTS.includes(intent)) return { ok: false, reason: `intent 不合法：${String(o.intent)}` };
  const et = str(o.event_type ?? o.eventType);
  const r: Intent = { intent, item: str(o.item), quantity: num(o.quantity), unit: str(o.unit), amount: num(o.amount), store: str(o.store), date: str(o.date), asset: str(o.asset), eventType: et === 'maintenance' || et === 'repair' ? et : null };
  const missing =
    ['query_stock', 'consume', 'discard', 'purchase'].includes(intent) && !r.item ? 'item'
      : intent === 'asset_event' && !r.asset ? 'asset'
        : intent === 'asset_event' && !r.eventType ? 'event_type' : null;
  if (missing) return { ok: false, reason: `缺少必要欄位 ${missing}` };
  if (r.date && !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return { ok: false, reason: `日期格式錯誤：${r.date}` };
  if ((r.amount ?? 0) < 0 || (r.quantity ?? 0) < 0) return { ok: false, reason: '數值不可為負' };
  return { ok: true, intent: r };
}

const WEEK = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];

/** 系統指令（刻意寫短：Gemini Nano 輸入上限約 4000 tokens） */
export function intentSystemPrompt(today: string): string {
  const wd = WEEK[new Date(`${today}T00:00:00Z`).getUTCDay()];
  return `你是${APP_NAME} App（一家人的居家管理）的指令解析器。把使用者的一句話轉成 JSON，只輸出 JSON，不要任何說明或 Markdown。
今天是 ${today}（${wd}）。相對日期（昨天、上週六）請換算成 YYYY-MM-DD。

JSON 欄位：
{"intent":"query_stock|purchase|consume|discard|asset_event|needs_cloud|unknown",
 "item":字串或null,"quantity":數字或null,"unit":字串或null,
 "amount":數字或null,"store":字串或null,"date":"YYYY-MM-DD"或null,
 "asset":字串或null,"event_type":"maintenance|repair"或null}

規則：
- query_stock：問某物品還有多少、在哪裡、夠不夠。
- purchase：買了東西。amount 是金額（元），quantity/unit 是數量與單位（包、瓶、串、箱、盒、罐、支）。
- consume：用掉、拿走、吃掉物品。
- discard：丟掉、過期、壞掉的耗材。
- asset_event：家電或設備的保養、清洗、更換濾心（maintenance）或維修（repair）。asset 填設備名稱，花費填 amount。
- needs_cloud：需要分析、比較、原因、建議、跨月份統計的問題。
- unknown：和居家物品、採購、設備無關。
- 沒提到的欄位填 null，不要猜。`;
}

// ── 內建規則解析：沒有 Gemini 的裝置（網頁、iPhone、不支援的 Android）或本機失敗時使用 ──

const CN: Record<string, number> = { 零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 半: 0.5 };
const UNITS = '包|瓶|串|箱|盒|罐|支|個|條|顆|袋|卷|捲|片|組|台|件|打|公斤|公升|斤';
const STORES = ['全聯', '好市多', 'Costco', '家樂福', '大潤發', '愛買', '7-11', '7-ELEVEN', '小七', '全家', '萊爾富', 'OK', '屈臣氏', '康是美', '寶雅', 'IKEA', '宜家', 'momo', '蝦皮', '美廉社', '頂好', '楓康', '日藥本舖', '大樹', '藥局', '菜市場', '市場'];

function cnNumber(s: string): number | null {
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s === '十') return 10;
  const m = s.match(/^([一二兩三四五六七八九])?十([一二三四五六七八九])?$/);
  if (m) return (m[1] ? CN[m[1]] : 1) * 10 + (m[2] ? CN[m[2]] : 0);
  return s.length === 1 && s in CN ? CN[s] : null;
}

function normalize(text: string) {
  return text
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[，、]/g, ',')
    .replace(/[？]/g, '?')
    .replace(/(\d),(\d{3})/g, '$1$2')
    .trim();
}

function relDate(t: string, today: string): string | null {
  if (/今天|剛剛|剛才/.test(t)) return today;
  if (/(上|前一)(週|周|禮拜|星期)(?![一二三四五六日天])/.test(t)) return addDays(today, -7);
  if (/前天/.test(t)) return addDays(today, -2);
  if (/昨天|昨晚/.test(t)) return addDays(today, -1);
  const w = t.match(/(上|這|本)(?:週|周|禮拜|星期)([一二三四五六日天])/);
  if (w) {
    const target = '日一二三四五六'.indexOf(w[2] === '天' ? '日' : w[2]);
    const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
    if (w[1] === '上') {
      // 上週六＝今天之前最近的週六（與測試集一致）
      let back = (dow - target + 7) % 7;
      if (back === 0) back = 7;
      return addDays(today, -back);
    }
    const mondayBased = (d: number) => (d + 6) % 7;
    return addDays(today, mondayBased(target) - mondayBased(dow));
  }
  const md = t.match(/(\d{1,2})[月/](\d{1,2})[日號]?/);
  if (md) {
    const y = Number(today.slice(0, 4));
    let iso = `${y}-${md[1].padStart(2, '0')}-${md[2].padStart(2, '0')}`;
    if (iso > today) iso = `${y - 1}${iso.slice(4)}`;
    return iso;
  }
  return null;
}

const pick = (t: string, names: string[]) => [...names].sort((a, b) => b.length - a.length).find((n) => n && t.includes(n)) ?? null;
const clean = (s: string) => s.replace(/^[的了在把,\s]+|[的了,\s?!。]+$/g, '').replace(/^(一些|一點|幾)/, '').trim() || null;

export interface RuleContext { today: string; items?: string[]; assets?: string[] }

/** 內建規則解析（離線、無模型也能用；準確度以 18 題測試集驗證） */
export function ruleParse(input: string, ctx: RuleContext): Intent {
  const t = normalize(input);
  const r = emptyIntent('unknown');
  const items = ctx.items ?? [];
  const assets = ctx.assets ?? [];
  r.date = relDate(t, ctx.today);

  if (/為什麼|為何|比較|建議|怎麼(抓|規劃|省|分配)|分析|趨勢|統計|平均|哪個月|超支/.test(t) && !/買|用了|丟/.test(t)) return { ...emptyIntent('needs_cloud') };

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
  const knownAsset = pick(t, assets);
  if (assetWord.test(t) && (knownAsset || /清洗|保養|濾|維修|修好|修理|師傅/.test(t))) {
    r.intent = 'asset_event';
    r.eventType = /維修|修好|修理|送修|壞了|故障|師傅/.test(t) ? 'repair' : 'maintenance';
    r.asset = knownAsset ?? clean(t.split(/今天|昨天|前天|剛剛|已經|清洗|保養|換|壞了|故障|送修|找|維修|修/)[0]);
    r.quantity = null; r.unit = null;
    return r;
  }

  const item = pick(t, items);
  const strip = (s: string) => clean(s.replace(new RegExp(`(\\d+(?:\\.\\d+)?|[一二兩三四五六七八九十半]{1,3})\\s*(${UNITS})`, 'g'), '').replace(/(?:NT\$|\$)?\s*\d+(?:\.\d+)?\s*(元|塊)?/g, '').replace(/總共|共|花了?|付了?/g, ''));

  if (/買了|買到|購買|採購|買/.test(t)) {
    r.intent = 'purchase';
    r.store = pick(t, STORES) ?? (t.match(/在(.{1,8}?)買/)?.[1] ?? null);
    const after = t.split(/買了|買到|購買|採購|買/).slice(1).join('');
    r.item = item ?? strip(after.replace(/^[^\p{Script=Han}A-Za-z0-9]+/u, ''));
    return r;
  }
  if (/丟掉|丟了|丟棄|過期|壞掉|發霉|臭掉/.test(t)) {
    r.intent = 'discard';
    r.item = item ?? strip(t.split(/過期|壞掉|發霉|臭掉|,|丟掉|丟了|丟棄/)[0]) ;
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
  if (/還有|還剩|剩下?|夠(不夠|用)?|在哪|多少|幾[包瓶串箱盒罐支個條顆袋卷]|庫存/.test(t)) {
    r.intent = 'query_stock';
    const body = t.replace(/^(冰箱|家裡|櫃子|倉庫)(裡)?/, '');
    // 「衛生紙還剩幾包」取前段；「還有幾瓶鮮奶」取後段
    r.item = item ?? clean(body.split(/還有|還剩|剩|夠|在哪|多少|幾|庫存/)[0]) ?? clean(body.replace(new RegExp(`^.*?(還有|還剩|剩下?)(幾|多少)?(${UNITS})?`), '').replace(/[?嗎呢]+$/, ''));
    r.quantity = null; r.unit = null; r.amount = null;
    return r;
  }
  return r.date ? { ...emptyIntent('unknown') } : r;
}

/**
 * 內建規則「有把握」：意圖不是 unknown／needs_cloud，且依意圖必要欄位都有，才直接採用、不送線上模型。
 * - 查庫存：品項
 * - 記採購：品項＋金額（確認卡片缺金額會擋）
 * - 記使用：品項＋數量（或「用完了」全部用完）
 * - 記丟棄：品項＋數量
 * - 記設備：設備＋保養或維修
 */
export function ruleConfident(r: Intent): boolean {
  const has = (v: string | null) => v != null && v.trim() !== '';
  switch (r.intent) {
    case 'query_stock': return has(r.item);
    case 'purchase': return has(r.item) && r.amount != null && r.amount > 0;
    case 'consume': return has(r.item) && ((r.quantity != null && r.quantity > 0) || r.allUsed === true);
    case 'discard': return has(r.item) && r.quantity != null && r.quantity > 0;
    case 'asset_event': return has(r.asset) && r.eventType != null;
    default: return false;
  }
}

/** 18 題中文測試集（與 poc/gemini-nano TestCases.kt 相同；日期依當天計算） */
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
    { input: '今天天氣如何', intent: 'unknown' },
    { input: '講個笑話', intent: 'unknown' },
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
