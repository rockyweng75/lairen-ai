import { x25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToUtf8, utf8ToBytes } from '@noble/ciphers/utils';
import { gcm } from '@noble/ciphers/aes';
import { defaultRandom, fromBase64Url, toBase64Url, type RandomBytes } from './crypto';

/**
 * 個人帳金鑰轉交給本人的其他裝置（#26）。
 *
 * 變更紀錄沒有簽章，家人也能寫紀錄，所以「同一成員出現新公鑰」不足以信任。
 * 新裝置必須出示舊裝置在 QR 上給的一次性配對碼的證明（HMAC），舊裝置驗證通過才封裝。
 * - 配對碼只存在舊裝置與 QR，不寫進紀錄
 * - 封裝用 sealed box（臨時 X25519 ＋ HKDF ＋ AES-256-GCM），只有收件裝置的私鑰解得開
 * - 紀錄裡只有收件裝置 id、公鑰與密文
 */

/** 新裝置登記（以 deviceId 為紀錄 id，避免多台裝置互相覆蓋） */
export interface DeviceClaim {
  member: string;
  deviceId: string;
  publicKey: string;
  /** HMAC-SHA256(配對碼, householdId|member|deviceId|publicKey) */
  proof: string;
}

/** 封裝給某台裝置的個人帳金鑰 */
export interface PersonalKeyGrant {
  member: string;
  recipient: string;
  publicKey: string;
  sealed: string;
}

/** 舊裝置上待用的配對碼（只存在裝置） */
export interface PairingToken {
  token: string;
  expiresAt: string;
}

export const PAIRING_TTL_MS = 10 * 60 * 1000;

const INFO = utf8ToBytes('homeinv-personal-key-v1');

const aadOf = (householdId: string, member: string, recipient: string) => utf8ToBytes(`${householdId}|${member}|${recipient}`);

/** sealed box：回傳 臨時公鑰(32)＋nonce(12)＋密文 */
export function sealForDevice(recipientPub: string, plaintext: string, ctx: { householdId: string; member: string; recipient: string }, random: RandomBytes = defaultRandom): string {
  const eph = random(32);
  const ephPub = x25519.getPublicKey(eph);
  const rPub = fromBase64Url(recipientPub);
  const shared = x25519.getSharedSecret(eph, rPub);
  const salt = new Uint8Array(64);
  salt.set(ephPub, 0);
  salt.set(rPub, 32);
  const k = hkdf(sha256, shared, salt, INFO, 32);
  const nonce = random(12);
  const ct = gcm(k, nonce, aadOf(ctx.householdId, ctx.member, ctx.recipient)).encrypt(utf8ToBytes(plaintext));
  const out = new Uint8Array(32 + 12 + ct.length);
  out.set(ephPub, 0);
  out.set(nonce, 32);
  out.set(ct, 44);
  return toBase64Url(out);
}

export function openForDevice(recipientPriv: string, sealed: string, ctx: { householdId: string; member: string; recipient: string }): string {
  const b = fromBase64Url(sealed);
  if (b.length < 32 + 12 + 16) throw new Error('密文長度不正確');
  const ephPub = b.slice(0, 32);
  const priv = fromBase64Url(recipientPriv);
  const rPub = x25519.getPublicKey(priv);
  const shared = x25519.getSharedSecret(priv, ephPub);
  const salt = new Uint8Array(64);
  salt.set(ephPub, 0);
  salt.set(rPub, 32);
  const k = hkdf(sha256, shared, salt, INFO, 32);
  return bytesToUtf8(gcm(k, b.slice(32, 44), aadOf(ctx.householdId, ctx.member, ctx.recipient)).decrypt(b.slice(44)));
}

export function generatePairingToken(now: number, random: RandomBytes = defaultRandom): PairingToken {
  return { token: toBase64Url(random(32)), expiresAt: new Date(now + PAIRING_TTL_MS).toISOString() };
}

export function pairingProof(token: string, c: { householdId: string; member: string; deviceId: string; publicKey: string }): string {
  return toBase64Url(hmac(sha256, fromBase64Url(token), utf8ToBytes(`${c.householdId}|${c.member}|${c.deviceId}|${c.publicKey}`)));
}

function sameBytes(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** 找出通過驗證的配對碼；沒有就回傳 null */
export function verifyClaim(householdId: string, claim: DeviceClaim, tokens: PairingToken[], now: number): PairingToken | null {
  for (const t of tokens) {
    if (Date.parse(t.expiresAt) <= now) continue;
    if (sameBytes(pairingProof(t.token, { householdId, member: claim.member, deviceId: claim.deviceId, publicKey: claim.publicKey }), claim.proof)) return t;
  }
  return null;
}

/**
 * 擁有個人帳金鑰的裝置：為同一成員、通過配對碼驗證、還沒封裝過的新裝置產生封裝。
 * 回傳要寫的封裝與用掉的配對碼（呼叫端從裝置上刪除）。
 */
export function planPersonalKeyGrants(input: {
  householdId: string;
  member: string;
  myDeviceId: string;
  personalKey: string;
  claims: DeviceClaim[];
  grants: PersonalKeyGrant[];
  tokens: PairingToken[];
  now: number;
  random?: RandomBytes;
}): { grants: PersonalKeyGrant[]; used: string[] } {
  const out: PersonalKeyGrant[] = [];
  const used = new Set<string>();
  for (const c of input.claims) {
    if (c.member !== input.member || c.deviceId === input.myDeviceId) continue;
    if (input.grants.some((g) => g.recipient === c.deviceId && g.publicKey === c.publicKey)) continue;
    const t = verifyClaim(input.householdId, c, input.tokens.filter((x) => !used.has(x.token)), input.now);
    if (!t) continue;
    used.add(t.token);
    out.push({ member: c.member, recipient: c.deviceId, publicKey: c.publicKey, sealed: sealForDevice(c.publicKey, input.personalKey, { householdId: input.householdId, member: c.member, recipient: c.deviceId }, input.random) });
  }
  return { grants: out, used: [...used] };
}

/** 新裝置：找給自己的封裝並解開；沒有或解不開回傳 null */
export function receivePersonalKey(input: { householdId: string; member: string; deviceId: string; privateKey: string; grants: PersonalKeyGrant[] }): string | null {
  for (const g of input.grants) {
    if (g.recipient !== input.deviceId || g.member !== input.member) continue;
    try {
      return openForDevice(input.privateKey, g.sealed, { householdId: input.householdId, member: g.member, recipient: g.recipient });
    } catch {
      /* 不是用我的公鑰封裝的 */
    }
  }
  return null;
}
