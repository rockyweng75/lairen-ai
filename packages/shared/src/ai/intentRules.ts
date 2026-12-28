/**
 * #108 新意圖的內建規則：家計簿、車輛、家庭計劃、用餐確認、繳費、生活資訊、聯絡、開畫面、親友圈、小工具、加入採購、待辦。
 * 判斷順序刻意安排來分開易混淆的句子（例句與反例見 intentCatalog INTENT_DEFS，單元測試逐句驗證）：
 * - 「電費 1350」→ 記一筆；「繳了電話費」「管理費 2000 每月 10 號」→ 繳費
 * - 「加油 1200」→ 車輛；「油價多少」→ 生活資訊
 * - 「下週三看牙醫」→ 行程；「看保固快到期」→ 開畫面
 * - 「今晚不回家吃飯」→ 用餐確認；「晚餐吃什麼」→ 小工具；「晚餐 250」→ 記一筆
 * - 「存 500 到旅遊基金」→ 存錢目標；「薪水入帳 52000」→ 記一筆；「看目標」→ 開畫面
 * - 「記得買牛奶」→ 加入採購；「買了牛奶 130 元」→ 記採購；「提醒我倒垃圾」→ 待辦；「明天下午三點看牙醫」→ 行程
 */
import { emptyIntent, NAV_TARGETS, type Intent, type LifeTopic, type NavTarget, type VehicleRecordKind } from './intentCatalog';
import { BILL_ALIASES, canonicalOf, pickItem, clean, cnNumber, FUTURE_DATE_RE, futureDate, pick, relDate, TIME_RE, timeOf, UNITS } from './intentText';

export interface ExtraContext { today: string; items: string[]; assets: string[]; vehicles: string[]; circles: string[]; goals?: string[] }

const NUM = '(\\d+(?:\\.\\d+)?)';
const amountOf = (t: string): number | null => {
  const m = t.match(new RegExp(`(?:NT\\$|\\$)\\s*${NUM}`)) ?? t.match(new RegExp(`${NUM}\\s*(?:元|塊)`)) ?? t.match(new RegExp(`(?:花了?|總共|共|付了?|繳了?)\\s*${NUM}`));
  if (m) return Number(m[1]);
  // 沒有單位的數字：排除里程、公升、日期、時間、號
  const s = t
    .replace(new RegExp(`(?:里程(?:數)?|odo)\\s*${NUM}|${NUM}\\s*(?:公里|km|KM|公升|L\\b|分鐘|秒|點|號|日|月|%|度)`, 'g'), ' ')
    .replace(/\d{1,2}\s*[/:]\s*\d{1,2}(?!\d)/g, ' ')
    .replace(/\b(92|95|98)\b(?=\s*(無鉛|汽油|$|\s|共|加))/g, ' ');
  const all = [...s.matchAll(/(\d+(?:\.\d+)?)/g)].map((x) => Number(x[1]));
  return all.length ? all[all.length - 1] : null;
};
const hasQuantityUnit = (t: string) => new RegExp(`(\\d+(?:\\.\\d+)?|[一二兩三四五六七八九十半]{1,3})\\s*(${UNITS})(?!費)`).test(t.replace(/\d+(\.\d+)?\s*公升/g, ''));
const isQuestion = (t: string) => /[?嗎呢]|了沒|好不好|如何|怎樣|怎麼樣|多少|多久|幾|會不會|有沒有|要不要|是不是|什麼|哪|查|看看/.test(t);

// ── 開畫面 ──
const NAV_VERB = /^(請|幫我|麻煩)?\s*(打開|開啟|開|進入|切到|切換到|去|到|看一?下?|[念唸讀]一?下?|顯示|查看|叫出|發起)\s*/;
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

