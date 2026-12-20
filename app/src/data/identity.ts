import { attestationChallenge, derToCompact, fromBase64Url, generateSoftwareIdentity, signIdentity, softwareSigner, toBase64Url, type DeviceIdentity, type IdentitySigner, type SoftwareIdentityKeys } from '@home/shared';
import { deviceIdentityNative } from '../../modules/expo-device-identity/src';
import { secure } from './secure';

/**
 * 裝置身分金鑰（#59）：最高等級在安全晶片內（原生模組 expo-device-identity），
 * 其他用途的軟體金鑰（之後的同步請求簽章）私鑰存加密區。加密區 `device.identity` 只存：
 * - 硬體：別名、公鑰、是否 StrongBox（私鑰在晶片內）
 * - 軟體：P-256 私鑰與公鑰
 * 原生介面可注入（setIdentityBackend），邏輯在雲端用單元測試驗證；真正的晶片需實機。
 */
export const DEVICE_IDENTITY = 'device.identity';
export const IDENTITY_ALIAS = 'lairen.identity';

export type StoredIdentity =
  | { v: 1; kind: 'hardware'; alias: string; sign: string; agree: string; strongBox: boolean }
  | ({ v: 1; kind: 'software' } & SoftwareIdentityKeys);

export interface IdentitySupport {
  supported: boolean;
  strongBox: boolean;
  reason: string | null;
}

/** 安全晶片介面（原生模組或測試替身） */
export interface IdentityBackend {
  support(): IdentitySupport;
  generate(alias: string, challenge: Uint8Array): Promise<{ sign: string; agree: string; signChain: string[]; agreeChain: string[]; strongBox: boolean }>;
  has(alias: string): boolean;
  /** 回傳 DER 簽章 */
  sign(alias: string, data: Uint8Array): Promise<Uint8Array>;
  ecdh(alias: string, peer: Uint8Array): Promise<Uint8Array>;
  remove(alias: string): void;
}

const nativeBackend: IdentityBackend | null = deviceIdentityNative
  ? {
      support: () => deviceIdentityNative!.support(),
      generate: (alias, challenge) => deviceIdentityNative!.generate(alias, toBase64Url(challenge)),
      has: (alias) => deviceIdentityNative!.has(alias),
      sign: async (alias, data) => fromBase64Url(await deviceIdentityNative!.sign(alias, toBase64Url(data))),
      ecdh: async (alias, peer) => fromBase64Url(await deviceIdentityNative!.ecdh(alias, toBase64Url(peer))),
      remove: (alias) => deviceIdentityNative!.remove(alias),
    }
  : null;

let backend: IdentityBackend | null = nativeBackend;
let cached: Promise<IdentitySigner | null> | null = null;

/** 測試用：換成替身（null＝沒有原生模組） */
export function setIdentityBackend(b: IdentityBackend | null) {
  backend = b;
  cached = null;
}

export function identitySupport(): IdentitySupport {
  if (!backend) return { supported: false, strongBox: false, reason: '這個版本沒有安全晶片模組（網頁版或需要更新 App）' };
  try {
    return backend.support();
  } catch {
    return { supported: false, strongBox: false, reason: '無法使用手機的金鑰庫' };
  }
}

function signerOf(s: StoredIdentity): IdentitySigner | null {
  if (s.kind === 'software') return softwareSigner(s);
  const b = backend;
  if (!b || !b.has(s.alias)) return null;
  return {
    sign: s.sign,
    agree: s.agree,
    hw: true,
    signBytes: async (msg) => derToCompact(await b.sign(s.alias, msg)),
    ecdh: (peer) => b.ecdh(s.alias, peer),
  };
}

export const readStoredIdentity = () => secure.read<StoredIdentity>(DEVICE_IDENTITY).catch(() => null);

/** 這台的身分金鑰（沒有、或晶片內的金鑰不見了＝null） */
export function loadIdentitySigner(): Promise<IdentitySigner | null> {
  return (cached ??= readStoredIdentity().then((s) => (s ? signerOf(s) : null), () => null));
}

/** 硬體身分是否還在（重設手機、清除資料後安全晶片內的金鑰會不見） */
export async function hardwareIdentityLost(): Promise<boolean> {
  const s = await readStoredIdentity();
  return s?.kind === 'hardware' && !(backend?.has(s.alias) ?? false);
}

