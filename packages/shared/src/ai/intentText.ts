/**
 * 內建規則共用的文字處理（全形數字、中文數字、相對日期、時間）。
 * 純函式、不依賴裝置，供 ai/intent 與 ai/intentRules 使用。
 */
import { addDays } from '../stock';

export const CN: Record<string, number> = { 零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 半: 0.5 };
/** 數量單位（正規式片段；「個人帳」的個不算） */
export const UNITS = '包|瓶|串|箱|盒|罐|支|個(?!人)|條|顆|根|粒|雙|袋|卷|捲|片|組|台|件|打|公斤|公升|斤';

export function cnNumber(s: string): number | null {
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s === '十') return 10;
  const m = s.match(/^([一二兩三四五六七八九])?十([一二三四五六七八九])?$/);
  if (m) return (m[1] ? CN[m[1]] : 1) * 10 + (m[2] ? CN[m[2]] : 0);
  return s.length === 1 && s in CN ? CN[s] : null;
}

const CN_DIGIT: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const CN_UNIT: Record<string, number> = { 十: 10, 百: 100, 千: 1000 };

/** 萬以下：「一百二」＝120、「三千五」＝3500、「一百零五」＝105、「1千2」＝1200 */
function smallAmount(s: string, shorthand: number): number | null {
  let total = 0;
  let cur: number | null = null;
  let last = shorthand;
  let zero = false;
  for (const tok of s.match(/\d+(?:\.\d+)?|./g) ?? []) {
    if (/^\d/.test(tok)) { cur = Number(tok); continue; }
    if (tok in CN_DIGIT) { if (CN_DIGIT[tok] === 0) zero = true; else cur = CN_DIGIT[tok]; continue; }
    if (tok in CN_UNIT) { total += (cur ?? 1) * CN_UNIT[tok]; last = CN_UNIT[tok]; cur = null; zero = false; continue; }
    return null;
  }
  // 口語省略：最後一個單位之後的單一數字是下一位（「一百二」＝120），中間有「零」就是個位
  if (cur != null) total += !zero && cur < 10 && Number.isInteger(cur) && last > 1 ? cur * (last / 10) : cur;
  return total;
}

/** 中文金額：「5萬」「1.2萬」「五萬二」「三千五」「兩百五十」→ 數字；看不懂回傳 null */
export function cnAmount(s: string): number | null {
  const i = s.indexOf('萬');
  if (i < 0) return smallAmount(s, 1);
  const hi = s.slice(0, i) ? smallAmount(s.slice(0, i), 1) : 1;
  const lo = s.slice(i + 1) ? smallAmount(s.slice(i + 1), 10000) : 0;
  if (hi == null || lo == null) return null;
  return Math.round((hi * 10000 + lo) * 100) / 100;
}

/** 句中的中文金額換成阿拉伯數字（要有百、千、萬；「十二點」「兩包」不動；「五十元」「三十塊」也換） */
function cnAmountsToDigits(t: string): string {
  return t
    .replace(/(?<![\d.])(?:\d+(?:\.\d+)?|[一二兩三四五六七八九十])[零〇一二兩三四五六七八九十百千萬\d.]*/g, (m) => {
      if (!/[百千萬]/.test(m)) return m;
      const n = cnAmount(m);
      return n == null ? m : String(n);
    })
    // 句尾的「八十五」（「早餐八十五」）
    .replace(/(?<=[\p{Script=Han}\s])([一二三四五六七八九]十[一二三四五六七八九]?|十[一二三四五六七八九])(?=\s*$)/u, (m) => String(cnNumber(m) ?? m))
    .replace(/(?<![\d一二兩三四五六七八九十百千萬])([一二兩三四五六七八九]?十[一二三四五六七八九]?)(?=\s*(?:元|塊錢?(?![\p{Script=Han}])|塊$))/gu, (m) => String(cnNumber(m) ?? m));
}

/**
 * 動詞同義說法 → 內建規則認得的說法（在解析前統一；依序套用，長的先換）。
 * 名詞的同義說法見 ITEM_ALIASES。
 */
