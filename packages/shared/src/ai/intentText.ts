/**
 * 內建規則共用的文字處理（全形數字、中文數字、相對日期、時間）。
 * 純函式、不依賴裝置，供 ai/intent 與 ai/intentRules 使用。
 */
import { addDays } from '../stock';

export const CN: Record<string, number> = { 零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 半: 0.5 };
export const UNITS = '包|瓶|串|箱|盒|罐|支|個|條|顆|袋|卷|捲|片|組|台|件|打|公斤|公升|斤';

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

export function normalize(text: string) {
  return cnAmountsToDigits(text
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[，、]/g, ',')
    .replace(/[？]/g, '?')
    .replace(/[：]/g, ':')
    .replace(/(\d),(\d{3})/g, '$1$2')
    .trim());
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
  const md = t.match(/(\d{1,2})[月/](\d{1,2})[日號]?/);
  if (md) {
    const y = Number(today.slice(0, 4));
    let iso = `${y}-${md[1].padStart(2, '0')}-${md[2].padStart(2, '0')}`;
    if (iso > today) iso = `${y - 1}${iso.slice(4)}`;
    return iso;
  }
  return null;
}

/** 日期詞（排除後剩下的才是標題） */
export const FUTURE_DATE_RE = /(下(?:週|周|禮拜|星期)(?![一二三四五六日天])|下個?月\s*\d{1,2}\s*[號日]|下個?月底|這個?月底|月底(前)?|今天|今晚|今早|明天|明晚|明早|後天|大後天|(每個?|下下|下|這|本)?(週|周|禮拜|星期)[一二三四五六日天]|\d{1,2}[月/]\d{1,2}[日號]?|(每個?月|每月)?\s*\d{1,2}\s*[號日])/g;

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
  const md = t.match(/(\d{1,2})[月/](\d{1,2})[日號]?/);
  if (md) {
    const y = Number(today.slice(0, 4));
    let iso = `${y}-${md[1].padStart(2, '0')}-${md[2].padStart(2, '0')}`;
    if (iso < today) iso = `${y + 1}${iso.slice(4)}`;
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

export const TIME_RE = /(早上|上午|中午|下午|晚上|傍晚|凌晨)?\s*(\d{1,2}|[一二兩三四五六七八九十]{1,3})\s*(?:點|:|時)\s*(半|\d{1,2}\s*分?)?/;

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

/** 常見物品的同義說法（每組互通；不收單字，避免「蛋」對到「蛋糕」） */
export const ITEM_ALIASES: readonly (readonly string[])[] = [
  ['衛生紙', '面紙', '抽取式衛生紙', '捲筒衛生紙', '廁紙'],
  ['牛奶', '鮮奶', '鮮乳', '牛乳'],
  ['洗衣精', '洗衣液', '洗衣乳'],
  ['洗碗精', '洗潔精', '碗盤清潔劑'],
  ['沐浴乳', '沐浴精', '沐浴露'],
  ['洗髮精', '洗髮乳', '洗髮露'],
  ['雞蛋', '蛋盒'],
  ['礦泉水', '瓶裝水'],
  ['垃圾袋', '清潔袋'],
  ['廚房紙巾', '廚房紙'],
  ['醬油', '醬油膏'],
  ['電池', '乾電池'],
  ['尿布', '紙尿褲'],
  ['貓砂', '貓沙'],
];

/** 比對家裡的物品名稱；直接找不到時用同義說法（「面紙」→ 家裡登記的「衛生紙」） */
export function pickItem(t: string, items: string[]): string | null {
  const direct = pick(t, items);
  if (direct) return direct;
  for (const group of ITEM_ALIASES) {
    if (!group.some((a) => t.includes(a))) continue;
    const hit = items.find((i) => group.includes(i)) ?? items.find((i) => group.some((a) => i.includes(a)));
    if (hit) return hit;
  }
  return null;
}

export const pick = (t: string, names: string[]) => [...names].sort((a, b) => b.length - a.length).find((n) => n && t.includes(n)) ?? null;
export const clean = (s: string) => s.replace(/^[的了在把,\s]+|[的了,\s?!。]+$/g, '').replace(/^(一些|一點|幾)/, '').trim() || null;
