/**
 * #291 看與聽：念給我聽（意圖 read_aloud）與放大鏡（navigate 目標 magnifier）。
 * 一律在手機上處理：照片用手機上的文字辨識、手機內建語音念出來，不送線上模型、不存檔、不同步。
 * 這裡只放判斷句子與整理文字的純函式。
 */

export type SeeHear = 'read' | 'magnifier';

// 「念一下今天行程」「念訊息」是別的功能（開畫面、訊息）
const READ_OTHER = /行程|待辦|採購|清單|天氣|新聞|訊息|通知中心|LINE|line|Line/;
const READ_RULES = [
  /(念|唸|讀)(給我|我)聽|(念|唸|讀)出來/,
  /(念|唸|讀)(一下)?(這|那)(張|封|個|份|些|上面|裡)/,
  /(這|那)(張|封|份|個)(紙|信|單子?|藥袋|帳單|通知單|說明書|收據)?(上面|裡面)?(在)?(寫|說|講)(了)?(什麼|啥|甚麼|些什麼)/,
  /(信|單子|帳單|通知單|繳費單|藥袋|藥單|說明書|收據|公文)(上面|裡面)?(在)?(寫|說|講)(了)?(什麼|啥|甚麼|些什麼)/,
  /藥袋.{0,4}(怎麼|如何|要怎樣)(吃|服用|用)|^(這個?)?藥(要)?(怎麼|如何)(吃|服用)/,
];
const MAGNIFIER_RULES = [
  /放大鏡/,
  /^(幫我|請)?放大(一點|一下|來看|看看)?$|幫我放大/,
  /看不(清楚|到|見)(這|那)(張|個|封|份|些|上面|裡)/,
  /(這|那)(張|個|封|份|些)?(的)?(字)?.{0,4}看不(清楚|到|見)$/,
  /字(太|好|很)小.{0,3}看不(到|清楚|見|懂)/,
];
// 「螢幕看不清楚」「手機字變小」是手機設定（#289）
const MAGNIFIER_NOT = /螢幕|畫面|手機/;

/** 一句話是不是要念給我聽或放大鏡；不是時 null */
export function seeHearRule(text: string): SeeHear | null {
  const t = text.replace(/\s+/g, '');
  if (!MAGNIFIER_NOT.test(t) && MAGNIFIER_RULES.some((re) => re.test(t))) return 'magnifier';
  if (!READ_OTHER.test(t) && READ_RULES.some((re) => re.test(t))) return 'read';
  return null;
}

// ── 整理辨識出來的文字 ──

const CJK = /[\p{Script=Han}，。、！？：；「」（）]/u;
const END = /[。！？：；!?:;）)」]$/;
const MEANINGFUL = /[\p{Script=Han}A-Za-z0-9]/gu;

/** 有意義的字數（中文、英文、數字） */
export const readableLength = (text: string): number => (text.match(MEANINGFUL) ?? []).length;
/** 少於這些字就請重拍 */
export const READ_MIN_CHARS = 4;