// ── 查詢問句：問行程、待辦、採購、帳單、保養、花費、快過期 → 開對應畫面（不產生確認卡） ──
const WHEN_Q = '(什麼時候|何時|哪天|幾號|多久)';
const QUERY_RULES: Array<[NavTarget, RegExp]> = [
  ['report', /(花了|花掉|支出|花費|開銷|收入|賺了).{0,3}(多少|幾|有多少)|(今天|今日|本月|這個月|這週|本週|上個?月|今年).{0,3}(支出|花費|開銷|收入|收支)(多少|是多少)?\??$/],
  ['due', new RegExp(`(有|有什麼|哪些|什麼).{0,4}(快|要|即將)(過期|到期)|(快|要)(過期|到期)的(有|是)(什麼|哪些)|保固.{0,3}${WHEN_Q}|保固$`)],
  ['todos', /待辦(有|還有)?(哪些|什麼|幾個|清單)|(有|還有)(什麼|哪些|幾個)待辦|(還有|有)什麼(事)?(要|還沒)做/],
  ['shopping', /(採購|購物|待買)(清單)?(裡)?(有|還有)?(什麼|哪些)|(還要|要|該|還有什麼要)買(什麼|哪些)(東西)?\??$/],
  ['bills', new RegExp(`(帳單|[\\p{Script=Han}]{1,4}費).{0,3}${WHEN_Q}.{0,3}(繳|到期|扣款)|(繳了沒|繳了嗎|有沒有繳|繳過了嗎|繳了沒有)|下一筆(帳單|要繳)|(有|還有)(哪些|什麼)(帳單|費用)(要繳|沒繳)?|(有|還有)?(什麼|哪些)(要|該|還沒)繳|要繳(什麼|哪些)|繳什麼`, 'u')],
  ['vehicle', new RegExp(`(上次|上一次|最近一次).{0,2}(加油|保養|驗車|換機油|定保).{0,3}(是)?(什麼時候|何時|哪天|幾號)|(車|車子|愛車|機車|汽車|家用車)?.{0,2}下次(保養|驗車|換機油|定保)$|(車|車子|愛車|機車|汽車|家用車).{0,3}${WHEN_Q}.{0,4}(保養|驗車|換機油|換胎|定保)|(下次|什麼時候|何時).{0,2}(保養|驗車|換機油|定保)`)],
  ['items', new RegExp(`${WHEN_Q}.{0,2}買的|(該|要)(洗|清洗|保養|換濾網|換濾心)了?(嗎|沒)|(下次|什麼時候|何時|多久沒?).{0,3}(洗|清洗|清|保養|換濾網|換濾心)|${WHEN_Q}.{0,2}(要)?(洗|清洗|保養).{0,4}(冷氣|洗衣機|濾網|除濕機|空氣清淨機|抽油煙機)`)],
  ['plans', /(今天|明天|後天|今晚|這週|本週|下週|週.|星期.|禮拜.|這個?禮拜|下禮拜|週末).{0,3}(有什麼|有哪些|要做什麼|要幹嘛|忙什麼|有沒有)(行程|事|安排|活動|計劃)?\??$|(行程|安排|計劃)(有|是)(什麼|哪些)|^(今天|明天|後天|這週|本週|下週|週末)的?(行程|安排)\??$/],
];
function queryRule(raw: string): Intent | null {
  const t = raw.replace(/\s+/g, ''); // 「待辦 有哪些」
  if (!/什麼|哪些|哪天|幾號|何時|多少|多久|有沒有|沒\??$|嗎|\?$|下一筆|保固$|下次(保養|驗車|換機油|定保)$|(支出|收入|收支|開銷)$|^(今天|明天|後天|這週|本週|下週|週末)的?(行程|安排)$/.test(t)) return null;
  const hit = QUERY_RULES.find(([, re]) => re.test(t));
  return hit ? { ...emptyIntent('navigate'), target: hit[0] } : null;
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
  const timer = t.match(/(?:計時|倒數|定時|提醒我|設定?|設個|開)\s*(\d+(?:\.\d+)?|[一二兩三四五六七八九十半]{1,3})\s*(分鐘|分|秒鐘?|小時)(?!.*(行程|會議))/) ?? t.match(/^(\d+(?:\.\d+)?|[一二兩三四五六七八九十半]{1,3})\s*(分鐘|秒鐘?|小時)(?:後)?(?:叫我|提醒我|計時|倒數)/);
  if (timer) {
    const n = cnNumber(timer[1]) ?? 0;
    const minutes = timer[2].startsWith('秒') ? n / 60 : timer[2] === '小時' ? n * 60 : n;
    if (minutes > 0 && minutes <= 24 * 60) return { ...emptyIntent('tool'), tool: 'timer', minutes };
  }
  if (/(今天|今晚|晚餐|午餐|中午|晚上|早餐|宵夜|明天)?(要)?吃(什麼|啥)/.test(t) && !/\d/.test(t)) return { ...emptyIntent('tool'), tool: 'dinner' };
  return null;
}

