/**
 * #108 新意圖的內建規則：家計簿、車輛、家庭計劃、用餐確認、繳費、生活資訊、聯絡、開畫面、親友圈、小工具、加入採購、待辦。
 * 判斷順序刻意安排來分開易混淆的句子（例句與反例見 intentCatalog INTENT_DEFS，單元測試逐句驗證）：
 * - 「電費 1350」→ 記一筆；「繳了電話費」「管理費 2000 每月 10 號」→ 繳費
 * - 「加油 1200」→ 車輛；「油價多少」→ 生活資訊
 * - 「下週三看牙醫」→ 行程；「看保固快到期」→ 開畫面
 * - 「今晚不回家吃飯」→ 用餐確認；「晚餐吃什麼」→ 小工具；「晚餐 250」→ 記一筆
 * - 「記得買牛奶」→ 加入採購；「買了牛奶 130 元」→ 記採購；「提醒我倒垃圾」→ 待辦；「明天下午三點看牙醫」→ 行程
 */
import { emptyIntent, NAV_TARGETS, type Intent, type LifeTopic, type NavTarget, type VehicleRecordKind } from './intentCatalog';
import { clean, cnNumber, FUTURE_DATE_RE, futureDate, pick, relDate, TIME_RE, timeOf, UNITS } from './intentText';

export interface ExtraContext { today: string; items: string[]; assets: string[]; vehicles: string[]; circles: string[] }

const NUM = '(\\d+(?:\\.\\d+)?)';
const amountOf = (t: string): number | null => {
  const m = t.match(new RegExp(`(?:NT\\$|\\$)\\s*${NUM}`)) ?? t.match(new RegExp(`${NUM}\\s*(?:元|塊)`)) ?? t.match(new RegExp(`(?:花了?|總共|共|付了?|繳了?)\\s*${NUM}`));
  if (m) return Number(m[1]);
  // 沒有單位的數字：排除里程、公升、日期、時間、號
  const s = t
    .replace(new RegExp(`(?:里程(?:數)?|odo)\\s*${NUM}|${NUM}\\s*(?:公里|km|KM|公升|L\\b|分鐘|秒|點|號|日|月|%|度)`, 'g'), ' ')
    .replace(/\d{1,2}[/:]\d{1,2}/g, ' ')
    .replace(/\b(92|95|98)\b(?=\s*(無鉛|汽油|$|\s|共|加))/g, ' ');
  const all = [...s.matchAll(/(\d+(?:\.\d+)?)/g)].map((x) => Number(x[1]));
  return all.length ? all[all.length - 1] : null;
};
const hasQuantityUnit = (t: string) => new RegExp(`(\\d+(?:\\.\\d+)?|[一二兩三四五六七八九十半]{1,3})\\s*(${UNITS})(?!費)`).test(t.replace(/\d+(\.\d+)?\s*公升/g, ''));
const isQuestion = (t: string) => /[?嗎呢]|如何|怎樣|怎麼樣|多少|幾|會不會|有沒有|要不要|是不是|什麼|哪|查|看看/.test(t);

// ── 開畫面 ──
const NAV_VERB = /^(請|幫我|麻煩)?\s*(打開|開啟|開|進入|切到|切換到|去|到|看一?下?|顯示|查看|叫出)\s*/;
function navigateRule(t: string): Intent | null {
  if (!NAV_VERB.test(t)) return null;
  const rest = t.replace(NAV_VERB, '').replace(/(頁面?|畫面|看看|吧|一下|好了)$/g, '').replace(/[?!。\s]/g, '');
  if (!rest) return null;
  let best: { key: NavTarget; len: number } | null = null;
  for (const [key, v] of Object.entries(NAV_TARGETS) as Array<[NavTarget, (typeof NAV_TARGETS)[NavTarget]]>) {
    for (const w of v.words) {
      // 整句幾乎就是畫面名稱（「看牙醫」「開了一瓶醬油」不算）
      if (rest === w || (rest.includes(w) && rest.length - w.length <= 3)) {
        if (!best || w.length > best.len) best = { key, len: w.length };
      }
    }
  }
  return best ? { ...emptyIntent('navigate'), target: best.key } : null;
}

