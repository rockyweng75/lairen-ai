/**
 * 「來人啊」的管家語氣（#113）：被叫出來的招呼與回覆開頭一句。純資料＋選句函式，可測。
 * 內建規則、Gemini Nano、線上模型的回覆都套用同一個開頭句（由 App 依情境加上）。
 *
 * 規則：
 * - 句子短、不用 emoji；稱呼用 {您} 佔位，依使用者設定替換（預設「您」）
 * - 輪替不連續重複；依時段（早上、用餐、深夜）變化；連續叫出來縮短成「在。」
 * - 嚴肅情境（錯誤、刪除、防詐、金鑰與安全、上鎖、送出資料的同意）一律不出幽默句
 * - 關閉管家語氣時改一般語氣
 * - Toast 不在這裡：照品牌規範用完成式＋復原
 */

export interface PersonaSettings {
  /** 管家語氣（預設開） */
  on: boolean;
  /** 稱呼（預設「您」；可選「主子」「老爺」「夫人」或家人暱稱） */
  address: string;
  /** 自訂家用口頭禪（招呼語，本機） */
  customGreetings: string[];
}
export const DEFAULT_PERSONA: PersonaSettings = { on: true, address: '您', customGreetings: [] };
export const ADDRESS_OPTIONS = ['您', '主子', '老爺', '夫人'] as const;
export const PERSONA_LIMITS = { address: 8, greeting: 30, greetings: 10 } as const;

export type GreetSlot = 'morning' | 'meal' | 'late' | 'day';

/** 招呼語句庫（{您}＝稱呼） */
export const GREETINGS: Record<GreetSlot | 'any', string[]> = {
  any: ['小的在！有何吩咐？', '來了來了，鞋都還沒穿好。', '管家到。記帳、查庫存，還是交代行程？', '{您}請吩咐。', '在呢，{您}說。'],
  morning: ['早安，{您}。今天要先記什麼？', '一早就叫小的，今天必定順利。'],
  meal: ['用餐時間到了，要記一筆嗎？', '小的在。吃飯前先交代？'],
  late: ['夜深了，小的還醒著。', '這麼晚還在忙，{您}早點歇息。'],
  day: ['小的候著呢。'],
};
export const SHORT_GREETING = '在。';
/** 連續叫出來（距上次 ≤ 2 分鐘）就縮短 */
export const REPEAT_WINDOW_MS = 2 * 60_000;

export function greetSlot(hour: number): GreetSlot {
  if (hour >= 5 && hour < 10) return 'morning';
  if ((hour >= 11 && hour < 13) || (hour >= 17 && hour < 19)) return 'meal';
  if (hour >= 22 || hour < 5) return 'late';
  return 'day';
}

/** 稱呼替換（空白或太長時用「您」；不允許換行與控制字元） */
export function withAddress(s: string, address: string): string {
  // eslint-disable-next-line no-control-regex
  const a = address.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, PERSONA_LIMITS.address) || '您';
  return s.replace(/\{您\}/g, a);
}

/** 從句庫挑一句，不和上一句相同（rand 0–1） */
export function pickLine(pool: string[], last: string | null, rand: number): string {
  const list = pool.length > 1 ? pool.filter((x) => x !== last) : pool;
  return list[Math.min(list.length - 1, Math.floor(rand * list.length))] ?? '';
}

/** 被叫出來的招呼：依時段、連續開啟、自訂口頭禪；回傳原句（未替換稱呼，用來記上一句）與顯示文字 */
export function greeting(p: PersonaSettings, ctx: { hour: number; nowMs: number; lastAt: number | null; last: string | null; rand: number }): { line: string; text: string } {
  if (!p.on) return { line: '請說。', text: '請說。' };
  if (ctx.lastAt != null && ctx.nowMs - ctx.lastAt <= REPEAT_WINDOW_MS) return { line: SHORT_GREETING, text: SHORT_GREETING };
  const custom = p.customGreetings.map((x) => x.trim()).filter(Boolean);
  const pool = [...GREETINGS.any, ...GREETINGS[greetSlot(ctx.hour)], ...custom];
  const line = pickLine(pool, ctx.last, ctx.rand);
  return { line, text: withAddress(line, p.address) };
}