export const VERB_ALIASES: ReadonlyArray<readonly [RegExp, string]> = [
  // 記採購（已經買了）
  [/購入|買進|入手了?|購得|添購了|採買了|選購了|團購了|網購了|訂購了/g, '買了'],
  // 加入採購（還沒買）
  [/添購|採買|選購|補買|補貨/g, '買'],
  // 記使用
  [/用光光?了?|用盡了?|耗盡了?|(?<!快)見底了/g, '用完了'],
  [/吃光光?了?/g, '吃完了'],
  [/喝光光?了?/g, '喝完了'],
  [/嗑掉|吞掉/g, '吃掉'],
  [/拆了|拆開了/g, '開了'],
  // 記丟棄
  [/扔掉|扔了|丟棄了|倒掉了?|報廢了?|丟到垃圾桶|丟進垃圾桶|處理掉/g, '丟掉'],
  [/壞了不能(吃|用|喝)|不能吃了|酸掉了?|餿掉了?|爛掉了?/g, '壞掉'],
  // 設備
  [/清理好了?|清潔好了?|洗好了?(?=.*(冷氣|濾網|洗衣機|冰箱|除濕機|空氣清淨機|抽油煙機))/g, '清洗好了'],
  [/修理好了?|修復了?|維修好了?|修好了/g, '修好'],
  [/叫人來修|請人來修|報修/g, '找師傅修'],
  // 繳費、付款
  [/繳交了|繳納了|付清了/g, '繳了'],
  [/繳交|繳納/g, '繳'],
  [/支付了|付款了/g, '付了'],
  // 聯絡
  [/致電給?|撥打給?|撥電話給|聯絡|聯繫/g, '打給'],
  [/(?:用)?(?:LINE|line|Line|賴)\s*一下/g, '傳 LINE 給'],
  // 待辦提醒
  [/提醒一下我?|通知我|叫我記得|叫我/g, '提醒我'],
  [/不要忘記|千萬別忘了|別忘記/g, '別忘了'],
  // 借用
  [/借出去給|借出給|出借給/g, '借給'],
  // 查詢
  [/剩餘|剩下多少/g, '還剩多少'],
  [/查詢一下|查看一下|查一查/g, '查'],
  // 存錢
  [/存(?:進|入)\s*(\d+(?:\.\d+)?)\s*(?:元|塊)?\s*(?:到|進)?\s*/g, '存 $1 到'],
  [/存進去?|存放到/g, '存到'],
  [/儲蓄了|攢了/g, '存了'],
  // 再補：口語說法
  [/敗了|下單了|搶到了/g, '買了'],
  [/囤一些|囤貨|多備一些|備一些/g, '買'],
  [/喝掉了?/g, '喝了'],
  [/(?:還有|沒了|沒有了|用完了)嗎\s*\??$/g, '還剩多少'],
  [/沒了(?!嗎)|沒有了(?!嗎)|空了/g, '用完了'],
  [/發臭了?|臭酸了?|長黴了?|變質了?/g, '壞掉'],
  [/保存期限到了|過了賞味期限|過了期限/g, '過期'],
  [/(?<=(冷氣|濾網|洗衣機|冰箱|除濕機|空氣清淨機|抽油煙機).*)(?:打掃|清掃)好了?|(?:打掃|清掃)好了?(?=.*(冷氣|濾網|洗衣機|冰箱|除濕機|空氣清淨機|抽油煙機))/g, '清洗好了'],
  [/送去修|拿去修|送廠/g, '送修'],
  [/搞定了?(?=.*(費))|交了(?=.*費)|付掉了?/g, '繳了'],
  [/打個電話給|打通電話給|call給/g, '打給'],
  [/提醒一聲|記得提醒我|幫我記住/g, '提醒我'],
  [/還有幾個|還有多少|還有沒有|(?<!還)剩幾個|(?<!還)剩多少/g, '還剩多少'],
  [/存起來\s*(\d+)/g, '存 $1'],
];

