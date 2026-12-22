import { APP_NAME } from '../brand';
/**
 * 免費辨識：手機上文字辨識（ML Kit）的結果在這裡解析，不呼叫線上模型。
 * - expiryFromText：從效期標籤文字抓日期
 * - looksLikeReceipt：判斷文字像不像收據（像的話才把「文字」送線上模型整理品項，不送圖片）
 */

const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

function valid(y: number, m: number, d: number): boolean {
  return y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= lastDay(y, m);
}

/** 全形數字與標點轉半形、統一大寫 */
function normalize(text: string): string {
  return text
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[．。]/g, '.')
    .replace(/[／]/g, '/')
    .replace(/[－—–]/g, '-')
    .replace(/[：]/g, ':')
    .toUpperCase();
}

/** 有效期限的標示（在日期前面） */
const EXPIRY_LABEL = /(有效日期|有效期限|有效期|保存期限|保存期間|賞味期限|賞味期|到期日|到期|期限|EXP(?:IRY|IRATION)?(?:\s*DATE)?|BEST\s*BEFORE|BB|USE\s*BY)/g;
/** 不是效期的日期（製造、包裝） */
const OTHER_LABEL = /(製造日期|製造|生產日期|生產|包裝日期|包裝|MFG|MFD|PRODUCTION|PROD)/g;

interface Candidate { date: string; index: number; end: number; labeled: boolean; forced: boolean }

function lastIndexOf(re: RegExp, s: string): number {
  let last = -1;
  re.lastIndex = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) last = m.index + m[0].length;
  return last;
}

/**
 * 從標籤文字抓有效期限（YYYY-MM-DD）。
 * 支援 2026.12.01、2026/12/01、2026-12-01、2026年12月1日、20261201、民國 115.12.01、EXP 12/26（月/年）、
 * 01.12.2026（日.月.年）；只有年月時取月底。
 * 多個日期時取標示有效期限者；都沒有標示時取最晚、且不早於今天往前一年的日期。
 */
