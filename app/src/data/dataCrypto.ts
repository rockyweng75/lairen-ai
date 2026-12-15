import { fromBase64Url, toBase64Url } from '@home/shared';
import { gcm } from '@noble/ciphers/aes.js';
import { bytesToUtf8, utf8ToBytes } from '@noble/ciphers/utils.js';
import type { Kv } from './kv';

/**
 * 本機資料加密（#56）：以資料加密金鑰（DEK，AES-256-GCM）加密存在手機 SQLite／瀏覽器的值。
 *
 * 格式：`enc1:<kid>:<base64url(nonce12 ‖ 密文＋tag16)>`
 * - kid：DEK 的隨機 id。DEK 不同（例如還原到新手機）→ 當作沒有資料，不讓 App 壞掉
 * - AAD：`d:<鍵名>`（一般資料）、`s:<鍵名>`（機密）、`o:<家庭>:<紀錄 id>`（變更紀錄），密文不能搬到別的鍵
 * - 讀取看前綴：有 `enc1:` 才解密，否則當明文 → 「加密／不加密」可以混在一起，切換可中斷重試
 */
export const SEALED_PREFIX = 'enc1:';
export const isSealed = (v: string) => v.startsWith(SEALED_PREFIX);

export interface Cipher {
  kid: string;
  seal(plain: Uint8Array, aad: Uint8Array): Promise<Uint8Array>;
  open(sealed: Uint8Array, aad: Uint8Array): Promise<Uint8Array>;
  /** 較弱的實作（網頁非安全來源退回純 JS、或金鑰只在記憶體） */
  weak?: string;
}

export type DataMode = 'encrypted' | 'plain';

/** 純 JS（@noble/ciphers）：手機版與測試用 */
export function nobleCipher(key: Uint8Array, kid: string, random: (n: number) => Uint8Array, weak?: string): Cipher {
  if (key.length !== 32) throw new Error('資料加密金鑰長度不正確');
  return {
    kid,
    weak,
    async seal(plain, aad) {
      const nonce = random(12);
      const ct = gcm(key, nonce, aad).encrypt(plain);
      const out = new Uint8Array(12 + ct.length);
      out.set(nonce, 0);
      out.set(ct, 12);
      return out;
    },
    async open(sealed, aad) {
      if (sealed.length < 28) throw new Error('密文長度不正確');
      return gcm(key, sealed.slice(0, 12), aad).decrypt(sealed.slice(12));
    },
  };
}

export async function sealString(c: Cipher, plain: string, aad: string): Promise<string> {
  return `${SEALED_PREFIX}${c.kid}:${toBase64Url(await c.seal(utf8ToBytes(plain), utf8ToBytes(aad)))}`;
}

/**
 * 解開：不是密文就原樣回傳（明文、舊資料）；金鑰不同或被竄改回 null（呼叫端當作沒有資料）
 */
export async function openString(c: Cipher, value: string, aad: string): Promise<string | null> {
  if (!isSealed(value)) return value;
  const rest = value.slice(SEALED_PREFIX.length);
  const i = rest.indexOf(':');
  if (i < 0 || rest.slice(0, i) !== c.kid) return null;
  try {
    return bytesToUtf8(await c.open(fromBase64Url(rest.slice(i + 1)), utf8ToBytes(aad)));
  } catch {
    return null;
  }
}

/** 加密的 kv：讀取自動解密（明文照讀），寫入依目前模式加密或不加密 */
export function makeSealedKv(raw: () => Promise<Kv>, opts: { cipher: () => Promise<Cipher>; mode: () => Promise<DataMode>; aad: (key: string) => string }): Kv {
  return {
    async get(k) {
      const v = await (await raw()).get(k);
      if (v === null || !isSealed(v)) return v;
      return openString(await opts.cipher(), v, opts.aad(k));
    },
    async set(k, v) {
      const kv = await raw();
      if (v === null) return kv.set(k, null);
      if ((await opts.mode()) === 'plain') return kv.set(k, v);
      return kv.set(k, await sealString(await opts.cipher(), v, opts.aad(k)));
    },
    async keys() {
      return (await (await raw()).keys?.()) ?? [];
    },
  };
}

export interface ConvertResult {
  converted: number;
  /** 解不開（金鑰不同或損壞）而保留原樣的筆數 */
  failed: number;
}

/**
 * 就地轉換成目標模式（加密 ↔ 不加密）：逐筆處理，每筆寫入都用 compare-and-swap，
 * 期間 App 寫入的新值不會被蓋掉；中斷後重跑即可（每筆自帶格式，已轉好的會跳過）。
 */
export async function convertKv(
  kv: Kv,
  cipher: Cipher,
  to: DataMode,
  opts: { aad: (key: string) => string; skip?: (key: string) => boolean; onProgress?: (done: number, total: number) => void },
): Promise<ConvertResult> {
  const keys = ((await kv.keys?.()) ?? []).filter((k) => !opts.skip?.(k));
  let converted = 0;
  let failed = 0;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const cur = await kv.get(k);
    if (cur !== null && isSealed(cur) !== (to === 'encrypted')) {
      let next: string | null;
      if (to === 'encrypted') next = await sealString(cipher, cur, opts.aad(k));
      else next = await openString(cipher, cur, opts.aad(k));
      if (next === null) failed++;
      else if (kv.cas ? await kv.cas(k, cur, next) : (await kv.get(k)) === cur && (await kv.set(k, next), true)) converted++;
    }
    opts.onProgress?.(i + 1, keys.length);
  }
  return { converted, failed };
}