/**
 * 在安全晶片內產生身分金鑰並簽好身分紀錄（含 Key Attestation 憑證鏈，challenge 綁家庭、裝置與 X25519 公鑰）。
 * 寫入加密區並讀回確認後才回傳；失敗時刪掉剛產生的金鑰。
 */
export async function createHardwareIdentity(ctx: { householdId: string; member: string; deviceId: string; devicePub: string }, now = new Date(), endorse?: (old: IdentitySigner, newSignPub: string) => Promise<void>): Promise<DeviceIdentity> {
  const b = backend;
  const sup = identitySupport();
  if (!b || !sup.supported) throw new Error(sup.reason ?? '這支手機不能使用「最高」');
  const old = await loadIdentitySigner();
  const keys = await b.generate(IDENTITY_ALIAS, attestationChallenge(ctx.householdId, ctx.deviceId, ctx.devicePub));
  try {
    // 舊金鑰（軟體）先替新金鑰在中繼背書（只接受簽章的家庭不用再等家人核准）；失敗不影響
    if (old && endorse) await endorse(old, keys.sign).catch(() => undefined);
    const stored: StoredIdentity = { v: 1, kind: 'hardware', alias: IDENTITY_ALIAS, sign: keys.sign, agree: keys.agree, strongBox: keys.strongBox };
    await secure.write(DEVICE_IDENTITY, stored);
    const back = await secure.read<StoredIdentity>(DEVICE_IDENTITY);
    if (JSON.stringify(back) !== JSON.stringify(stored)) throw new Error('身分金鑰寫入加密區失敗');
    cached = null;
    const signer = signerOf(stored);
    if (!signer) throw new Error('找不到身分金鑰');
    return await signIdentity(ctx.householdId, signer, {
      member: ctx.member, deviceId: ctx.deviceId, devicePub: ctx.devicePub, strongBox: keys.strongBox,
      attest: keys.signChain.length && keys.agreeChain.length ? { sign: keys.signChain, agree: keys.agreeChain } : undefined,
    }, now);
  } catch (e) {
    try { b.remove(IDENTITY_ALIAS); } catch { /* 已不在 */ }
    await secure.write(DEVICE_IDENTITY, null).catch(() => undefined);
    cached = null;
    throw e;
  }
}

/** 軟體身分金鑰（同步請求簽章；不是「最高」）：沒有才建立。硬體金鑰不見時不覆蓋（讓設定頁提示重新產生） */
/** 建立中的軟體身分（同時呼叫只建立一把：設定中繼與背景同步會同時要，各建一把會讓中繼登記的公鑰對不上） */
let creating: Promise<IdentitySigner> | null = null;

export async function ensureSoftwareIdentity(): Promise<IdentitySigner> {
  const cur = await loadIdentitySigner();
  if (cur) return cur;
  if (creating) return creating;
  creating = (async () => {
    const again = await loadIdentitySigner();
    if (again) return again;
    if ((await readStoredIdentity())?.kind === 'hardware') throw new Error('安全晶片的身分金鑰不見了');
    const stored: StoredIdentity = { v: 1, kind: 'software', ...generateSoftwareIdentity() };
    await secure.write(DEVICE_IDENTITY, stored);
    cached = null;
    return (await loadIdentitySigner())!;
  })();
  try {
    return await creating;
  } finally {
    creating = null;
  }
}

/**
 * 刪除身分金鑰（降級離開「最高」）：安全晶片與加密區都刪。
 * endorse：刪之前先產生軟體金鑰並由晶片金鑰在中繼背書（同步簽章不中斷）；之後存成軟體身分
 */
export async function removeIdentity(endorse?: (old: IdentitySigner, newSignPub: string) => Promise<void>): Promise<void> {
  const old = endorse ? await loadIdentitySigner() : null;
  const next = endorse ? generateSoftwareIdentity() : null;
  if (old && next) await endorse!(old, next.sign).catch(() => undefined);
  const s = await readStoredIdentity();
  if (s?.kind === 'hardware') {
    try { backend?.remove(s.alias); } catch { /* 已不在 */ }
  }
  await secure.write(DEVICE_IDENTITY, next ? ({ v: 1, kind: 'software', ...next } satisfies StoredIdentity) : null);
  cached = null;
}