// ── 聯絡 ──
function contactRule(t: string): Intent | null {
  const m = t.match(/(?:幫我)?(打(?:個)?(?:電話)?給|撥(?:電話)?給|call\s*|打給|傳\s*(?:LINE|line|Line|賴|訊息|簡訊)\s*給|(?:LINE|line|Line)\s*給?)\s*(.{1,10}?)(?:,|說|講|問|$)/);
  if (!m) return null;
  const name = clean(m[2].replace(/[?!。]/g, ''));
  if (!name || /\d{3,}/.test(name)) return null;
  const channel = /LINE|line|Line|賴/.test(m[1]) ? 'line' : /訊息|簡訊/.test(m[1]) ? 'sms' : 'call';
  return { ...emptyIntent('contact_action'), contact: name, channel };
}

// ── 小工具 ──
function toolRule(t: string): Intent | null {
  const timer = t.match(/(?:計時|倒數|定時|提醒我)\s*(\d+(?:\.\d+)?|[一二兩三四五六七八九十半]{1,3})\s*(分鐘|分|秒鐘?|小時)/);
  if (timer) {
    const n = cnNumber(timer[1]) ?? 0;
    const minutes = timer[2].startsWith('秒') ? n / 60 : timer[2] === '小時' ? n * 60 : n;
    if (minutes > 0 && minutes <= 24 * 60) return { ...emptyIntent('tool'), tool: 'timer', minutes };
  }
  if (/(今天|今晚|晚餐|午餐|中午|晚上|早餐|宵夜|明天)?(要)?吃什麼/.test(t) && !/\d/.test(t)) return { ...emptyIntent('tool'), tool: 'dinner' };
  return null;
}

// ── 生活資訊 ──
const LIFE: Array<[LifeTopic, RegExp]> = [
  ['suspension', /停班|停課|颱風假|要上班嗎|要上課嗎/],
  ['invoice', /發票.*(中|對獎|兌獎|開獎)|對發票|中獎號碼|統一發票/],
  ['alert', /特報|警報|颱風(?!假)/],
  ['rain', /下雨|帶傘|降雨|雨傘/],
  ['uv', /紫外線|防曬|曬不曬/],
  ['air', /空氣|空品|AQI|PM2\.?5/i],
  ['sun', /日出|日落|天亮|天黑|太陽.*(出來|下山)/],
  ['weather', /天氣|氣溫|幾度|冷不冷|熱不熱|溫度/],
  ['oil', /油價|(?:汽油|柴油|92|95|98).*(多少|漲|降|價)/],
  ['rail', /火車|台鐵|高鐵|班車|車次/],
  ['bus', /公車|客運/],
  ['holiday', /放假|連假|補班|國定假日|上班日|補假/],
  // 節日問哪天（清明、冬至同時是節氣，問「哪天」算節日）
  ['festival', /(春節|過年|元宵|清明|端午|七夕|中元|中秋|重陽|冬至|除夕).*(哪天|哪一天|幾號|什麼時候|幾月|還有幾天|還有多久)|下一個節日|最近的?節日/],
  ['almanac', /節氣|農曆|農民曆|黃曆|宜忌|(今天|明天|後天)?(宜|忌)什麼|適合.*(搬家|嫁娶|開工|動土)/],
];
function lifeRule(t: string, today: string): Intent | null {
  for (const [topic, re] of LIFE) {
    if (!re.test(t)) continue;
    // 敘述句（「今天天氣不錯」）不算；問句或只有主題（「今天天氣」「油價」）才算
    const rest = t.replace(new RegExp(re.source, `g${re.flags}`), '').replace(FUTURE_DATE_RE, '').replace(/(今天|明天|後天|現在|目前|最近|這週|下週|週末|早上|下午|晚上|下班|上班|的|是|了|會|呢|啊|喔|一下|幫我|告訴我|查)/g, '').replace(/[,?!。\s]/g, '');
    if (!isQuestion(t) && rest.length > 1) continue;
    return { ...emptyIntent('life_query'), topic, date: futureDate(t, today) };
  }
  return null;
}

