import { p256 } from '@noble/curves/nist.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/ciphers/utils.js';
import { defaultRandom, fromBase64Url, toBase64Url, type RandomBytes } from './crypto';

/**
 * 裝置身分金鑰（#59「最高」等級）：P-256，一組簽章（ECDSA）、一組金鑰協商（ECDH）。
 * - 最高等級：在 Android Keystore 安全晶片內產生與運算（StrongBox 優先），私鑰永不離開晶片；JS 只拿到公鑰與運算結果
 * - 其他等級（之後的裝置簽章）：軟體金鑰（@noble/curves），私鑰存加密區
 *
 * 身分紀錄（deviceIdentity，id＝裝置 id）綁定成員資料上的 X25519 裝置公鑰，並以簽章金鑰自簽（證明持有私鑰）。
 * 紀錄只有公鑰、簽章與（選用）硬體證明憑證鏈；私鑰與金鑰協商結果不寫進紀錄。
 * 變更紀錄沒有伺服器把關，任何持有家庭金鑰的人都能寫一筆假的身分：
 * 假身分頂多讓封裝給那台的 v3 解不開（對方沒有那台的 X25519 私鑰也解不開），不會外洩金鑰；
 * 「新裝置需要硬體證明」家庭規則（#59）另外以 Key Attestation 驗證身分金鑰在安全晶片內。
 */
export interface DeviceIdentity {
  member: string;
  deviceId: string;
  /** 綁定的 X25519 裝置公鑰（成員資料 devices[deviceId]） */
  devicePub: string;
  /** ECDSA P-256 公鑰（未壓縮 65 bytes，base64url） */
  sign: string;
  /** ECDH P-256 公鑰（未壓縮 65 bytes，base64url） */
  agree: string;
  /** 自報：私鑰在安全晶片內（沒有硬體證明時只是自報） */
  hw: boolean;
  /** 自報：StrongBox（獨立安全晶片） */
  strongBox?: boolean;
  /** Android Key Attestation 憑證鏈（DER base64url，葉 → 根）；只有硬體金鑰有 */
  attest?: { sign: string[]; agree: string[] };
  at: string;
  /** ECDSA(sign) over identityMessage */
  sig: string;
}

/** 運算介面：最高等級由原生模組（安全晶片）實作；測試與軟體金鑰用 softwareIdentity */
export interface IdentitySigner {
  sign: string;
  agree: string;
  hw: boolean;
  /** 簽 SHA-256(msg)，回傳 64 bytes r‖s */
  signBytes(msg: Uint8Array): Promise<Uint8Array>;
  /** 與對方 P-256 公鑰做 ECDH，回傳 32 bytes 共享秘密（x 座標） */
  ecdh(peerPub: Uint8Array): Promise<Uint8Array>;
}

export interface SoftwareIdentityKeys {
  signPriv: string;
  agreePriv: string;
  sign: string;
  agree: string;
}

function randomScalar(random: RandomBytes): Uint8Array {
  for (let i = 0; i < 16; i++) {
    const k = random(32);
    if (p256.utils.isValidSecretKey(k)) return k;
  }
  throw new Error('無法產生金鑰');
}

export const p256PublicKey = (priv: Uint8Array) => p256.getPublicKey(priv, false);
/** ECDH 共享秘密：x 座標 32 bytes（與 Android KeyAgreement "ECDH" 相同） */
export const p256SharedX = (priv: Uint8Array, pub: Uint8Array) => p256.getSharedSecret(priv, pub, true).slice(1);

export function generateSoftwareIdentity(random: RandomBytes = defaultRandom): SoftwareIdentityKeys {
  const s = randomScalar(random);
  const a = randomScalar(random);
  return { signPriv: toBase64Url(s), agreePriv: toBase64Url(a), sign: toBase64Url(p256PublicKey(s)), agree: toBase64Url(p256PublicKey(a)) };
}

export function softwareSigner(k: SoftwareIdentityKeys): IdentitySigner {
  return {
    sign: k.sign,
    agree: k.agree,
    hw: false,
    signBytes: async (msg) => p256.sign(sha256(msg), fromBase64Url(k.signPriv), { prehash: false, lowS: false }),
    ecdh: async (peer) => p256SharedX(fromBase64Url(k.agreePriv), peer),
  };
}

/** DER（Android Signature SHA256withECDSA 的輸出）→ 64 bytes r‖s */
export function derToCompact(der: Uint8Array): Uint8Array {
  return p256.Signature.fromBytes(der, 'der').toBytes('compact');
}

