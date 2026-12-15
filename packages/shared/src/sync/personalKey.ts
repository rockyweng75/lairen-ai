import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToUtf8, utf8ToBytes } from '@noble/ciphers/utils.js';
import { gcm } from '@noble/ciphers/aes.js';
import { defaultRandom, fromBase64Url, toBase64Url, type RandomBytes } from './crypto';
import { ephemeralP256, p256SharedX } from './identity';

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

/** 封裝給某台裝置的個人帳金鑰（version 未設定＝#26 的配對轉交，版本 1） */
export interface PersonalKeyGrant {
  member: string;
  recipient: string;
  publicKey: string;
  sealed: string;
  version?: number;
  /** #59：收件裝置有硬體身分金鑰時另加 P-256 ECDH（'p256'）；沒有＝X25519 sealed box。兩種並存 */
  alg?: 'p256';
  /** alg＝p256：收件裝置的 P-256 金鑰協商公鑰 */
  agree?: string;
}

/** 舊裝置上待用的配對碼（只存在裝置） */
export interface PairingToken {
  token: string;
  expiresAt: string;
}

export const PAIRING_TTL_MS = 10 * 60 * 1000;

const INFO = utf8ToBytes('homeinv-personal-key-v1');
const INFO_P256 = utf8ToBytes('homeinv-personal-key-p256');

const aadOf = (householdId: string, member: string, recipient: string) => utf8ToBytes(`${householdId}|${member}|${recipient}`);

/**
 * sealed box：回傳 臨時公鑰(32)＋nonce(12)＋密文。
 * agree（#59）：收件裝置的 P-256 金鑰協商公鑰；有的話改成 臨時 X25519(32)＋臨時 P-256(65)＋nonce＋密文，
 * 金鑰＝HKDF(X25519 ‖ P-256)，收件端要安全晶片才算得出來。
 */
export function sealForDevice(recipientPub: string, plaintext: string, ctx: { householdId: string; member: string; recipient: string }, random: RandomBytes = defaultRandom, agree?: string): string {
  const eph = random(32);
  const ephPub = x25519.getPublicKey(eph);
  const rPub = fromBase64Url(recipientPub);
  const shared = x25519.getSharedSecret(eph, rPub);
  const ad = aadOf(ctx.householdId, ctx.member, ctx.recipient);
  if (agree) {
    const ephP = ephemeralP256(random);
    const rAgree = fromBase64Url(agree);
    const ikm = new Uint8Array(64);
    ikm.set(shared, 0);
    ikm.set(p256SharedX(ephP.priv, rAgree), 32);
    const salt = new Uint8Array(32 + 32 + 65 + 65);
    salt.set(ephPub, 0);
    salt.set(rPub, 32);
    salt.set(ephP.pub, 64);
    salt.set(rAgree, 129);
    const k = hkdf(sha256, ikm, salt, INFO_P256, 32);
    const nonce = random(12);
    const ct = gcm(k, nonce, utf8ToBytes(`p256|${bytesToUtf8(ad)}`)).encrypt(utf8ToBytes(plaintext));
    const out = new Uint8Array(32 + 65 + 12 + ct.length);
    out.set(ephPub, 0);
    out.set(ephP.pub, 32);
    out.set(nonce, 97);
    out.set(ct, 109);
    return toBase64Url(out);
  }
  const salt = new Uint8Array(64);
  salt.set(ephPub, 0);
  salt.set(rPub, 32);
  const k = hkdf(sha256, shared, salt, INFO, 32);
  const nonce = random(12);
  const ct = gcm(k, nonce, ad).encrypt(utf8ToBytes(plaintext));
  const out = new Uint8Array(32 + 12 + ct.length);
  out.set(ephPub, 0);
  out.set(nonce, 32);
  out.set(ct, 44);
  return toBase64Url(out);
}

/** p256 封裝的臨時 P-256 公鑰（收件端先交給安全晶片算 ECDH） */
export function personalP256Ephemerals(grants: PersonalKeyGrant[], deviceId: string): string[] {
  const out: string[] = [];
  for (const g of grants) {
    if (g.alg !== 'p256' || g.recipient !== deviceId) continue;
    try {
      const b = fromBase64Url(g.sealed);
      if (b.length >= 109 + 16) out.push(toBase64Url(b.slice(32, 97)));
    } catch {
      /* 格式錯誤 */
    }
  }
  return out;
}