// ── 親友圈借用 ──
function circleRule(t: string, ctx: ExtraContext): Intent | null {
  if (/\d{3,}/.test(t)) return null; // 借錢交給記帳
  const m1 = t.match(/^(?:把)?(.{1,10}?)(?:借出去|借)給(.{1,10}?)(?:了|用|啦)?$/);
  if (m1) {
    const item = pick(m1[1], ctx.items) ?? clean(m1[1]);
    const circle = pick(m1[2], ctx.circles) ?? clean(m1[2]);
    if (item && circle) return { ...emptyIntent('circle_lend'), item, circle, direction: 'lend' };
  }
  const m2 = t.match(/^(.{1,10}?)(?:要|想)(?:跟我們)?借(.{1,10}?)$/);
  if (m2) {
    const item = pick(m2[2], ctx.items) ?? clean(m2[2]);
    const circle = pick(m2[1], ctx.circles) ?? clean(m2[1]);
    if (item && circle) return { ...emptyIntent('circle_lend'), item, circle, direction: 'lend' };
  }
  const m3 = t.match(/^(?:我)?(?:想|要)?(?:跟|向)(.{1,10}?)借(.{1,10}?)$/);
  if (m3) {
    const item = clean(m3[2]);
    const circle = pick(m3[1], ctx.circles) ?? clean(m3[1]);
    if (item && circle) return { ...emptyIntent('circle_lend'), item, circle, direction: 'borrow' };
  }
  return null;
}

// ── 用餐確認 ──
function mealRule(t: string, today: string): Intent | null {
  if (/吃什麼|\d{2,}/.test(t)) return null;
  const m = /(回家|回來)吃|吃(晚|午|早)?飯|煮我的|留(晚)?飯|(晚餐|午餐|早餐|晚飯|午飯).*(回家|回來|吃|不吃|不用)/.test(t) && /不|會|要|沒辦法|來不及|可以|回家|回來|留/.test(t);
  if (!m) return null;
  if (/吃了|吃掉|吃完/.test(t)) return null;
  const attend = !/不|沒辦法|來不及|別煮|免煮/.test(t);
  const meal = /早/.test(t) ? 'breakfast' : /中午|午/.test(t) ? 'lunch' : 'dinner';
  return { ...emptyIntent('meal_rsvp'), attend, meal, date: futureDate(t, today) ?? today };
}

// ── 繳費 ──
const BILL_NAMES = ['管理費', '電話費', '手機費', '電費', '水費', '瓦斯費', '瓦斯', '網路費', '第四台', '保費', '保險費', '房租', '學費', '信用卡費', '信用卡', '卡費', '房貸', '車貸', '牌照稅', '燃料費', '停車月租'];
function billRule(t: string, today: string): Intent | null {
  const name = pick(t, BILL_NAMES) ?? t.match(/([\p{Script=Han}]{1,4}費)/u)?.[1] ?? null;
  if (!name) return null;
  const paid = /繳了|已繳|繳完|繳清|付清|繳好|付了.*費|費.*繳了/.test(t);
  const remind = /每個?月|每年|每季|(\d{1,2}|[一二三四五六七八九十]{1,3})\s*[號日](前)?|到期|截止|提醒(我)?繳|要繳|該繳|記得繳/.test(t);
  if (!paid && !remind) return null;
  const r: Intent = { ...emptyIntent('bill'), title: name.replace(/^繳/, ''), billAction: paid ? 'paid' : 'remind', amount: amountOf(t) };
  if (paid) { r.date = relDate(t, today) ?? today; return r; }
  r.repeat = /每年/.test(t) ? 'Yearly' : /每個?月/.test(t) ? 'Monthly' : 'None';
  const day = t.match(/(?:每個?月)?\s*(\d{1,2})\s*[號日]/);
  r.dueDay = day ? Number(day[1]) : null;
  r.date = futureDate(t, today);
  return r;
}

// ── 車輛 ──
function vehicleRule(t: string, ctx: ExtraContext): Intent | null {
  const vehicle = pick(t, ctx.vehicles);
  let recordType: VehicleRecordKind | null = null;
  if (/加油|加滿|加了?\s*(\d+\s*公升|92|95|98)|油錢/.test(t) && !/油價/.test(t)) recordType = 'Fuel';
  else if (/充電(?!器|線)/.test(t) && (vehicle || /\d/.test(t))) recordType = 'Charge';
  else if (/換機油|機油|定保|輪胎|換胎|(車|汽車|機車).*(保養)|保養.*(車|公里)/.test(t) || (vehicle && /保養/.test(t))) recordType = 'Service';
  else if ((vehicle || /(車|汽車|機車)/.test(t)) && /維修|修車|修理|送修|板金|烤漆/.test(t)) recordType = 'Repair';
  else if (/停車(費)?/.test(t) && /\d/.test(t)) recordType = 'Parking';
  if (!recordType) return null;
  const odo = t.match(/(?:里程(?:數)?|odo)\s*(\d+)|(\d{3,})\s*(?:公里|km|KM)/);
  const liters = t.match(/(\d+(?:\.\d+)?)\s*(?:公升|L\b)/);
  return { ...emptyIntent('vehicle_event'), recordType, vehicle, amount: amountOf(t), odometer: odo ? Number(odo[1] ?? odo[2]) : null, liters: liters ? Number(liters[1]) : null, date: relDate(t, ctx.today) ?? ctx.today };
}