/** 驗證 ECDSA P-256 簽章（接受 high-S：安全晶片不一定產生 low-S） */
export function verifyP256(pub: string | Uint8Array, msg: Uint8Array, sig: string | Uint8Array): boolean {
  try {
    const s = typeof sig === 'string' ? fromBase64Url(sig) : sig;
    const k = typeof pub === 'string' ? fromBase64Url(pub) : pub;
    if (s.length !== 64 || k.length !== 65) return false;
    return p256.verify(s, sha256(msg), k, { prehash: false, lowS: false });
  } catch {
    return false;
  }
}

export const isP256Pub = (s: unknown): s is string => {
  if (typeof s !== 'string') return false;
  try {
    const b = fromBase64Url(s);
    if (b.length !== 65 || b[0] !== 4) return false;
    p256.Point.fromBytes(b).assertValidity();
    return true;
  } catch {
    return false;
  }
};

export const identityMessage = (householdId: string, r: Omit<DeviceIdentity, 'sig' | 'attest' | 'strongBox'>) =>
  utf8ToBytes(`identity|v1|${householdId}|${r.member}|${r.deviceId}|${r.devicePub}|${r.sign}|${r.agree}|${r.hw ? 1 : 0}|${r.at}`);

/** Key Attestation 的 challenge：綁家庭、裝置與 X25519 公鑰（換一台裝置或另一個家庭用不了同一份證明） */
export const attestationChallenge = (householdId: string, deviceId: string, devicePub: string) => sha256(utf8ToBytes(`attest|v1|${householdId}|${deviceId}|${devicePub}`));

export async function signIdentity(
  householdId: string,
  signer: IdentitySigner,
  r: { member: string; deviceId: string; devicePub: string; strongBox?: boolean; attest?: DeviceIdentity['attest'] },
  now: Date = new Date(),
): Promise<DeviceIdentity> {
  const base = { member: r.member, deviceId: r.deviceId, devicePub: r.devicePub, sign: signer.sign, agree: signer.agree, hw: signer.hw, at: now.toISOString() };
  const sig = toBase64Url(await signer.signBytes(identityMessage(householdId, base)));
  return { ...base, ...(r.strongBox ? { strongBox: true } : {}), ...(r.attest ? { attest: r.attest } : {}), sig };
}

/**
 * 身分紀錄是否可用：公鑰格式正確、自簽有效、綁定的 X25519 公鑰與成員資料一致（換過裝置金鑰的舊身分不再使用）。
 * members＝成員資料（含 devices 對照）。
 */
export function verifyIdentity(householdId: string, r: DeviceIdentity, members: Array<{ id: string; isDeleted?: boolean; devices?: Record<string, string> }>): boolean {
  if (!r || typeof r !== 'object' || !isP256Pub(r.sign) || !isP256Pub(r.agree)) return false;
  const owner = members.find((m) => m.id === r.member);
  if (!owner || owner.isDeleted || owner.devices?.[r.deviceId] !== r.devicePub) return false;
  return verifyP256(r.sign, identityMessage(householdId, r), r.sig);
}

/** 可用的身分：裝置 id → 身分紀錄（同一台多筆以 at 最新者為準） */
export function identityMap(householdId: string, rows: DeviceIdentity[], members: Array<{ id: string; isDeleted?: boolean; devices?: Record<string, string> }>): Record<string, DeviceIdentity> {
  const out: Record<string, DeviceIdentity> = {};
  for (const r of rows) {
    if (!verifyIdentity(householdId, r, members)) continue;
    const cur = out[r.deviceId];
    if (!cur || cur.at < r.at) out[r.deviceId] = r;
  }
  return out;
}

/** 封裝時用：只有硬體身分用 v3（軟體身分不增加保護，維持 v2 與舊版相容） */
export function hardwareAgreeKeys(ids: Record<string, DeviceIdentity>): Record<string, string> {
  return Object.fromEntries(Object.values(ids).filter((r) => r.hw).map((r) => [r.deviceId, r.agree]));
}

/** 產生 P-256 臨時金鑰（v3 封裝用；寄件端不需要安全晶片） */
export function ephemeralP256(random: RandomBytes = defaultRandom): { priv: Uint8Array; pub: Uint8Array } {
  const priv = randomScalar(random);
  return { priv, pub: p256PublicKey(priv) };
}

/**
 * 收件端：v3 封裝需要安全晶片做 ECDH。先列出要算的臨時公鑰，交給原生模組算完，
 * 再把結果（臨時公鑰 → 共享秘密）傳給同步的解封裝函式。
 */
export async function precomputeP256(ephs: string[], signer: Pick<IdentitySigner, 'ecdh'>): Promise<Record<string, Uint8Array>> {
  const out: Record<string, Uint8Array> = {};
  for (const e of [...new Set(ephs)]) {
    try {
      out[e] = await signer.ecdh(fromBase64Url(e));
    } catch {
      /* 格式錯誤或晶片拒絕：當作解不開 */
    }
  }
  return out;
}