/** p256＝安全晶片算好的共享秘密（臨時公鑰 → 32 bytes）；agree＝這台的金鑰協商公鑰 */
export function openForDevice(recipientPriv: string, sealed: string, ctx: { householdId: string; member: string; recipient: string }, p256?: { shared?: Record<string, Uint8Array>; agree?: string }): string {
  const b = fromBase64Url(sealed);
  const priv = fromBase64Url(recipientPriv);
  const rPub = x25519.getPublicKey(priv);
  const ad = aadOf(ctx.householdId, ctx.member, ctx.recipient);
  if (p256) {
    if (b.length < 109 + 16 || !p256.agree) throw new Error('密文長度不正確');
    const ephPub = b.slice(0, 32);
    const ephP = b.slice(32, 97);
    const s2 = p256.shared?.[toBase64Url(ephP)];
    if (!s2) throw new Error('需要這台裝置的安全晶片');
    const ikm = new Uint8Array(64);
    ikm.set(x25519.getSharedSecret(priv, ephPub), 0);
    ikm.set(s2, 32);
    const salt = new Uint8Array(32 + 32 + 65 + 65);
    salt.set(ephPub, 0);
    salt.set(rPub, 32);
    salt.set(ephP, 64);
    salt.set(fromBase64Url(p256.agree), 129);
    const k = hkdf(sha256, ikm, salt, INFO_P256, 32);
    return bytesToUtf8(gcm(k, b.slice(97, 109), utf8ToBytes(`p256|${bytesToUtf8(ad)}`)).decrypt(b.slice(109)));
  }
  if (b.length < 32 + 12 + 16) throw new Error('密文長度不正確');
  const ephPub = b.slice(0, 32);
  const shared = x25519.getSharedSecret(priv, ephPub);
  const salt = new Uint8Array(64);
  salt.set(ephPub, 0);
  salt.set(rPub, 32);
  const k = hkdf(sha256, shared, salt, INFO, 32);
  return bytesToUtf8(gcm(k, b.slice(32, 44), ad).decrypt(b.slice(44)));
}

/** 解開一筆個人帳金鑰封裝（依 alg）；agree 與封裝上的不一致時當作不是給這台的 */
const openGrant = (priv: string, g: PersonalKeyGrant, ctx: { householdId: string; member: string; recipient: string }, me: { agree?: string; p256?: Record<string, Uint8Array> }) => {
  if (g.alg === 'p256') {
    if (!me.agree || g.agree !== me.agree) throw new Error('不是給這把金鑰的封裝');
    return openForDevice(priv, g.sealed, ctx, { shared: me.p256, agree: me.agree });
  }
  if (g.alg != null) throw new Error('不支援的封裝版本');
  return openForDevice(priv, g.sealed, ctx);
};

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
  /** 有硬體身分金鑰的裝置（裝置 id → P-256 金鑰協商公鑰），#59 */
  agree?: Record<string, string>;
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
    const agree = input.agree?.[c.deviceId];
    out.push({ member: c.member, recipient: c.deviceId, publicKey: c.publicKey, sealed: sealForDevice(c.publicKey, input.personalKey, { householdId: input.householdId, member: c.member, recipient: c.deviceId }, input.random, agree), ...(agree ? { alg: 'p256' as const, agree } : {}) });
  }
  return { grants: out, used: [...used] };
}

/** 新裝置：找給自己的封裝並解開；沒有或解不開回傳 null */
export function receivePersonalKey(input: { householdId: string; member: string; deviceId: string; privateKey: string; grants: PersonalKeyGrant[]; agree?: string; p256?: Record<string, Uint8Array> }): string | null {
  for (const g of input.grants) {
    if (g.recipient !== input.deviceId || g.member !== input.member || (g.version ?? 1) > 1) continue;
    try {
      return openGrant(input.privateKey, g, { householdId: input.householdId, member: g.member, recipient: g.recipient }, input);
    } catch {
      /* 不是用我的公鑰封裝的 */
    }
  }
  return null;
}

// ── 移除裝置時輪換個人帳金鑰（#45）──────────────────────────
/**
 * 個人帳金鑰依版本保存（只在裝置的 household.<id>）：新帳目用最新版，舊帳目逐把嘗試解開。
 * 輪換只封裝給「證明持有目前版本」的本人裝置（家人寫不出證明）；
 * 封裝明文附上前一版金鑰的 HMAC，收件裝置驗證過才接受（家人塞不了假金鑰）。
 */
export interface PersonalKeyRing {
  version: number;
  keys: Record<number, string>;
}

/** 裝置持有目前個人帳金鑰的證明（id＝成員:裝置） */
export interface PersonalKeyProof {
  member: string;
  deviceId: string;
  publicKey: string;
  version: number;
  /** HMAC-SHA256(個人帳金鑰 vN, householdId|member|deviceId|publicKey|vN) */
  proof: string;
  /** 顯示用的裝置名稱（例：Android、網頁版） */
  name?: string;
}

/** 移除裝置紀錄（id＝裝置 id） */
export interface DeviceRevoke {
  member: string;
  deviceId: string;
  /** 由哪台裝置移除 */
  by: string;
  /** 輪換後的個人帳金鑰版本（移除成員時沒有） */
  version?: number;
  /** 被移除裝置的公鑰（#52：判斷它在被移除前寄的家庭金鑰封裝） */
  publicKey?: string;
  /** 從哪個家庭金鑰版本起排除（#52）；沒有換家庭金鑰時＝目前版本＋1 */
  epoch?: number;
  /** 移除時已收到這台到第幾號，之後的紀錄一律忽略（#52） */
  upToSeq?: number;
}

