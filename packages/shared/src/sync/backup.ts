import { gcm } from '@noble/ciphers/aes.js';
import { bytesToUtf8, utf8ToBytes } from '@noble/ciphers/utils.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { defaultRandom, fromBase64Url, toBase64Url, type RandomBytes } from './crypto';
import type { SyncConfig } from './invite';

/**
 * 加密匯出家庭金鑰（#56）：換手機時用。Android 備份已關閉，本機資料也綁在這台手機的 Keystore，
 * 所以改由使用者自訂通關密語加密一份「家庭金鑰備份碼」（檔案文字或 QR Code），新手機匯入後以同一位成員加入。
 *
 * 格式：`homeinvbak1:` + base64url(JSON 信封)
 *   信封 { v:1, kdf:{ name:'scrypt', N, r, p, salt }, nonce, ct }
 *   金鑰＝scrypt(NFKC(通關密語), salt, N, r, p, 32 bytes)；AES-256-GCM，AAD＝`homeinvbak1|scrypt|N|r|p|salt`
 * 不含裝置私鑰（新手機產生自己的）。
 *
 * 內容版本（#112）：v2 加上擁有者勾選的 extras（自備金鑰 `ai.online`、`life.keys`；親友圈 `circles`）。
 * App 內 PIN、App 鎖與模組上鎖設定一律不放（換手機重設即可）。v1 照常還原（extras 視為沒有）。
 */
export const BACKUP_VERSION = 2;

/** 擁有者可勾選放入備份的項目 */
export type BackupPart = 'byok' | 'circles';
export const BACKUP_PART_LABEL: Record<BackupPart, string> = { byok: '自備金鑰（線上模型、生活資訊）', circles: '親友圈（圈金鑰與各家的讀取方式）' };
export const BACKUP_PARTS: readonly BackupPart[] = ['byok', 'circles'];

/** 加密區原樣保存的內容（App 端的型別，shared 不解讀） */
export interface HouseholdBackupExtras {
  /** 線上模型設定與金鑰（ai.online） */
  online?: unknown;
  /** 生活資訊金鑰（life.keys） */
  lifeKeys?: unknown;
  /** 這個家庭的親友圈（circles 中 householdId 相同者） */
  circles?: unknown[];
}

export interface HouseholdBackup {
  v: 1 | 2;
  householdId: string;
  name: string;
  /** 匯入後沿用的成員 */
  memberId: string;
  /** 目前家庭金鑰與版本、所有版本 */
  key: string;
  epoch: number;
  keys: Record<number, string>;
  sync: SyncConfig | null;
  /** 個人帳金鑰環（#45） */
  personal?: { version: number; keys: Record<number, string> };
  /** 原本裝置自己的個人帳金鑰（收到轉交前記的個人帳） */
  ownPersonalKey?: string;
  createdAt: string;
  /** v2：擁有者勾選要放入的項目（沒勾的還原後提示重新設定） */
  included?: BackupPart[];
  /** v2：勾選項目的內容 */
  extras?: HouseholdBackupExtras;
}

/** 還原後需要重新設定的項目（畫面提示用） */
export function restoreGaps(b: Pick<HouseholdBackup, 'v' | 'included' | 'extras'>): string[] {
  const inc = new Set(b.v >= 2 ? b.included ?? [] : []);
  const gaps: string[] = [];
  if (!inc.has('byok')) gaps.push('自備金鑰（線上模型、生活資訊）');
  if (!inc.has('circles')) gaps.push('親友圈（請重新請親友邀請）');
  gaps.push('App 鎖、模組上鎖與 App 內 PIN（如果有使用）');
  gaps.push('分享給家人的金鑰（如果有分享，請在新手機重新開啟）');
  return gaps;
}

export interface ScryptParams {
  name: 'scrypt';
  N: number;
  r: number;
  p: number;
}

/** OWASP 建議組合之一（記憶體約 32 MB，手機 JS 引擎可承受）；參數存在備份裡，之後可提高 */
export const BACKUP_KDF: ScryptParams = { name: 'scrypt', N: 2 ** 15, r: 8, p: 3 };
/** 解密時接受的上限：避免竄改過的備份碼要求極大的記憶體或時間 */
const MAX = { N: 2 ** 20, r: 16, p: 16, mem: 256 * 1024 * 1024 };

export const BACKUP_PREFIX = 'homeinvbak1:';
export const MIN_PASSPHRASE = 10;

interface Envelope {
  v: 1;
  kdf: ScryptParams & { salt: string };
  nonce: string;
  ct: string;
}

export const isBackupCode = (text: string) => text.trim().startsWith(BACKUP_PREFIX);

