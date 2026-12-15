import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToUtf8, utf8ToBytes } from '@noble/ciphers/utils.js';
import { gcm } from '@noble/ciphers/aes.js';
import { defaultRandom, fromBase64Url, toBase64Url, type RandomBytes } from './crypto';
import type { SyncConfig } from './invite';

/**
 * 裝置金鑰（X25519）：每台裝置一組，私鑰只在裝置上，公鑰放在成員資料裡。
 * 移除成員時，管理者產生新的家庭金鑰，分別「包裝」給其餘成員的每台裝置；
 * 被移除的人讀得到包裝，但沒有私鑰解不開。
 */
export interface DeviceKeyPair {
  privateKey: string;
  publicKey: string;
}

export function generateDeviceKeyPair(random: RandomBytes = defaultRandom): DeviceKeyPair {
  const priv = random(32);
  return { privateKey: toBase64Url(priv), publicKey: toBase64Url(x25519.getPublicKey(priv)) };
}

/** 換金鑰時給每台裝置的內容 */
export interface KeyGrant {
  epoch: number;
  key: string;
  /** 新的同步設定（例如中繼的新權杖） */
  sync: SyncConfig | null;
}

function wrapKey(myPriv: string, theirPub: string): Uint8Array {
  const shared = x25519.getSharedSecret(fromBase64Url(myPriv), fromBase64Url(theirPub));
  return hkdf(sha256, shared, utf8ToBytes('homeinv-keywrap-v1'), utf8ToBytes('grant'), 32);
}

export function wrapGrant(senderPriv: string, recipientPub: string, grant: KeyGrant, random: RandomBytes = defaultRandom): string {
  const nonce = random(12);
  const ct = gcm(wrapKey(senderPriv, recipientPub), nonce).encrypt(utf8ToBytes(JSON.stringify(grant)));
  const out = new Uint8Array(12 + ct.length);
  out.set(nonce, 0);
  out.set(ct, 12);
  return toBase64Url(out);
}

export function unwrapGrant(recipientPriv: string, senderPub: string, wrapped: string): KeyGrant {
  const b = fromBase64Url(wrapped);
  return JSON.parse(bytesToUtf8(gcm(wrapKey(recipientPriv, senderPub), b.slice(0, 12)).decrypt(b.slice(12)))) as KeyGrant;
}