// ── 記一筆 ──
const LEDGER_WORDS: Array<[string, 'Income' | 'Expense', RegExp]> = [
  ['salary', 'Income', /薪水|薪資|月薪|年終|獎金|加班費/],
  ['sell', 'Income', /賣了|賣掉|轉賣|二手賣/],
  ['otherInc', 'Income', /收入|紅包收|收到紅包|退款|退稅|利息|股利|入帳|中獎/],
  ['dining', 'Expense', /早餐|午餐|晚餐|宵夜|早午餐|飲料|咖啡|便當|吃飯|聚餐|外送|下午茶|餐廳|手搖|麵|飯/],
  ['transport', 'Expense', /計程車|小黃|捷運|公車|高鐵|火車票|車票|機票|悠遊卡|Uber|uber|客運/],
  ['utility', 'Expense', /電費|水費|瓦斯|網路費|電話費|手機費/],
  ['fun', 'Expense', /電影|KTV|門票|遊戲|旅遊|訂閱|Netflix|唱歌|展覽/],
  ['home', 'Expense', /家具|五金|裝潢|修繕/],
  ['daily', 'Expense', /日用品|雜貨/],
  ['other', 'Expense', /管理費|房租|保費|學費|醫藥|看診|掛號|紅包|禮金|捐款|借/],
];
function ledgerRule(t: string, ctx: ExtraContext): Intent | null {
  if (/買了|買到|購買|採購|買/.test(t) && !/買單/.test(t)) return null;
  if (hasQuantityUnit(t)) return null;
  // 設備保養維修、用掉丟掉交給倉管規則
  if (/清洗|保養|換濾|濾心|濾網|維修|修好|修理|送修|師傅|除垢|用完|用掉|丟掉|過期/.test(t)) return null;
  const amount = amountOf(t);
  if (amount == null || !(amount > 0)) return null;
  if (pick(t, ctx.items) || pick(t, ctx.assets) || pick(t, ctx.vehicles)) return null;
  const hit = LEDGER_WORDS.find(([, , re]) => re.test(t));
  const title = clean(t.replace(/(?:NT\$|\$)?\s*\d+(?:\.\d+)?\s*(元|塊)?/g, ' ').replace(/(今天|昨天|前天|昨晚|剛剛|剛才|花了?|總共|共|付了?|入帳|個人帳|私帳|記在|記到|記一筆|記帳)/g, '').replace(/\d{1,2}[月/]\d{1,2}[日號]?/g, '').replace(/[,\s]+/g, ' '));
  // 沒有分類詞時，只接受「短說明＋金額」（「洗車 300」）；長句交給其他規則或線上模型
  if (!hit && (!title || title.length > 8 || /[?嗎]/.test(t))) return null;
  const [category, entryType] = hit ? [hit[0], hit[1]] : ['other', 'Expense' as const];
  return { ...emptyIntent('ledger_entry'), amount, category, entryType, title, date: relDate(t, ctx.today) ?? ctx.today, personal: /個人帳|私帳|我自己的帳/.test(t) };
}