const applyVerbAliases = (t: string) => VERB_ALIASES.reduce((s, [re, to]) => s.replace(re, to), t);

export function normalize(text: string) {
  return applyVerbAliases(cnAmountsToDigits(text
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[，、]/g, ',')
    .replace(/[？]/g, '?')
    .replace(/[：]/g, ':')
    .replace(/(\d),(\d{3})/g, '$1$2')
    .trim()));
}

const dowOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const WD = '日一二三四五六';

/** 過去的相對日期（記帳、採購、使用）：今天、昨天、上週六、11/10（比今天晚就算去年） */
export function relDate(t: string, today: string): string | null {
  if (/今天|剛剛|剛才/.test(t)) return today;
  if (/(上|前一)(週|周|禮拜|星期)(?![一二三四五六日天])/.test(t)) return addDays(today, -7);
  if (/大前天/.test(t)) return addDays(today, -3);
  if (/前天/.test(t)) return addDays(today, -2);
  if (/昨天|昨晚/.test(t)) return addDays(today, -1);
  const w = t.match(/(上|這|本)(?:週|周|禮拜|星期)([一二三四五六日天])/);
  if (w) {
    const target = WD.indexOf(w[2] === '天' ? '日' : w[2]);
    const dow = dowOf(today);
    if (w[1] === '上') {
      // 上週六＝今天之前最近的週六（與測試集一致）
      let back = (dow - target + 7) % 7;
      if (back === 0) back = 7;
      return addDays(today, -back);
    }
    const mondayBased = (d: number) => (d + 6) % 7;
    return addDays(today, mondayBased(target) - mondayBased(dow));
  }
  const md = t.match(/(\d{1,2})\s*[月/]\s*(\d{1,2})(?!\d)\s*[日號]?/);
  if (md) {
    const y = Number(today.slice(0, 4));
    let iso = `${y}-${md[1].padStart(2, '0')}-${md[2].padStart(2, '0')}`;
    if (iso > today) iso = `${y - 1}${iso.slice(4)}`;
    return iso;
  }
  return null;
}

/** 日期詞（排除後剩下的才是標題） */
export const FUTURE_DATE_RE = /(明年|(?:下|這|本)?(?:週|周)末|下(?:週|周|禮拜|星期)(?![一二三四五六日天末])|下個?月\s*\d{1,2}\s*[號日]|下個?月底|這個?月底|月底(前)?|今天|今晚|今早|明天|明晚|明早|後天|大後天|(每個?|下下|下|這|本)?(週|周|禮拜|星期)[一二三四五六日天]|\d{1,2}\s*[月/]\s*\d{1,2}(?!\d)\s*[日號]?|(每個?月|每月)?\s*\d{1,2}\s*[號日])/g;