export function expiryFromText(text: string, today: string): string | null {
  if (!text?.trim()) return null;
  let s = normalize(text);
  const out: Candidate[] = [];
  const take = (re: RegExp, parse: (m: RegExpExecArray) => [number, number, number] | null, forced = false) => {
    re.lastIndex = 0;
    const hits: Array<{ index: number; len: number; ymd: [number, number, number] }> = [];
    for (let m = re.exec(s); m; m = re.exec(s)) {
      const ymd = parse(m);
      if (ymd && valid(...ymd)) hits.push({ index: m.index, len: m[0].length, ymd });
    }
    // 用掉的文字換成空白（保留位置），避免被後面較寬鬆的格式重複比對
    for (const h of hits) {
      out.push({ date: iso(...h.ymd), index: h.index, end: h.index + h.len, labeled: forced, forced });
      s = s.slice(0, h.index) + ' '.repeat(h.len) + s.slice(h.index + h.len);
    }
  };
  const monthEnd = (y: number, m: number): [number, number, number] | null => (m >= 1 && m <= 12 ? [y, m, lastDay(y, m)] : null);
  const SEP = String.raw`\s*[./\-年]\s*`;
  // 年月日（西元）
  take(new RegExp(String.raw`(?<!\d)(20\d{2})${SEP}(\d{1,2})\s*[./\-月]\s*(\d{1,2})\s*日?(?!\d)`, 'g'), (m) => [+m[1], +m[2], +m[3]]);
  // 民國年（三位數 1xx）
  take(new RegExp(String.raw`(?<!\d)(1\d{2})${SEP}(\d{1,2})\s*[./\-月]\s*(\d{1,2})\s*日?(?!\d)`, 'g'), (m) => [+m[1] + 1911, +m[2], +m[3]]);
  // 20261201
  take(/(?<!\d)(20\d{2})(\d{2})(\d{2})(?!\d)/g, (m) => [+m[1], +m[2], +m[3]]);
  // 日.月.年（進口商品常見）；第二段大於 12 時視為月/日/年
  take(/(?<!\d)(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(20\d{2})(?!\d)/g, (m) => (+m[2] > 12 ? [+m[3], +m[1], +m[2]] : [+m[3], +m[2], +m[1]]));
  // 年月（西元／民國）→ 月底
  take(new RegExp(String.raw`(?<!\d)(20\d{2})${SEP}(\d{1,2})\s*月?(?![\d./-])`, 'g'), (m) => monthEnd(+m[1], +m[2]));
  take(new RegExp(String.raw`(?<!\d)(1\d{2})\s*[./年]\s*(\d{1,2})\s*月(?!\d)`, 'g'), (m) => monthEnd(+m[1] + 1911, +m[2]));
  // 月/西元年 → 月底
  take(/(?<!\d)(\d{1,2})\s*[/-]\s*(20\d{2})(?!\d)/g, (m) => monthEnd(+m[2], +m[1]));
  // EXP 12/26（月/兩位數年）→ 月底；只認有標示的
  take(/(?:EXP|BB|BEST\s*BEFORE|USE\s*BY|有效|期限)[^\d\n]{0,6}(\d{1,2})\s*[/.-]\s*(\d{2})(?![\d/.-])/g, (m) => monthEnd(2000 + +m[2], +m[1]), true);

  if (!out.length) return null;
  const norm = normalize(text);
  for (const c of out) {
    if (c.forced) continue;
    // 同一行、日期前面最近的標示決定是不是有效期限
    const lineStart = norm.lastIndexOf('\n', c.index - 1) + 1;
    const before = norm.slice(Math.max(lineStart, c.index - 24), c.index);
    const exp = lastIndexOf(EXPIRY_LABEL, before);
    const other = lastIndexOf(OTHER_LABEL, before);
    // 上一行只有標示（標籤常把「有效日期」與日期分兩行）
    let labeled = exp >= 0 && exp > other;
    if (exp < 0 && other < 0 && lineStart > 0 && !before.trim()) {
      const prevStart = norm.lastIndexOf('\n', lineStart - 2) + 1;
      const prev = norm.slice(prevStart, lineStart - 1);
      labeled = lastIndexOf(EXPIRY_LABEL, prev) > lastIndexOf(OTHER_LABEL, prev);
    }
    // 日期後面緊接「到期」「前食用」
    if (!labeled && other < 0) labeled = /^\s*(到期|前食用|前飲用|前使用|止)/.test(norm.slice(c.end, c.end + 6));
    c.labeled = labeled;
  }
  const labeled = out.filter((c) => c.labeled).map((c) => c.date).sort();
  if (labeled.length) return labeled[labeled.length - 1];
  const floor = isoMinusYear(today);
  const rest = out.map((c) => c.date).filter((d) => d >= floor).sort();
  return rest.length ? rest[rest.length - 1] : null;
}

function isoMinusYear(today: string): string {
  const y = Number(today.slice(0, 4)) - 1;
  const m = Number(today.slice(5, 7));
  const d = Math.min(Number(today.slice(8, 10)), lastDay(y, m));
  return iso(y, m, d);
}

/** 文字像不像收據：有合計／發票／收據等字樣，且有幾個金額 */
export function looksLikeReceipt(text: string): boolean {
  const s = normalize(text ?? '');
  const keyword = /(合計|總計|小計|總額|應付|實付|找零|發票|收據|交易明細|統一編號|統編|TOTAL|SUBTOTAL)/.test(s);
  // 逐行判斷「行尾是價錢」（先去掉行尾空白，不用多行 $ 搭配 \s*，避免回溯）
  const prices = s.split('\n').filter((l) => /(?<![\d.])\d{1,5}(?:\.\d{1,2})?[ \t]{0,3}(?:元|TX|X)?$/.test(l.trimEnd())).length;
  return keyword && prices >= 2;
}

/** 收據文字（不是圖片）送線上模型整理成品項；輸出與照片辨識同一種 JSON */
export function receiptTextSystemPrompt(today: string): string {
  return `你是${APP_NAME} App（一家人的居家管理）的收據整理器。使用者給你手機文字辨識出來的收據文字（可能有錯字與斷行），只輸出 JSON，不要說明或 Markdown。今天是 ${today}。
列出品項（名稱用台灣繁體中文常見叫法，可去掉品牌與規格）、數量、單位、金額、商店、日期、總額。
JSON 欄位：{"kind":"receipt","store":字串或null,"date":"YYYY-MM-DD"或null,"total":數字或null,
"items":[{"name":字串,"quantity":數字或null,"unit":字串或null,"amount":數字或null}],"expiryDate":null,"product":null}
讀不出來的欄位填 null，不要猜。民國年請換算成西元。折扣、找零、載具、稅額不是品項。`;
}
