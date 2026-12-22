import { gcm } from '@noble/ciphers/aes.js';
import { bytesToUtf8, utf8ToBytes } from '@noble/ciphers/utils.js';
import { trimTrailing } from '../trim';

/**
 * 家庭金鑰加密（AES-256-GCM，純 JS 實作，手機與網頁通用）。
 * 存到雲端資料夾或自架中繼的內容都是密文；保管空間的一方看不到資料。
 */

export type RandomBytes = (n: number) => Uint8Array;

export const defaultRandom: RandomBytes = (n) => {
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (!c?.getRandomValues) throw new Error('需要提供亂數來源');
  return c.getRandomValues(new Uint8Array(n));
};

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function toBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    if (i + 1 < bytes.length) out += B64[(n >> 6) & 63];
    if (i + 2 < bytes.length) out += B64[n & 63];
  }
  return out;
}

export function fromBase64Url(s: string): Uint8Array {
  const clean = trimTrailing(s, '=').replace(/\+/g, '-').replace(/\//g, '_');
  const out: number[] = [];
  let buf = 0;
  let bits = 0;
  for (const ch of clean) {
    const v = B64.indexOf(ch);
    if (v < 0) throw new Error('格式錯誤');
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 255);
    }
  }
  return new Uint8Array(out);
}

export function generateKey(random: RandomBytes = defaultRandom): string {
  return toBase64Url(random(32));
}

/** 加密位元組：回傳 nonce(12) + 密文 */
export function sealBytes(key: string, data: Uint8Array, random: RandomBytes = defaultRandom): Uint8Array {
  const nonce = random(12);
  const ct = gcm(fromBase64Url(key), nonce).encrypt(data);
  const out = new Uint8Array(nonce.length + ct.length);
  out.set(nonce, 0);
  out.set(ct, nonce.length);
  return out;
}

export function openBytes(key: string, sealed: Uint8Array): Uint8Array {
  if (sealed.length < 28) throw new Error('密文長度不正確');
  return gcm(fromBase64Url(key), sealed.slice(0, 12)).decrypt(sealed.slice(12));
}

export function sealJson(key: string, value: unknown, random: RandomBytes = defaultRandom): string {
  return toBase64Url(sealBytes(key, utf8ToBytes(JSON.stringify(value)), random));
}

export function openJson<T>(key: string, sealed: string): T {
  return JSON.parse(bytesToUtf8(openBytes(key, fromBase64Url(sealed)))) as T;
}