/** 通關密語檢查：回傳問題說明，沒問題回 null */
export function passphraseProblem(p: string, confirm?: string): string | null {
  const s = p.normalize('NFKC');
  if ([...s].length < MIN_PASSPHRASE) return `通關密語至少 ${MIN_PASSPHRASE} 個字`;
  if (new Set(s).size < 4) return '通關密語太單調，請混合不同的字';
  if (confirm !== undefined && confirm.normalize('NFKC') !== s) return '兩次輸入的通關密語不一樣';
  return null;
}

const aad = (k: Envelope['kdf']) => utf8ToBytes(`homeinvbak1|${k.name}|${k.N}|${k.r}|${k.p}|${k.salt}`);

async function derive(passphrase: string, k: Envelope['kdf']): Promise<Uint8Array> {
  return scryptAsync(utf8ToBytes(passphrase.normalize('NFKC')), fromBase64Url(k.salt), { N: k.N, r: k.r, p: k.p, dkLen: 32, maxmem: MAX.mem });
}

export async function encryptBackup(b: HouseholdBackup, passphrase: string, opts: { random?: RandomBytes; kdf?: ScryptParams } = {}): Promise<string> {
  const problem = passphraseProblem(passphrase);
  if (problem) throw new Error(problem);
  const random = opts.random ?? defaultRandom;
  const kdf = { ...(opts.kdf ?? BACKUP_KDF), salt: toBase64Url(random(16)) };
  const key = await derive(passphrase, kdf);
  const nonce = random(12);
  const ct = gcm(key, nonce, aad(kdf)).encrypt(utf8ToBytes(JSON.stringify(b)));
  key.fill(0);
  const env: Envelope = { v: 1, kdf, nonce: toBase64Url(nonce), ct: toBase64Url(ct) };
  return BACKUP_PREFIX + toBase64Url(utf8ToBytes(JSON.stringify(env)));
}

function parseEnvelope(text: string): Envelope {
  const s = text.trim();
  if (!s.startsWith(BACKUP_PREFIX)) throw new Error('不是家庭金鑰備份碼');
  let env: Envelope;
  try {
    env = JSON.parse(bytesToUtf8(fromBase64Url(s.slice(BACKUP_PREFIX.length).split(/[\s"'<>]/)[0]))) as Envelope;
  } catch {
    throw new Error('備份碼格式不正確，請重新掃描或貼上');
  }
  const k = env?.kdf;
  const pow2 = (n: number) => Number.isInteger(n) && n > 1 && (n & (n - 1)) === 0;
  if (env?.v !== 1 || !k || k.name !== 'scrypt' || typeof k.salt !== 'string' || typeof env.nonce !== 'string' || typeof env.ct !== 'string') throw new Error('備份碼格式不正確，請重新掃描或貼上');
  if (!pow2(k.N) || !Number.isInteger(k.r) || !Number.isInteger(k.p) || k.r < 1 || k.p < 1 || k.N > MAX.N || k.r > MAX.r || k.p > MAX.p || 128 * k.N * k.r > MAX.mem) throw new Error('備份碼的加密參數不受支援');
  return env;
}

/** 解開備份碼；通關密語錯誤或內容被竄改都回「通關密語不正確」 */
export async function decryptBackup(text: string, passphrase: string): Promise<HouseholdBackup> {
  const env = parseEnvelope(text);
  const key = await derive(passphrase, env.kdf);
  let b: HouseholdBackup;
  try {
    b = JSON.parse(bytesToUtf8(gcm(key, fromBase64Url(env.nonce), aad(env.kdf)).decrypt(fromBase64Url(env.ct)))) as HouseholdBackup;
  } catch {
    throw new Error('通關密語不正確，或備份碼已損壞');
  } finally {
    key.fill(0);
  }
  if (typeof b?.v === 'number' && b.v > BACKUP_VERSION) throw new Error('這個備份碼是較新版本的 App 產生的，請先更新 App');
  if ((b?.v !== 1 && b?.v !== 2) || !b.householdId || !b.memberId || !b.key || !Number.isInteger(b.epoch)) throw new Error('備份碼內容不完整');
  const keys = { ...(b.keys ?? {}), [b.epoch]: b.key };
  // v1 沒有 extras；v2 只留認得的勾選項目
  if (b.v === 1) {
    const { included: _i, extras: _e, ...v1 } = b;
    return { ...v1, keys };
  }
  const included = (Array.isArray(b.included) ? b.included : []).filter((x): x is BackupPart => (BACKUP_PARTS as readonly string[]).includes(x));
  const ex = b.extras && typeof b.extras === 'object' ? b.extras : {};
  const extras: HouseholdBackupExtras = {
    ...(included.includes('byok') && ex.online !== undefined ? { online: ex.online } : {}),
    ...(included.includes('byok') && ex.lifeKeys !== undefined ? { lifeKeys: ex.lifeKeys } : {}),
    ...(included.includes('circles') && Array.isArray(ex.circles) ? { circles: ex.circles } : {}),
  };
  return { ...b, keys, included, extras };
}