const keyBytes = (k: string) => fromBase64Url(k);
const hmacB64 = (key: string, msg: string) => toBase64Url(hmac(sha256, keyBytes(key), utf8ToBytes(msg)));

export function possessionProof(key: string, c: { householdId: string; member: string; deviceId: string; publicKey: string; version: number }): string {
  return hmacB64(key, `proof|${c.householdId}|${c.member}|${c.deviceId}|${c.publicKey}|v${c.version}`);
}

export function verifyPossession(householdId: string, ring: PersonalKeyRing, p: PersonalKeyProof): boolean {
  const key = ring.keys[p.version];
  return !!key && sameBytes(possessionProof(key, { householdId, member: p.member, deviceId: p.deviceId, publicKey: p.publicKey, version: p.version }), p.proof);
}

const rotateAuth = (prevKey: string, c: { householdId: string; member: string; recipient: string; version: number; key: string }) =>
  hmacB64(prevKey, `rotate|${c.householdId}|${c.member}|${c.recipient}|v${c.version}|${toBase64Url(sha256(utf8ToBytes(c.key)))}`);
/** 版本化封裝的收件人（放進 AAD，不同版本的封裝不能互換） */
const versioned = (recipient: string, version: number) => `${recipient}#v${version}`;

/**
 * 移除本人的某台裝置並產生新版個人帳金鑰：封裝給本人其餘、且證明持有目前版本的裝置。
 * devices＝成員資料上登記的裝置（裝置 id → 公鑰）；回傳字串表示不能移除。
 */
export function planPersonalKeyRotation(input: {
  householdId: string;
  member: string;
  myDeviceId: string;
  revoke: string;
  ring: PersonalKeyRing;
  devices: Record<string, string>;
  proofs: PersonalKeyProof[];
  /** 有硬體身分金鑰的裝置（裝置 id → P-256 金鑰協商公鑰），#59 */
  agree?: Record<string, string>;
  random?: RandomBytes;
}): { version: number; key: string; grants: PersonalKeyGrant[]; missing: string[] } | string {
  if (input.revoke === input.myDeviceId) return '不能移除目前這台裝置';
  if (!input.devices[input.revoke]) return '只能移除自己的裝置';
  const prev = input.ring.keys[input.ring.version];
  if (!prev) return '這台裝置沒有個人帳金鑰';
  const version = input.ring.version + 1;
  const key = toBase64Url((input.random ?? defaultRandom)(32));
  const grants: PersonalKeyGrant[] = [];
  const missing: string[] = [];
  for (const [deviceId, publicKey] of Object.entries(input.devices)) {
    if (deviceId === input.myDeviceId || deviceId === input.revoke) continue;
    const ok = input.proofs.some((p) => p.member === input.member && p.deviceId === deviceId && p.publicKey === publicKey && p.version === input.ring.version && verifyPossession(input.householdId, input.ring, p));
    if (!ok) { missing.push(deviceId); continue; }
    const auth = rotateAuth(prev, { householdId: input.householdId, member: input.member, recipient: deviceId, version, key });
    const agree = input.agree?.[deviceId];
    grants.push({ member: input.member, recipient: deviceId, publicKey, version, sealed: sealForDevice(publicKey, JSON.stringify({ key, version, auth }), { householdId: input.householdId, member: input.member, recipient: versioned(deviceId, version) }, input.random, agree), ...(agree ? { alg: 'p256' as const, agree } : {}) });
  }
  return { version, key, grants, missing };
}

/**
 * 收下給這台的新版金鑰：依版本由小到大，用前一版驗證 auth 才加入。
 * 沒有新版本時回傳原本的 ring（同一個物件）。
 */
export function receiveRotatedKeys(input: { householdId: string; member: string; deviceId: string; privateKey: string; grants: PersonalKeyGrant[]; ring: PersonalKeyRing; agree?: string; p256?: Record<string, Uint8Array> }): PersonalKeyRing {
  const mine = input.grants.filter((g) => g.version != null && g.version > 1 && g.recipient === input.deviceId && g.member === input.member && !input.ring.keys[g.version]).sort((a, b) => a.version! - b.version!);
  let ring = input.ring;
  for (const g of mine) {
    const prev = ring.keys[g.version! - 1];
    if (!prev || ring.keys[g.version!]) continue;
    try {
      const body = JSON.parse(openGrant(input.privateKey, g, { householdId: input.householdId, member: g.member, recipient: versioned(g.recipient, g.version!) }, input)) as { key: string; version: number; auth: string };
      if (body.version !== g.version || !sameBytes(rotateAuth(prev, { householdId: input.householdId, member: g.member, recipient: g.recipient, version: g.version!, key: body.key }), body.auth)) continue;
      ring = { version: Math.max(ring.version, g.version!), keys: { ...ring.keys, [g.version!]: body.key } };
    } catch {
      /* 不是給我的或被竄改 */
    }
  }
  return ring;
}
