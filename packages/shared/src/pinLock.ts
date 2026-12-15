import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

/**
 * App 內 PIN（#94）：模組上鎖在沒有生物辨識的裝置或小孩共用時使用。
 * - 4–6 位數字；只存 PBKDF2-SHA256 雜湊＋隨機鹽（存在加密區 `lock.pin`，不同步、不寫變更紀錄）
 * - 連續錯 5 次冷卻 30 秒；冷卻後每再錯一次，冷卻時間加倍（30 → 60 → 120 秒…，最多 30 分鐘）；答對歸零
 * 純函式，App 與測試共用；鹽由呼叫端產生（App 用 expo-crypto）。
 */
export const PIN_MIN = 4;
export const PIN_MAX = 6;
export const PIN_MAX_FAILS = 5;
export const PIN_COOLDOWN_MS = 30_000;
export const PIN_COOLDOWN_CAP_MS = 30 * 60_000;
/** PBKDF2 次數：手機（Hermes）上約 0.3 秒；存在紀錄裡，之後要調整不影響舊 PIN */
export const PIN_ITERATIONS = 20_000;

export interface PinRecord {
  v: 1;
  /** 16 bytes hex */
  salt: string;
  /** 32 bytes hex */
  hash: string;
  iter: number;
  /** 這一輪連續錯幾次（冷卻後歸零重算） */
  fails: number;
  /** 已經進入冷卻幾次（決定下次冷卻多久）；答對歸零 */
  lockouts: number;
  /** 冷卻到什麼時候（epoch ms）；0＝沒有冷卻 */
  coolUntil: number;
}

/** PIN 格式檢查；沒問題回傳 null */
export function pinProblem(pin: string, confirm?: string): string | null {
  if (!/^\d+$/.test(pin)) return '請輸入數字';
  if (pin.length < PIN_MIN || pin.length > PIN_MAX) return `請輸入 ${PIN_MIN}–${PIN_MAX} 位數字`;
  if (/^(\d)\1+$/.test(pin)) return '不要用同一個數字重複（例如 0000）';
  if (confirm !== undefined && confirm !== pin) return '兩次輸入的 PIN 不一樣';
  return null;
}

export async function hashPin(pin: string, saltHex: string, iter = PIN_ITERATIONS): Promise<string> {
  const out = await pbkdf2Async(sha256, utf8ToBytes(`lairen-pin|${pin}`), hexToBytes(saltHex), { c: iter, dkLen: 32 });
  return bytesToHex(out);
}

export async function makePinRecord(pin: string, saltHex: string, iter = PIN_ITERATIONS): Promise<PinRecord> {
  const problem = pinProblem(pin);
  if (problem) throw new Error(problem);
  if (!/^[0-9a-f]{32}$/.test(saltHex)) throw new Error('鹽的格式不正確');
  return { v: 1, salt: saltHex, hash: await hashPin(pin, saltHex, iter), iter, fails: 0, lockouts: 0, coolUntil: 0 };
}

export function normalizePinRecord(raw: unknown): PinRecord | null {
  const r = raw as Partial<PinRecord> | null | undefined;
  if (!r || typeof r !== 'object' || typeof r.salt !== 'string' || typeof r.hash !== 'string') return null;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : 0);
  return { v: 1, salt: r.salt, hash: r.hash, iter: n(r.iter) || PIN_ITERATIONS, fails: n(r.fails), lockouts: n(r.lockouts), coolUntil: n(r.coolUntil) };
}

/** 還要冷卻幾毫秒（0＝可以輸入） */
export const pinCooldownLeft = (r: PinRecord, now: number) => Math.max(0, r.coolUntil - now);

/** 第 n 次冷卻（從 0 起）多久 */
export const cooldownFor = (lockouts: number) => Math.min(PIN_COOLDOWN_CAP_MS, PIN_COOLDOWN_MS * 2 ** Math.min(lockouts, 20));

/** 輸入錯誤後的紀錄 */
export function afterPinFail(r: PinRecord, now: number): PinRecord {
  const fails = r.fails + 1;
  // 第一次冷卻要錯滿 5 次；冷卻過後每錯一次就再冷卻（加倍）
  if (fails >= PIN_MAX_FAILS || r.lockouts > 0) return { ...r, fails: 0, lockouts: r.lockouts + 1, coolUntil: now + cooldownFor(r.lockouts) };
  return { ...r, fails };
}

export const afterPinOk = (r: PinRecord): PinRecord => ({ ...r, fails: 0, lockouts: 0, coolUntil: 0 });

export type PinCheck =
  | { ok: true; record: PinRecord }
  | { ok: false; record: PinRecord; reason: 'cooldown' | 'wrong' | 'format'; waitMs: number; left: number };

/** 比對 PIN：冷卻中不比對（不算一次）；回傳更新後的紀錄（呼叫端寫回加密區） */
export async function checkPin(r: PinRecord, pin: string, now: number): Promise<PinCheck> {
  const wait = pinCooldownLeft(r, now);
  if (wait > 0) return { ok: false, record: r, reason: 'cooldown', waitMs: wait, left: 0 };
  if (!/^\d{4,6}$/.test(pin)) return { ok: false, record: r, reason: 'format', waitMs: 0, left: r.lockouts > 0 ? 1 : PIN_MAX_FAILS - r.fails };
  const h = await hashPin(pin, r.salt, r.iter);
  if (constantEq(h, r.hash)) return { ok: true, record: afterPinOk(r) };
  const next = afterPinFail(r, now);
  return { ok: false, record: next, reason: 'wrong', waitMs: pinCooldownLeft(next, now), left: next.coolUntil > now ? 0 : PIN_MAX_FAILS - next.fails };
}

function constantEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** 「請等 30 秒」「請等 2 分鐘」 */
export function cooldownText(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return s < 60 ? `請等 ${s} 秒再試` : `請等 ${Math.ceil(s / 60)} 分鐘再試`;
}

/** 輸入錯誤的提示 */
export function pinCheckText(c: Exclude<PinCheck, { ok: true }>): string {
  if (c.reason === 'cooldown' || c.waitMs > 0) return `錯太多次，${cooldownText(c.waitMs)}`;
  if (c.reason === 'format') return `請輸入 ${PIN_MIN}–${PIN_MAX} 位數字`;
  return `PIN 不正確，還可以再試 ${c.left} 次`;
}