/** 未來的日期（行程、提醒）：明天、週六、下週三、3/5（比今天早就算明年）、10 號 */
export function futureDate(t: string, today: string): string | null {
  if (/大後天/.test(t)) return addDays(today, 3);
  if (/後天/.test(t)) return addDays(today, 2);
  if (/明天|明晚|明早/.test(t)) return addDays(today, 1);
  const [ty, tm] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const ymd = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const [ny, nm] = tm === 12 ? [ty + 1, 1] : [ty, tm + 1];
  if (/下個?月底/.test(t)) return ymd(ny, nm, lastDay(ny, nm));
  if (/(這個?|本)?月底/.test(t)) return ymd(ty, tm, lastDay(ty, tm));
  const nextM = t.match(/下個?月\s*(\d{1,2})\s*[號日]/);
  if (nextM) { const d = Number(nextM[1]); return d >= 1 && d <= lastDay(ny, nm) ? ymd(ny, nm, d) : null; }
  if (/今天|今晚|今早|晚上|中午|傍晚/.test(t) && !/(週|周|禮拜|星期)[一二三四五六日天]|\d{1,2}[月/]\d/.test(t)) return today;
  // 週末＝這週六（今天已是週末就是今天）；下週末＝下週一開始那一週的週六
  const we = t.match(/(下|這|本)?(?:週|周)末/);
  if (we && !/\d{1,2}[月/]\d/.test(t)) {
    const dow = dowOf(today);
    if (we[1] === '下') return addDays(today, 7 - ((dow + 6) % 7) + 5);
    return dow === 0 || dow === 6 ? today : addDays(today, 6 - dow);
  }
  const w = t.match(/(下下|下|這|本)?(?:週|周|禮拜|星期)([一二三四五六日天])/);
  if (w) {
    const target = WD.indexOf(w[2] === '天' ? '日' : w[2]);
    const mondayBased = (d: number) => (d + 6) % 7;
    const dow = dowOf(today);
    if (w[1] === '下' || w[1] === '下下') {
      // 下週X＝下週一開始的那一週
      const nextMonday = addDays(today, 7 - mondayBased(dow));
      return addDays(nextMonday, mondayBased(target) + (w[1] === '下下' ? 7 : 0));
    }
    const ahead = (target - dow + 7) % 7;
    return addDays(today, ahead);
  }
  // 只說「下週」：下週一
  if (/下(週|周|禮拜|星期)(?![一二三四五六日天])/.test(t)) return addDays(today, 7 - ((dowOf(today) + 6) % 7));
  const md = t.match(/(\d{1,2})\s*[月/]\s*(\d{1,2})(?!\d)\s*[日號]?/);
  if (md) {
    const y = Number(today.slice(0, 4));
    let iso = `${y}-${md[1].padStart(2, '0')}-${md[2].padStart(2, '0')}`;
    if (iso < today || /明年/.test(t)) iso = `${y + 1}${iso.slice(4)}`;
    return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(iso) ? iso : null;
  }
  const d = t.match(/(\d{1,2})\s*[號日]/);
  if (d) {
    const day = Number(d[1]);
    if (day < 1 || day > 31) return null;
    const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
    let iso = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (iso < today) iso = m === 12 ? `${y + 1}-01-${String(day).padStart(2, '0')}` : `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return iso;
  }
  return null;
}

// 空白限制在 3 個以內：大量空白時不會回溯成平方時間（CodeQL js/polynomial-redos）
export const TIME_RE = /(早上|上午|中午|下午|晚上|傍晚|凌晨)?\s{0,3}(\d{1,2}|[一二兩三四五六七八九十]{1,3})\s{0,3}(?:點|:|時)\s{0,3}(半|\d{1,2}\s{0,3}分?)?/;

/** 「10 點」「下午三點半」「19:30」→ HH:MM；沒有時間回傳 null */
export function timeOf(t: string): string | null {
  const m = t.match(TIME_RE);
  if (!m) return null;
  let h = cnNumber(m[2]);
  if (h == null || h > 24) return null;
  const min = m[3] === '半' ? 30 : m[3] ? Number(m[3].replace(/\D/g, '')) : 0;
  if (min > 59) return null;
  if ((m[1] === '下午' || m[1] === '晚上' || m[1] === '傍晚') && h < 12) h += 12;
  if (m[1] === '中午' && h < 6) h += 12;
  if (h === 24) h = 0;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** 常見物品的同義說法（每組互通；單字的說法另外限制，避免「米」對到「米粉」） */
export const ITEM_ALIASES: readonly (readonly string[])[] = [
  // 紙類、清潔
  ['衛生紙', '面紙', '抽取式衛生紙', '捲筒衛生紙', '廁紙', '衛生紙捲', '抽取衛生紙'],
  ['廚房紙巾', '廚房紙', '擦手紙'],
  ['濕紙巾', '溼紙巾', '柔濕巾'],
  ['洗衣精', '洗衣液', '洗衣乳', '洗衣凝露', '洗衣膠囊', '洗衣球'],
  ['洗衣粉', '洗衣皂粉'],
  ['柔軟精', '衣物柔軟精', '衣物柔順劑'],
  ['漂白水', '漂白劑'],
  ['洗碗精', '洗潔精', '碗盤清潔劑', '洗碗液'],
  ['洗碗機清潔劑', '洗碗錠', '洗碗粉'],
  ['菜瓜布', '海綿刷', '洗碗海綿'],
  ['垃圾袋', '清潔袋', '專用垃圾袋'],
  ['保鮮膜', '保鮮紙'],
  ['鋁箔紙', '錫箔紙'],
  ['夾鏈袋', '密封袋', '保鮮袋'],
  ['地板清潔劑', '地板清潔液', '拖地水'],
  ['浴廁清潔劑', '浴室清潔劑', '馬桶清潔劑'],
  ['除濕劑', '除濕盒', '除溼盒'],
  ['芳香劑', '除臭劑', '香氛'],
  ['殺蟲劑', '殺蟲噴霧', '蟑螂藥'],
  ['蚊香', '防蚊液', '液體電蚊香'],
  // 個人清潔
  ['沐浴乳', '沐浴精', '沐浴露', '沐浴凝膠'],
  ['洗髮精', '洗髮乳', '洗髮露'],
  ['潤髮乳', '潤絲精', '護髮乳'],
  ['洗手乳', '洗手液', '洗手慕斯'],
  ['洗面乳', '洗臉乳', '洗面皂'],
  ['牙膏', '牙膏條'],
  ['牙刷', '牙刷頭'],
  ['牙線', '牙線棒'],
  ['漱口水', '漱口液'],
  ['刮鬍刀', '刮鬍刀片', '剃刀'],
  ['衛生棉', '生理用品', '護墊'],
  ['化妝棉', '卸妝棉'],
  ['棉花棒', '棉棒'],
  ['乳液', '身體乳', '潤膚乳'],
  ['防曬乳', '防曬霜', '防曬'],
  // 嬰幼兒、寵物
  ['尿布', '紙尿褲', '尿褲', '褲型尿布'],
  ['奶粉', '配方奶'],
  ['貓砂', '貓沙', '豆腐砂', '礦砂'],
  ['貓飼料', '貓糧', '貓乾糧'],
  ['狗飼料', '狗糧', '狗乾糧'],
  ['寵物尿布墊', '尿布墊', '寵物墊'],
  // 食品、飲料
  ['牛奶', '鮮奶', '鮮乳', '牛乳'],
  ['豆漿', '豆奶'],
  ['優格', '優酪乳', '酸奶'],
  ['雞蛋', '蛋盒', '雞蛋盒'],
  ['礦泉水', '瓶裝水', '飲用水'],
  ['白米', '米', '稻米'],
  ['吐司', '土司', '白吐司'],
  ['麵條', '乾麵條', '麵'],
  ['泡麵', '速食麵', '杯麵'],
  ['麥片', '燕麥片', '燕麥'],
  ['咖啡豆', '咖啡粉'],
  ['即溶咖啡', '咖啡包', '三合一咖啡'],
  ['茶包', '紅茶包', '綠茶包'],
  ['醬油', '醬油膏', '薄鹽醬油'],
  ['食用油', '沙拉油', '葵花油', '橄欖油', '炒菜油'],
  ['鹽', '食鹽', '海鹽'],
  ['砂糖', '白糖', '糖'],
  ['番茄醬', '蕃茄醬'],
  ['美乃滋', '沙拉醬'],
  ['鮪魚罐頭', '鮪魚罐', '鮪魚'],
  ['冷凍水餃', '水餃'],
  // 家用雜貨
  ['電池', '乾電池', '3號電池', '4號電池', '鹼性電池'],
  ['燈泡', 'LED燈泡', '省電燈泡'],
  ['口罩', '醫用口罩', '平面口罩'],
  ['酒精', '酒精噴霧', '消毒酒精', '乾洗手'],
  ['OK繃', '絆創膏', 'ok繃'],
  ['濾心', '濾芯', '淨水器濾心'],
  ['冷氣濾網', '濾網'],
  ['捕蚊燈', '滅蚊燈'],
  ['延長線', '電源延長線'],
  // 蔬果（台灣說法：土豆是花生）
  ['高麗菜', '包心菜', '甘藍', '捲心菜'],
  ['番茄', '蕃茄', '西紅柿', '小番茄', '聖女番茄'],
  ['馬鈴薯', '洋芋'],
  ['地瓜', '番薯', '甘藷', '蕃薯'],
  ['花生', '土豆', '落花生'],
  ['玉米', '玉蜀黍', '玉米粒'],
  ['香菜', '芫荽'],
  ['青蔥', '蔥'],
  ['大蒜', '蒜頭', '蒜'],
  ['洋蔥', '洋蔥頭'],
  ['紅蘿蔔', '胡蘿蔔'],
  ['白蘿蔔', '菜頭'],
  ['青江菜', '湯匙菜'],
  ['空心菜', '蕹菜'],
  ['鳳梨', '菠蘿', '旺來'],
  ['奇異果', '獼猴桃'],
  ['芭樂', '番石榴'],
  ['香蕉', '芎蕉'],
  ['柳丁', '柳橙'],
  ['蘋果', '富士蘋果'],
  // 肉品、海鮮、豆製品
  ['豬肉', '豬肉片', '豬絞肉', '絞肉'],
  ['雞肉', '雞腿', '雞胸肉', '雞胸', '雞腿肉'],
  ['牛肉', '牛肉片', '火鍋肉片'],
  ['鮭魚', '三文魚', '鮭魚片'],
  ['蝦子', '蝦仁', '鮮蝦', '白蝦'],
  ['豆腐', '板豆腐', '嫩豆腐', '雞蛋豆腐'],
  ['火腿', '火腿片'],
  ['培根', '煙燻培根'],
  ['起司', '起士', '乳酪', '起司片', '芝士'],
  ['奶油', '牛油'],
  ['香腸', '臘腸', '台式香腸'],
  ['魚丸', '花枝丸', '貢丸'],
  ['青椒', '甜椒', '彩椒'],
  ['茄子', '紫茄'],
  ['南瓜', '金瓜'],
  ['小黃瓜', '胡瓜', '黃瓜'],
  ['菇類', '香菇', '金針菇', '杏鮑菇', '鴻喜菇'],
  ['草莓', '士多啤梨'],
  ['葡萄', '巨峰葡萄'],
  ['西瓜', '大西瓜'],
  ['橘子', '椪柑', '茂谷柑', '桔子'],
  // 飲料、零食、乾貨
  ['可樂', '可口可樂', '百事可樂'],
  ['汽水', '雪碧', '蘇打水', '氣泡水'],
  ['果汁', '柳橙汁', '蘋果汁'],
  ['啤酒', '台啤', '生啤'],
  ['餅乾', '蘇打餅', '夾心餅乾'],
  ['洋芋片', '樂事', '薯片'],
  ['巧克力', '朱古力'],
  ['蜂蜜', '蜂蜜罐'],
  ['麵粉', '中筋麵粉', '低筋麵粉', '高筋麵粉'],
  ['太白粉', '地瓜粉', '玉米粉'],
  ['米粉', '炊粉'],
  ['冬粉', '粉絲'],
  ['味噌', '味增'],
  ['黑胡椒', '胡椒粉', '白胡椒'],
  ['醋', '白醋', '烏醋', '米醋'],
  ['麻油', '香油', '胡麻油'],
  ['沙茶醬', '沙茶'],
  ['辣椒醬', '辣醬', '豆瓣醬'],
  // 藥品、保健
  ['退燒藥', '普拿疼', '止痛藥', '解熱鎮痛'],
  ['感冒藥', '綜合感冒藥', '感冒糖漿'],
  ['胃藥', '胃散', '制酸劑'],
  ['維他命', '維生素', '綜合維他命', '維他命C'],
  ['魚油', 'Omega-3', 'omega3'],
  ['益生菌', '乳酸菌'],
  ['藥膏', '軟膏', '萬金油', '綠油精'],
  ['眼藥水', '人工淚液'],
  ['體溫計', '耳溫槍', '額溫槍'],
  ['紗布', '紗布塊', '棉墊'],
  ['快篩', '快篩試劑', '抗原快篩'],
  // 文具、雜項
  ['原子筆', '筆', '中性筆', '圓珠筆'],
  ['立可帶', '修正帶', '立可白'],
  ['膠帶', '透明膠帶', '紙膠帶', '封箱膠帶'],
  ['影印紙', 'A4紙', 'A4 紙', '列印紙'],
  ['墨水匣', '碳粉匣', '墨水'],
  ['便利貼', '便條紙', 'N次貼'],
  ['雨傘', '傘', '折疊傘'],
  ['拖鞋', '室內拖'],
  ['毛巾', '浴巾', '擦手巾'],
  ['衣架', '曬衣架'],
  ['曬衣夾', '衣夾', '夾子'],
  ['手套', '橡膠手套', '清潔手套', '塑膠手套'],
  ['紙杯', '免洗杯'],
  ['免洗餐具', '免洗筷', '紙盤', '免洗碗'],
  ['打火機', '點火槍'],
  ['燈管', 'LED燈管', '日光燈管'],
  ['驅蟲藥', '除蚤滴劑', '心絲蟲藥'],
  ['貓罐頭', '貓罐', '主食罐'],
  ['狗罐頭', '狗罐'],
  ['寵物零食', '肉乾', '潔牙骨'],
  ['奶瓶', '奶嘴'],
  ['嬰兒濕紙巾', '寶寶濕紙巾'],
  ['副食品', '米精', '麥精'],
];

/** 商店的同義說法：統一成一個名稱（第一個） */
export const STORE_ALIASES: readonly (readonly string[])[] = [
  ['全聯', '全聯福利中心', 'PX Mart', 'pxmart'],
  ['好市多', 'Costco', 'costco', 'COSTCO', '科斯特科', '好事多'],
  ['7-11', '7-ELEVEN', '7-eleven', '小七', '統一超商', 'seven', 'Seven', '小7'],
  ['全家', '全家便利商店', 'FamilyMart', 'familymart'],
  ['萊爾富', 'Hi-Life'],
  ['OK超商', 'OK便利店', 'OK便利商店'],
  ['家樂福', 'Carrefour', 'carrefour'],
  ['大潤發', 'RT-Mart'],
  ['愛買', '愛買量販'],
  ['屈臣氏', 'Watsons', 'watsons'],
  ['康是美', 'Cosmed', 'cosmed'],
  ['寶雅', 'POYA', 'poya'],
  ['IKEA', '宜家', 'ikea', '宜家家居'],
  ['宜得利', 'NITORI', 'nitori'],
  ['momo', 'momo購物', 'MOMO', '富邦momo'],
  ['蝦皮', '蝦皮購物', 'Shopee', 'shopee'],
  ['美廉社', '美廉'],
  ['頂好', '頂好超市', '惠康'],
  ['楓康', '楓康超市'],
  ['日藥本舖', '日藥'],
  ['大樹藥局', '大樹'],
  ['藥局', '藥房'],
  ['傳統市場', '菜市場', '市場', '黃昏市場'],
  ['Uber Eats', 'UberEats', 'ubereats', '吳柏毅'],
  ['foodpanda', 'Foodpanda', '熊貓', '空腹熊貓'],
  ['小北百貨', '小北'],
  ['特力屋', 'HOLA', 'hola'],
  ['無印良品', 'MUJI', 'muji', '無印'],
  ['大創', 'DAISO', 'daiso'],
  ['唐吉訶德', '驚安殿堂', '唐吉'],
  ['松青', '松青超市'],
  ['美聯社', '美聯'],
  ['光南', '光南大批發'],
  ['燦坤', '燦坤3C'],
  ['全國電子', '全國電子量販'],
  ['PChome', 'pchome', 'PC home', '24h購物'],
  ['博客來', 'books.com'],
  ['淘寶', 'Taobao', 'taobao'],
  ['Amazon', 'amazon', '亞馬遜'],
  ['寵物公園', '寵物店', '寵物用品店'],
];

/** 帳單的同義說法：統一成一個名稱（第一個） */
export const BILL_ALIASES: readonly (readonly string[])[] = [
  ['電費', '台電', '電費帳單', '台電帳單'],
  ['水費', '自來水費', '自來水', '水費帳單'],
  ['瓦斯費', '天然氣費', '天然氣', '瓦斯'],
  ['網路費', '寬頻費', '寬頻', '光世代', '網路月租'],
  ['手機費', '電信費', '手機月租', '月租費', '門號月租'],
  ['電話費', '市話費', '市話'],
  ['第四台', '有線電視費', '有線電視', 'MOD'],
  ['管理費', '社區管理費', '大樓管理費'],
  ['房租', '租金', '房屋租金'],
  ['保費', '保險費', '保險'],
  ['信用卡費', '卡費', '信用卡帳單', '信用卡'],
  ['健保費', '全民健保'],
  ['勞保費', '勞保'],
  ['停車月租', '停車費月租', '車位月租', '車位租金'],
  ['房貸', '房屋貸款'],
  ['車貸', '汽車貸款', '機車貸款'],
  ['學費', '註冊費', '學雜費'],
  ['補習費', '補習班', '才藝班', '安親班費'],
  ['牌照稅', '使用牌照稅'],
  ['燃料費', '汽燃費', '燃料使用費'],
  ['房屋稅', '房稅'],
  ['地價稅', '地稅'],
  ['所得稅', '綜所稅'],
  ['串流訂閱', 'Netflix', 'Disney+', 'Spotify', 'YouTube Premium', 'KKBOX'],
  ['雲端空間', 'iCloud', 'Google One', 'Dropbox'],
];

const longestAlias = (t: string, g: readonly string[]) => Math.max(0, ...g.filter((a) => t.includes(a)).map((a) => a.length));

/** 句子裡提到哪一組同義說法（說得越長越準），回傳統一名稱 */
export function canonicalOf(t: string, groups: readonly (readonly string[])[]): string | null {
  let best: readonly string[] | null = null;
  let len = 0;
  for (const g of groups) {
    const l = longestAlias(t, g);
    if (l > len) { best = g; len = l; }
  }
  return best ? best[0] : null;
}

/** 比對家裡的物品名稱；直接找不到時用同義說法（「面紙」→ 家裡登記的「衛生紙」） */
export function pickItem(t: string, items: string[]): string | null {
  const direct = pick(t, items);
  // 單字（米、鹽、糖、麵）只在前後不是一般字時才算，避免「米粉」「糖果」誤判
  const said = (a: string) => (a.length > 1 ? t.includes(a) : new RegExp(`(^|[^\\p{Script=Han}]|買|的|了|把|些|包|袋|斤|罐)${a}($|[^\\p{Script=Han}]|還|剩|快|用|沒|買|吃)`, 'u').test(t));
  // 說得越長越準：「尿布墊」先對寵物尿布墊，不對尿布
  const groups = ITEM_ALIASES
    .map((g) => ({ g, len: Math.max(0, ...g.filter(said).map((a) => a.length)) }))
    .filter((x) => x.len > 0)
    .sort((a, b) => b.len - a.len);
  for (const { g, len } of groups) {
    // 直接對到的名稱比同義說法長（或一樣長）就用直接對到的
    if (direct && direct.length >= len) return direct;
    const hit = items.find((i) => g.includes(i)) ?? items.find((i) => g.some((a) => a.length > 1 && i.includes(a)));
    if (hit) return hit;
  }
  return direct;
}

export const pick = (t: string, names: string[]) => [...names].sort((a, b) => b.length - a.length).find((n) => n && t.includes(n)) ?? null;
export const clean = (s: string) => s.replace(/^[的了在把,\s]+|[的了,\s?!。]+$/g, '').replace(/^(一些|一點|幾)/, '').trim() || null;