// ── 生活資訊 ──
const LIFE: Array<[LifeTopic, RegExp]> = [
  ['suspension', /停班|停課|颱風假|(要)?上班嗎|(要)?上課嗎/],
  ['invoice', /發票.*(中|對獎|兌獎|開獎|號碼)|對發票|中獎號碼|統一發票/],
  ['alert', /特報|警報|颱風(?!假)/],
  ['rain', /下雨|帶傘|降雨|雨傘/],
  ['uv', /紫外線|防曬|曬不曬/],
  ['air', /空氣(品質)?|空品|AQI|PM2\.?5/i],
  ['sun', /日出|日落|天亮|天黑|太陽.*(出來|下山)/],
  ['weather', /天氣|氣溫|幾度|冷不冷|熱不熱|溫度|寒流|冷氣團|(會|外面|今天|明天|今晚|晚上)(很)?(冷|熱)嗎|要穿外套/],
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
    const rest = t.replace(new RegExp(re.source, `g${re.flags}`), '').replace(FUTURE_DATE_RE, '').replace(/(今天|明天|後天|現在|目前|最近|這週|下週|週末|早上|下午|晚上|下班|上班|的|是|了|會|呢|啊|喔|一下|幫我|告訴我|查|時刻表?|班次|動態|下一個|下個|最近|指數|春節|過年|元旦|清明|端午|中秋|國慶|雙十|兒童節|勞動節)/g, '').replace(/[,?!。\s]/g, '');
    if (!isQuestion(t) && rest.length > 1) continue;
    return { ...emptyIntent('life_query'), topic, date: futureDate(t, today) };
  }
  return null;
}