// ── 回覆開頭一句 ──

export type ReplySituation =
  | 'pending'      // 確認卡準備好（記帳、採購、行程…）
  | 'lowStock'     // 查庫存：低於安全存量
  | 'stock'        // 查庫存：一般
  | 'overBudget'   // 分類預算用了八成以上
  | 'external'     // 外部指令（#110）
  | 'unknown'      // 聽不懂
  | 'answer'       // 一般回答（生活資訊、開畫面）
  // 嚴肅情境：一律不出幽默句
  | 'error' | 'delete' | 'fraud' | 'security' | 'locked' | 'consent';

export const SERIOUS: readonly ReplySituation[] = ['error', 'delete', 'fraud', 'security', 'locked', 'consent'];
export const isSerious = (s: ReplySituation) => SERIOUS.includes(s);

/** 管家口吻句庫（{x}＝內容、{n}＝數量、{p}＝百分比、{您}＝稱呼） */
export const BUTLER_LINES: Partial<Record<ReplySituation, string[]>> = {
  pending: ['遵命。{x}，請{您}過目。', '小的備好了：{x}，確認了才記上。', '是。{x}，{您}看看對不對。'],
  lowStock: ['稟報，{x}只剩 {n}，要差人去買嗎？', '{x}剩 {n} 了，小的記著要補。'],
  stock: ['稟報，', '小的查了，'],
  overBudget: ['容小的提醒，{x}這個月已用了{p}。', '提醒{您}，{x}這個月已用了{p}。'],
  external: ['小的已備好{x}，請到來人過目後確認。'],
  unknown: ['小的愚鈍，{您}是要記帳還是查庫存？', '小的沒聽懂，再說一次？'],
  answer: ['是。', '遵命。'],
};

/** 一般語氣（管家語氣關閉時） */
export const PLAIN_LINES: Partial<Record<ReplySituation, string>> = {
  pending: '{x}，請確認。',
  lowStock: '{x}只剩 {n}。',
  stock: '',
  overBudget: '{x}這個月已用了{p}。',
  external: '來自其他 App 的指令：{x}，請確認。',
  unknown: '沒有聽懂。',
  answer: '',
};

/** 中文八成、九成；超過 100% 寫「超支」 */
export const percentText = (ratio: number): string => (ratio > 1 ? '超過預算' : ratio >= 0.95 ? '九成五以上' : `${['', '一', '兩', '三', '四', '五', '六', '七', '八', '九'][Math.floor(ratio * 10)] ?? '九'}成`);

/**
 * 回覆的開頭一句。嚴肅情境回傳 null（呼叫端不加開頭句）；關閉管家語氣時回傳一般語氣（可能是空字串）。
 */
export function butlerLine(p: PersonaSettings, situation: ReplySituation, vars: { x?: string; n?: string; p?: string } = {}, ctx: { last?: string | null; rand?: number } = {}): { line: string; text: string } | null {
  if (isSerious(situation)) return null;
  const fill = (s: string) => withAddress(s.replace(/\{x\}/g, vars.x ?? '').replace(/\{n\}/g, vars.n ?? '').replace(/\{p\}/g, vars.p ?? ''), p.address);
  if (!p.on) {
    const plain = PLAIN_LINES[situation] ?? '';
    return { line: plain, text: fill(plain) };
  }
  const pool = BUTLER_LINES[situation] ?? [];
  if (!pool.length) return null;
  const line = pickLine(pool, ctx.last ?? null, ctx.rand ?? Math.random());
  return { line, text: fill(line) };
}

/** 驗證使用者輸入的稱呼與口頭禪（本機設定） */
export function normalizePersona(p: Partial<PersonaSettings> | null | undefined): PersonaSettings {
  const address = typeof p?.address === 'string' && p.address.trim() ? p.address.trim().slice(0, PERSONA_LIMITS.address) : DEFAULT_PERSONA.address;
  const customGreetings = Array.isArray(p?.customGreetings) ? p!.customGreetings.filter((x): x is string => typeof x === 'string').map((x) => x.trim().slice(0, PERSONA_LIMITS.greeting)).filter(Boolean).slice(0, PERSONA_LIMITS.greetings) : [];
  return { on: p?.on !== false, address, customGreetings };
}