/** 條碼、雜訊行：沒有中文且幾乎都是符號，或一長串數字／英數混雜的條碼 */
function isNoise(line: string): boolean {
  const s = line.replace(/\s+/g, '');
  if (!s) return true;
  if (/^[\d\-*#|/\\_=.,:]{10,}$/.test(s) && !/[\p{Script=Han}]/u.test(s)) return true; // 條碼數字
  if (/^[A-Z0-9*\-]{12,}$/.test(s)) return true; // 條碼英數
  const meaningful = readableLength(s);
  return meaningful === 0 || meaningful / s.length < 0.4;
}

/** 民國或西元日期念法：115.12.01、115/12/1、2026-12-01 → 115 年 12 月 1 日 */
export function spokenDates(text: string): string {
  return text
    .replace(/(?<!\d)(\d{2,3}|\d{4})\s*[./\-]\s*(\d{1,2})\s*[./\-]\s*(\d{1,2})(?!\d)/g, (m, y: string, mo: string, d: string) => {
      const month = Number(mo); const day = Number(d);
      if (month < 1 || month > 12 || day < 1 || day > 31) return m;
      return `${Number(y)} 年 ${month} 月 ${day} 日`;
    })
    .replace(/(\d{2,4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/g, (_m, y: string, mo: string, d: string) => `${Number(y)} 年 ${Number(mo)} 月 ${Number(d)} 日`);
}

/**
 * 辨識出來的行整理成段落：去掉條碼與雜訊、合併被斷開的行（前一行沒有句號類結尾就接起來）、日期改成念法。
 * 回傳段落（每段一個字串）。
 */
export function readableText(lines: string[]): string[] {
  const paras: string[] = [];
  let cur = '';
  for (const raw of lines.flatMap((l) => l.split(/\r?\n/))) {
    const line = raw.replace(/[ \t\u3000]+/g, ' ').trim();
    if (isNoise(line)) {
      if (cur) { paras.push(cur); cur = ''; }
      continue;
    }
    if (!cur) cur = line;
    else {
      const join = CJK.test(cur.slice(-1)) || CJK.test(line[0]) ? '' : ' ';
      cur += join + line;
    }
    if (END.test(cur)) { paras.push(cur); cur = ''; }
  }
  if (cur) paras.push(cur);
  return paras.map(spokenDates);
}

// ── 重點加底色：數字、時間、用量、服藥時段 ──

export interface ReadablePart { text: string; mark: boolean }

const HIGHLIGHT = new RegExp([
  '\\d+ 年 \\d+ 月 \\d+ 日',
  '\\d{1,2}[:：]\\d{2}',
  '(?:上午|下午|早上|晚上)?\\d{1,2}\\s*點(?:半|\\d{1,2}\\s*分)?',
  '(?:NT\\$|\\$)?\\d[\\d,]*(?:\\.\\d+)?\\s*(?:顆|粒|錠|包|片|格|匙|滴|次|cc|CC|c\\.c\\.|ml|mL|毫升|毫克|mg|公克|元|塊|日|天|週)',
  '[一二兩三四五六七八九十半]\\s*(?:顆|粒|錠|包|片|格|匙|滴|次)',
  '飯前|飯後|睡前|空腹|三餐|早晚|早上|中午|晚上|每日|每天|每\\s*\\d+\\s*小時',
  '\\d[\\d,]*(?:\\.\\d+)?',
].join('|'), 'g');

/** 把數字、時間、用量、服藥時段標起來（畫面加底色） */
export function highlightReadable(text: string): ReadablePart[] {
  const out: ReadablePart[] = [];
  let last = 0;
  for (const m of text.matchAll(HIGHLIGHT)) {
    const i = m.index ?? 0;
    if (i > last) out.push({ text: text.slice(last, i), mark: false });
    out.push({ text: m[0], mark: true });
    last = i + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), mark: false });
  return out;
}

/** 念的速度（expo-speech rate）：一般、念慢一點 */
export const READ_RATE = { normal: 0.95, slow: 0.75 } as const;
/** 大字字級：一般 24，「字再大一點」每次 +6，最大 42 */
export const READ_FONT = { base: 24, step: 6, max: 42 } as const;
/** 放大鏡倍率 */
export const MAGNIFIER_RATIOS = [2, 4, 8] as const;

/**
 * 倍率換成相機 zoom（0～1）。Android CameraX 的 linear zoom 與視角成線性：
 * ratio = 1 / (1 − zoom × (1 − 1/max))；max 是這支手機的最大倍率（讀不到時以 10 估算），超過就用最大。
 */
export function magnifierZoom(ratio: number, maxRatio = 10): number {
  if (ratio <= 1) return 0;
  if (ratio >= maxRatio) return 1;
  return Math.round(((1 - 1 / ratio) / (1 - 1 / maxRatio)) * 1000) / 1000;
}