// ── 親友圈借用 ──
function circleRule(t: string, ctx: ExtraContext): Intent | null {
  if (/\d{3,}/.test(t)) return null; // 借錢交給記帳
  // 歸還：「把梯子還給王大哥」「王大哥把電鑽還回來了」（由借出的一方在親友圈確認）
  const r1 = t.match(/^(?:把)?(.{1,10}?)還給(.{1,10}?)(?:了|啦)?$/);
  const r2 = r1 ? null : t.match(/^(.{1,10}?)(?:把)(.{1,10}?)還(?:回來|我們|我)(?:了|啦)?$/);
  if (r1 || r2) {
    const [itemText, circleText] = r1 ? [r1[1], r1[2]] : [r2![2], r2![1]];
    // 只認已加入的親友圈（「書還給圖書館」「錢還給媽媽」不算）
    const item = pickItem(itemText, ctx.items) ?? clean(itemText);
    const circle = pick(circleText, ctx.circles);
    if (item && circle) return { ...emptyIntent('circle_lend'), item, circle, direction: 'return' };
  }
  const m1 = t.match(/^(?:把)?(.{1,10}?)(?:借出去|借)給(.{1,10}?)(?:了|用|啦)?$/);
  if (m1) {
    const item = pickItem(m1[1], ctx.items) ?? clean(m1[1]);
    const circle = pick(m1[2], ctx.circles) ?? clean(m1[2]);
    if (item && circle) return { ...emptyIntent('circle_lend'), item, circle, direction: 'lend' };
  }
  const m2 = t.match(/^(.{1,10}?)(?:要|想)(?:跟我們)?借(.{1,10}?)$/);
  if (m2) {
    const item = pickItem(m2[2], ctx.items) ?? clean(m2[2]);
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
  if (/吃(什麼|啥)|\d{2,}/.test(t)) return null;
  // 「今晚不吃」「明天中午不回家」：只有時段＋不吃／不回家也算
  const short = /^(今天|今晚|明天|後天|明晚|中午|晚上|早上|\s)*(不吃|不回家|不回來)(了|喔|囉)?$/.test(t) && /今晚|明晚|中午|晚上|早上/.test(t);
  const m = short || (/(回家|回來)吃|吃(晚|午|早)?飯|煮我的|留(晚)?飯|(晚餐|午餐|早餐|晚飯|午飯).*(回家|回來|吃|不吃|不用)/.test(t) && /不|會|要|沒辦法|來不及|可以|回家|回來|留/.test(t));
  if (!m) return null;
  if (/吃了|吃掉|吃完/.test(t)) return null;
  const attend = !/不|沒辦法|來不及|別煮|免煮/.test(t);
  const meal = /早/.test(t) ? 'breakfast' : /中午|午/.test(t) ? 'lunch' : 'dinner';
  return { ...emptyIntent('meal_rsvp'), attend, meal, date: futureDate(t, today) ?? today };
}

// ── 繳費 ──
const BILL_NAMES = ['管理費', '電話費', '手機費', '電費', '水費', '瓦斯費', '瓦斯', '網路費', '第四台', '保費', '保險費', '房租', '學費', '信用卡費', '信用卡', '卡費', '房貸', '車貸', '牌照稅', '燃料費', '停車月租'];
function billRule(t: string, today: string): Intent | null {
  const name = canonicalOf(t, BILL_ALIASES) ?? pick(t, BILL_NAMES) ?? t.match(/([\p{Script=Han}]{1,4}費)/u)?.[1]?.replace(/^.*(提醒我|記得|別忘了|要|該|得)/, '').replace(/^繳/, '') ?? null;
  if (!name || name.length < 2) return null;
  const paid = /繳了|已繳|繳完|繳清|付清|繳好|付了.*費|費.*繳了/.test(t);
  const remind = /每個?月|每年|每季|月底|(\d{1,2}|[一二三四五六七八九十]{1,3})\s*[號日](前)?|到期|截止|提醒(我)?繳|要繳|該繳|記得繳/.test(t);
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
  else if (/換機油|機油|定保|輪胎|換胎|(車|汽車|機車).*(保養)|保養.*(車|公里|里程)|里程.*保養/.test(t) || (vehicle && /保養/.test(t))) recordType = 'Service';
  else if ((vehicle || /(車|汽車|機車)/.test(t)) && /維修|修車|修理|送修|板金|烤漆/.test(t)) recordType = 'Repair';
  else if (/停車(費)?/.test(t) && /\d/.test(t)) recordType = 'Parking';
  if (!recordType) return null;
  const odo = t.match(/(?:里程(?:數)?|odo)\s*(\d+)|(\d{3,})\s*(?:公里|km|KM)/);
  let liters: number | null = Number(t.match(/(\d+(?:\.\d+)?)\s*(?:公升|L\b)/)?.[1] ?? NaN);
  let amount = amountOf(t);
  // 「加油 1100 公升 35」：數字寫在「公升」後面（前面那個大數字是金額）
  const after = t.match(/(?:公升|L)\s*(\d+(?:\.\d+)?)/);
  if (after && Number(after[1]) <= 200 && (Number.isNaN(liters) || liters > 200)) {
    if (!Number.isNaN(liters)) amount = liters;
    liters = Number(after[1]);
  }
  if (Number.isNaN(liters)) liters = null;
  return { ...emptyIntent('vehicle_event'), recordType, vehicle, amount, odometer: odo ? Number(odo[1] ?? odo[2]) : null, liters, date: relDate(t, ctx.today) ?? ctx.today };
}

// ── 記一筆 ──
export const LEDGER_WORDS: Array<[string, 'Income' | 'Expense', RegExp]> = [
  ['salary', 'Income', /薪水|薪資|月薪|年終|獎金|加班費/],
  ['sell', 'Income', /賣了|賣掉|轉賣|二手賣/],
  ['otherInc', 'Income', /收入|紅包收|收到|[^給]{1,4}給我?紅包|給我\s*\d|還我|還錢給我|退款|退稅|利息|股利|入帳|中獎|零用錢收/],
  ['dining', 'Expense', /早餐|午餐|中餐|晚餐|宵夜|消夜|早午餐|早點|午飯|晚飯|點心|零食|飲料|咖啡|便當|吃飯|聚餐|外送|外帶|下午茶|餐廳|手搖|火鍋|燒肉|吃到飽|麥當勞|肯德基|摩斯|Uber Eats|foodpanda|麵|飯/],
  ['transport', 'Expense', /交通|驗車|計程車|小黃|taxi|Taxi|捷運|公車|高鐵|台鐵|火車票|車票|機票|悠遊卡|一卡通|儲值|Uber|uber|客運|YouBike|youbike|微笑單車|共享機車|WeMo|GoShare|過路費|ETC|eTag/],
  ['utility', 'Expense', /電費|水費|瓦斯|天然氣|台電|自來水/],
  // 家計簿後來細分的分類（居住、電信網路、保險、稅費、教育）
  ['telecom', 'Expense', /網路費|寬頻|電話費|手機費|電信費|月租費|第四台|有線電視/],
  ['housing', 'Expense', /管理費|房租|房貸|租金/],
  ['insurance', 'Expense', /保費|保險|健保|勞保|國民年金/],
  ['tax', 'Expense', /稅/],
  ['education', 'Expense', /學費|補習|安親|才藝|課本|教材/],
  ['fun', 'Expense', /電影|KTV|門票|遊戲|電玩|旅遊|旅行|住宿|訂房|訂閱|Netflix|Disney|Spotify|YouTube|唱歌|展覽|演唱會|健身房|健身|按摩/],
  ['home', 'Expense', /家具|家電|五金|裝潢|修繕|搬家/],
  ['daily', 'Expense', /日用品|雜貨|生活用品|衛生用品/],
  ['other', 'Expense', /醫藥|看診|掛號|診所|牙醫|藥|紅包|禮金|奠儀|捐款|借/],
];
function ledgerRule(t: string, ctx: ExtraContext): Intent | null {
  if (/買了|買到|購買|採購|買/.test(t) && !/買單/.test(t)) return null;
  if (hasQuantityUnit(t)) return null;
  // 設備保養維修、用掉丟掉交給倉管規則
  if (/清洗|保養|換濾|濾心|濾網|維修|修好|修理|送修|師傅|除垢|用完|用掉|丟掉|過期/.test(t)) return null;
  // 「冷氣洗好了 1800」：已登錄的設備交給倉管的保養紀錄
  if (/洗(好|完|過)/.test(t)) {
    const subject = t.split(/洗/)[0].replace(/[\s的]/g, '');
    if (ctx.assets.some((a) => a && (t.includes(a) || (subject.length >= 2 && a.includes(subject))))) return null;
  }
  // 「結婚 10 週年 3/14」是紀念日，10 不是金額
  if (/週年|生日|紀念日|忌日/.test(t) && /\d{1,2}[月/]\d{1,2}/.test(t)) return null;
  const amount = amountOf(t);
  if (amount == null || !(amount > 0)) return null;
  if (pickItem(t, ctx.items) || pick(t, ctx.assets) || pick(t, ctx.vehicles)) return null;
  const hit = LEDGER_WORDS.find(([, , re]) => re.test(t));
  const title = clean(t.replace(/\d{1,2}\s*[/月]\s*\d{1,2}(?!\d)\s*[日號]?/g, ' ').replace(/(?:NT\$|\$)?\s*\d+(?:\.\d+)?\s*(元|塊)?/g, ' ').replace(/(幫我記一?下?|今天|昨天|大前天|前天|昨晚|剛剛|剛才|花了?|總共|共|付了?|入帳|個人帳|私帳|記在|記到|記一筆|記帳)/g, '').replace(/\d{1,2}[月/]\d{1,2}[日號]?/g, '').replace(/[,\s]+/g, ' '));
  // 沒有分類詞時，只接受「短說明＋金額」（「洗車 300」）；長句交給其他規則或線上模型
  if (!hit && (!title || title.length > 8 || /[?嗎]/.test(t))) return null;
  const [category, entryType] = hit ? [hit[0], hit[1]] : ['other', 'Expense' as const];
  return { ...emptyIntent('ledger_entry'), amount, category, entryType, title, date: relDate(t, ctx.today) ?? ctx.today, personal: /個人帳|私帳|我自己的帳/.test(t) };
}

// ── 加入採購清單（還沒買；「買了…元」是記採購） ──
const LIST_WORD = '(?:採購|購物|待買)(?:清單)?';
const QTY_RE = new RegExp(`(\\d+(?:\\.\\d+)?|[一二兩三四五六七八九十半]{1,3})\\s*(${UNITS})`);
function shoppingRule(t: string, ctx: ExtraContext): Intent | null {
  // 從清單刪掉：開採購清單（左滑刪除）
  if (new RegExp(`${LIST_WORD}.*(刪掉|刪除|移除|拿掉|取消)|(刪掉|刪除|移除|拿掉|取消).*${LIST_WORD}`).test(t)) return { ...emptyIntent('navigate'), target: 'shopping' };
  if (/買了|買到|已經買|剛買|買單|[?嗎]|什麼|哪/.test(t)) return null;
  if (/(?:NT\$|\$)\s*\d|\d\s*(?:元|塊)|花了?\s*\d/.test(t)) return null;
  const body = (t.match(new RegExp(`^(?:幫我)?(?:把)?(.+?)(?:加到|加入|加進|放進|放到|列入)${LIST_WORD}`))?.[1]
    ?? t.match(new RegExp(`^(?:${LIST_WORD}|清單)(?:加上?|加入|新增|要)(.+)$`))?.[1]
    ?? t.match(new RegExp(`^(?:幫我)?(?:加入|加到|加進|放進|列入)${LIST_WORD}[:：\\s]*(.+)$`))?.[1]
    ?? t.match(/(?:記得|要|得|該|需要|幫我|順便|再)(?:去)?買(.+)$/)?.[1]
    ?? t.match(/(?:明天|後天|大後天|今晚|晚點|等一下|待會|下班|回家路上|路上|週末|(?:下|這)?(?:週|周|禮拜|星期)[一二三四五六日天])(?:要|會)?(?:去)?[^買]{0,6}?買(.+)$/)?.[1]
    ?? t.match(/^(.+?)(?:快沒了|快用完了?|快不夠了?|剩不多了?|快見底了?)$/)?.[1]) ?? null;
  if (!body) return null;
  const qm = body.match(QTY_RE);
  const rest = body.replace(QTY_RE, ' ').replace(FUTURE_DATE_RE, ' ').replace(/^(今天|明天|下班|回家|順便|再|去|一下)+/, '');
  const item = pickItem(body, ctx.items) ?? clean(rest.replace(/[,\s]+/g, ' '));
  if (!item || item.length > 12) return null;
  return { ...emptyIntent('shopping_add'), item, quantity: qm ? cnNumber(qm[1]) : null, unit: qm ? qm[2] : null };
}

// ── 待辦（沒有幾點；有幾點交給行程） ──
function todoRule(t: string, today: string): Intent | null {
  if (/[?嗎]|有哪些|有什麼|還有幾/.test(t) || timeOf(t)) return null;
  const m = t.match(/^(?:幫我)?(?:加|新增|建立)?(?:個|一個|一筆)?待辦(?:事項)?[:：\s]*(.+)$/)
    ?? t.match(/^(.*?)(?:請)?(?:提醒我|記得|別忘了|不要忘了|不要忘記|幫我記得)(?:要)?(.+)$/);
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

// ── 存錢目標（存入、新增、問進度） ──
const monthEnd = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
/** 目標日的說法（從句子拿掉後剩下的才是名稱與金額） */
const GOAL_DATE_RE = /明年底|今年底|年底|明年\s*\d{1,2}\s*月底?|\d{4}\s*[年/-]\s*\d{1,2}\s*月?(?:\s*\d{1,2}\s*[日號]?)?底?|(?:\d+|[一二兩三四五六七八九十半]{1,3})\s*(?:個月|年)(?:後|內)?|\d{1,2}[月/]\d{1,2}[日號]?|\d{1,2}\s*月底?|明年/g;
/** 目標日：年底、明年 6 月、2027/12、6/30、6 月底、3 個月後；只說月份抓月底 */
export function goalDate(t: string, today: string): string | null {
  const y = Number(today.slice(0, 4));
  const m0 = Number(today.slice(5, 7));
  if (/明年底/.test(t)) return `${y + 1}-12-31`;
  if (/今年底|年底/.test(t)) return `${y}-12-31` > today ? `${y}-12-31` : `${y + 1}-12-31`;
  const ny = t.match(/明年\s*(\d{1,2})\s*月/);
  if (ny && Number(ny[1]) >= 1 && Number(ny[1]) <= 12) return monthEnd(y + 1, Number(ny[1]));
  const full = t.match(/(\d{4})\s*[年/-]\s*(\d{1,2})\s*月?(?:\s*(\d{1,2})\s*[日號]?)?/);
  if (full && Number(full[2]) >= 1 && Number(full[2]) <= 12) {
    const iso = full[3] ? `${full[1]}-${full[2].padStart(2, '0')}-${full[3].padStart(2, '0')}` : monthEnd(Number(full[1]), Number(full[2]));
    return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(iso) ? iso : null;
  }
  const later = t.match(/(\d+|[一二兩三四五六七八九十半]{1,3})\s*(個月|年)(?:後|內)?/);
  if (later) {
    const n = cnNumber(later[1]);
    if (n && n > 0) {
      const total = m0 - 1 + Math.round(later[2] === '年' ? n * 12 : n);
      return monthEnd(y + Math.floor(total / 12), (total % 12) + 1);
    }
  }
  if (/\d{1,2}[月/]\d{1,2}/.test(t)) return futureDate(t, today);
  const mo = t.match(/(\d{1,2})\s*月底?/);
  if (mo && Number(mo[1]) >= 1 && Number(mo[1]) <= 12) {
    const iso = monthEnd(y, Number(mo[1]));
    return iso > today ? iso : monthEnd(y + 1, Number(mo[1]));
  }
  if (/明年/.test(t)) return `${y + 1}-12-31`;
  return null;
}
const GOAL_WORDS = /目標|基金|存錢|儲蓄/;
const goalName = (s: string, ctx: ExtraContext): string | null => {
  const known = pick(s, ctx.goals ?? []);
  if (known) return known;
  const name = clean(s
    .replace(/^(往|幫|替|為|給|到|進|我們|我|今天|昨天|剛剛|又|再|也)+/, '')
    .replace(/(的?帳戶|裡面|裡|那邊|這個)$/, '')
    .replace(/[,\s]+/g, ' '));
  return name && name.length <= 12 && !/^(錢|了|我|一下|存錢|儲蓄|目標)$/.test(name) ? name : null;
};
const AMT = '(?:NT\\$|\\$)?\\s*(\\d+(?:\\.\\d+)?)\\s*(?:元|塊)?';
const DEPOSIT_INTO = new RegExp(`^(?:幫我|我們|我|今天|昨天|剛剛|又|再)*存(?:了|入)?${AMT}\\s*(?:到|進|給|在|去|至|入)(.+)$`);
const DEPOSIT_TAIL = new RegExp(`^(.*?)(?:又|再|也)?存(?:了|入|進去)?${AMT}$`);
function goalRule(t: string, ctx: ExtraContext): Intent | null {
  if (/定存|利息|存摺|存檔|寄存|存放|保存|冷藏|冷凍|存貨|庫存|提款|領錢|存款/.test(t)) return null;
  const known = pick(t, ctx.goals ?? []);
  // 問進度：「旅遊基金存多少了」「買車還差多少」「目標進度」
  if (isQuestion(t) || /進度/.test(t)) {
    const asks = /(存了?|存到|存好)(多少|幾|哪)|還差(多少|幾)|還要存(多少|幾)|差多少|進度|達成|存夠了?(沒|嗎)/;
    if (!asks.test(t) || !(known || GOAL_WORDS.test(t) || /還差|差多少|存/.test(t))) return null;
    const body = t
      .replace(/(已經|目前|現在)?(存了?|存到|存好|還差|還要存|差多少|進度|達成|存夠).*$/, '')
      .replace(/^(請問|幫我查|查一下|我們家?|我的|家裡的?)/, '').replace(/(這個?月|本月|今年|這週|最近|目前|到現在|總共|一共)/g, '')
      .replace(/(存錢|儲蓄)?目標的?$|的$/, '');
    return { ...emptyIntent('goal'), goalAction: 'query', title: known ?? (body ? goalName(body, ctx) : null) };
  }
  // 新增目標：「新增存錢目標 換車 30萬 明年底」「明年底前存到 30 萬換車」
  const CREATE = /(新增|建立|設定|設|開|加|定)(一個|個)?(新的)?(存錢|儲蓄)?目標|存錢目標|儲蓄目標|(前|之前|以前|內)(要|想)?存(到|夠)|想(要)?存(到|夠)?\s*\d+.*(買|去|換|當|做|給)/;
  if (CREATE.test(t)) {
    const date = goalDate(t, ctx.today);
    const noDate = t.replace(GOAL_DATE_RE, ' ');
    const amount = amountOf(noDate);
    const title = clean(noDate
      .replace(/(新增|建立|設定|設|開|加|定)(一個|個)?(新的)?(存錢|儲蓄)?目標|存錢目標|儲蓄目標/g, ' ')
      .replace(/(之前|以前|前|內)?(我們|我)?(想要|想|要)?存(到|夠)?/g, ' ')
      .replace(/目標金額|金額|目標日|(?:NT\$|\$)?\s*\d+(?:\.\d+)?\s*(元|塊)?|[:]/g, ' ')
      .replace(/(^|\s)(來|去|當|做|給|用來|拿來)/g, ' ')
      .replace(/[,\s]+/g, ' '));
    return { ...emptyIntent('goal'), goalAction: 'create', title: title && title.length <= 12 ? title : null, amount, date };
  }
  // 存入：「存 500 到旅遊基金」「日本旅遊存了 3000」「存了 1000」
  const date = relDate(t, ctx.today) ?? ctx.today;
  const into = t.match(DEPOSIT_INTO);
  if (into) return { ...emptyIntent('goal'), goalAction: 'deposit', amount: Number(into[1]), title: known ?? goalName(into[2], ctx), date };
  const tail = t.match(DEPOSIT_TAIL);
  if (tail) {
    const lead = tail[1].replace(/(今天|昨天|前天|剛剛|剛才|又|再|也|幫我|我們|我)/g, '').replace(/[,\s]/g, '');
    const name = known ?? (lead ? goalName(lead, ctx) : null);
    if (lead && !name) return null;
    return { ...emptyIntent('goal'), goalAction: 'deposit', amount: Number(tail[2]), title: name, date };
  }
  return null;
}

/** 在倉管規則（設備、採購、使用…）之前判斷的意圖 */
export function earlyRules(t: string, ctx: ExtraContext): Intent | null {
  return navigateRule(t) ?? queryRule(t) ?? contactRule(t) ?? toolRule(t) ?? lifeRule(t, ctx.today) ?? circleRule(t, ctx) ?? goalRule(t, ctx) ?? mealRule(t, ctx.today) ?? billRule(t, ctx.today)
    ?? shoppingRule(t, ctx) ?? todoRule(t, ctx.today) ?? vehicleRule(t, ctx) ?? ledgerRule(t, ctx);
}

// ── 行程（在倉管規則之後；「明天要買牛奶」在前面已是加入採購） ──
export function planRule(t: string, today: string): Intent | null {
  // 「今天天氣不錯」不是行程；農曆、節日字眼不擋（「媽生日農曆 3/5」是紀念日）
  if (LIFE.some(([k, re]) => k !== 'almanac' && k !== 'festival' && re.test(t)) && !timeOf(t)) return null;
  if (/\d{3,}/.test(t.replace(/\d{1,2}[/:]\d{1,2}/g, ''))) return null;
  if (/[?？嗎]\s*$/.test(t)) return null; // 問句不建行程（「明天要開會嗎」）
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
    .replace(/^\s*(我們|我家)的?/, ' ').replace(/(是|在)\s*$/, ' ')
    .replace(/[,\s]+/g, ' '));
  if (!title || title.length < 2) return null;
  return { ...emptyIntent('plan_event'), title, date, time, repeat: yearly ? 'Yearly' : weekly ? 'Weekly' : monthly ? 'Monthly' : 'None' };
}