// ── 加入採購清單（還沒買；「買了…元」是記採購） ──
const LIST_WORD = '(?:採購|購物|待買)(?:清單)?';
const QTY_RE = new RegExp(`(\\d+(?:\\.\\d+)?|[一二兩三四五六七八九十半]{1,3})\\s*(${UNITS})`);
function shoppingRule(t: string, ctx: ExtraContext): Intent | null {
  if (/買了|買到|已經買|剛買|買單|[?嗎]|什麼|哪/.test(t)) return null;
  if (/(?:NT\$|\$)\s*\d|\d\s*(?:元|塊)|花了?\s*\d/.test(t)) return null;
  const body = (t.match(new RegExp(`^(?:幫我)?(?:把)?(.+?)(?:加到|加入|加進|放進|放到|列入)${LIST_WORD}`))?.[1]
    ?? t.match(new RegExp(`^${LIST_WORD}(?:加上?|加入|新增|要)(.+)$`))?.[1]
    ?? t.match(/(?:記得|要|得|該|需要|幫我|順便|再)(?:去)?買(.+)$/)?.[1]
    ?? t.match(/^(.+?)(?:快沒了|快用完了?|快不夠了?|剩不多了?|快見底了?)$/)?.[1]) ?? null;
  if (!body) return null;
  const qm = body.match(QTY_RE);
  const rest = body.replace(QTY_RE, ' ').replace(FUTURE_DATE_RE, ' ').replace(/^(今天|明天|下班|回家|順便|再|去|一下)+/, '');
  const item = pick(body, ctx.items) ?? clean(rest.replace(/[,\s]+/g, ' '));
  if (!item || item.length > 12) return null;
  return { ...emptyIntent('shopping_add'), item, quantity: qm ? cnNumber(qm[1]) : null, unit: qm ? qm[2] : null };
}

// ── 待辦（沒有幾點；有幾點交給行程） ──
function todoRule(t: string, today: string): Intent | null {
  if (/[?嗎]/.test(t) || timeOf(t)) return null;
  const m = t.match(/^(?:幫我)?(?:加|新增|建立)?(?:個|一個|一筆)?待辦(?:事項)?[:：\s]*(.+)$/)
    ?? t.match(/^(.*?)(?:請)?(?:提醒我|記得|別忘了|不要忘了|不要忘記|幫我記得?)(?:要)?(.+)$/);
  if (!m) return null;
  const body = m.slice(1).join(' ');
  const title = clean(body
    .replace(FUTURE_DATE_RE, ' ')
    .replace(/每(週|周|禮拜|星期)|每個?月|下下|下午|上午|早上|晚上|中午|傍晚|今晚|要|一下|幫我|提醒我/g, ' ')
    .replace(/[,\s]+/g, ' '));
  if (!title || title.length < 2) return null;
  const repeat = /每(週|周|禮拜|星期)[一二三四五六日天]/.test(t) ? 'Weekly' : /每個?月\s*\d{1,2}\s*[號日]/.test(t) ? 'Monthly' : 'None';
  return { ...emptyIntent('todo'), title, date: futureDate(t, today), repeat };
}

/** 在倉管規則（設備、採購、使用…）之前判斷的意圖 */
export function earlyRules(t: string, ctx: ExtraContext): Intent | null {
  return navigateRule(t) ?? contactRule(t) ?? toolRule(t) ?? lifeRule(t, ctx.today) ?? circleRule(t, ctx) ?? mealRule(t, ctx.today) ?? billRule(t, ctx.today)
    ?? shoppingRule(t, ctx) ?? todoRule(t, ctx.today) ?? vehicleRule(t, ctx) ?? ledgerRule(t, ctx);
}

// ── 行程（在倉管規則之後；「明天要買牛奶」在前面已是加入採購） ──
export function planRule(t: string, today: string): Intent | null {
  // 「今天天氣不錯」不是行程；農曆、節日字眼不擋（「媽生日農曆 3/5」是紀念日）
  if (LIFE.some(([k, re]) => k !== 'almanac' && k !== 'festival' && re.test(t)) && !timeOf(t)) return null;
  if (/\d{3,}/.test(t.replace(/\d{1,2}[/:]\d{1,2}/g, ''))) return null;
  const yearly = /生日|紀念日|週年|忌日/.test(t);
  const weekly = /每(週|周|禮拜|星期)[一二三四五六日天]/.test(t);
  const monthly = /每個?月\s*\d{1,2}\s*[號日]/.test(t);
  const date = futureDate(t, today);
  const time = timeOf(t);
  if (!date && !yearly) return null;
  if (!date && yearly) return null;
  const title = clean(t
    .replace(FUTURE_DATE_RE, ' ')
    .replace(TIME_RE, ' ')
    .replace(/每(週|周|禮拜|星期)|每個?月|下下|下午|上午|早上|晚上|中午|傍晚|凌晨|要|記得|提醒我|幫我|加(個|一個)?行程|排(個)?/g, ' ')
    .replace(/[,\s]+/g, ' '));
  if (!title || title.length < 2) return null;
  return { ...emptyIntent('plan_event'), title, date, time, repeat: yearly ? 'Yearly' : weekly ? 'Weekly' : monthly ? 'Monthly' : 'None' };
}
