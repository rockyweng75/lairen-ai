import { ed25519 } from '@noble/curves/ed25519';
import { bytesToUtf8, utf8ToBytes } from '@noble/ciphers/utils';
import { fromBase64Url, toBase64Url } from '../sync/crypto';
import type { TdxKeys } from './tdx';

/**
 * TDX 車班的兩種模式：
 * - 自己的金鑰（byok）：免費，金鑰只存在這支手機。
 * - 供應商服務（provider）：付費解鎖；請求送到供應商的代理伺服器，由伺服器帶供應商的 TDX 金鑰（App 裡沒有供應商金鑰）。
 *
 * 解鎖碼：供應商用 Ed25519 私鑰簽章，App 內建公鑰離線驗證（不需要伺服器）。
 * 之後接 Google Play 付款時，付款成功一樣換成一組解鎖碼存在裝置。
 * 解鎖碼沒有綁定裝置：同一組碼可以在別的手機使用；代理伺服器可以依碼的 id 統計與停用。
 */
export type TdxFeature = 'rail' | 'bus';
export const TDX_FEATURES: readonly TdxFeature[] = ['rail', 'bus'];
export const TDX_FEATURE_LABEL: Record<TdxFeature, string> = { rail: '台鐵／高鐵時刻表', bus: '公車即時到站' };

export interface UnlockPayload {
  v: 1;
  /** 解鎖碼編號（代理伺服器用來統計與停用） */
  id: string;
  plan: 'tdx';
  features: TdxFeature[];
  /** 到期日（含當天，台北日期）；null 為不限期 */
  exp: string | null;
}

export interface Entitlement extends UnlockPayload {
  /** 原始解鎖碼（送給代理伺服器驗證） */
  code: string;
  /** 解鎖時間（ms） */
  at: number;
}

const PREFIX = 'TDX1-';

/** 供應商簽發解鎖碼（scripts/unlock-code.js 與測試用；App 不含私鑰） */
export function signUnlockCode(payload: UnlockPayload, privateKeyB64: string): string {
  const body = toBase64Url(utf8ToBytes(JSON.stringify(payload)));
  const sig = ed25519.sign(utf8ToBytes(body), fromBase64Url(privateKeyB64));
  return `${PREFIX}${body}.${toBase64Url(sig)}`;
}

export function unlockKeyPair(seed?: Uint8Array): { privateKey: string; publicKey: string } {
  const priv = seed ?? ed25519.utils.randomPrivateKey();
  return { privateKey: toBase64Url(priv), publicKey: toBase64Url(ed25519.getPublicKey(priv)) };
}

export type UnlockResult = { ok: true; payload: UnlockPayload } | { ok: false; reason: 'format' | 'signature' | 'expired' | 'plan' | 'noKey' };

export const UNLOCK_REASON_TEXT: Record<Exclude<UnlockResult, { ok: true }>['reason'], string> = {
  format: '解鎖碼格式不正確，請確認有完整貼上',
  signature: '解鎖碼無效',
  expired: '解鎖碼已過期',
  plan: '這組解鎖碼不是 TDX 車班用的',
  noKey: '這個版本還不能解鎖',
};

/** 驗證解鎖碼（簽章、方案、到期日） */
export function verifyUnlockCode(code: string, publicKeyB64: string | null | undefined, today: string): UnlockResult {
  if (!publicKeyB64) return { ok: false, reason: 'noKey' };
  const c = code.trim().replace(/\s+/g, '');
  if (!c.startsWith(PREFIX)) return { ok: false, reason: 'format' };
  const [body, sig, extra] = c.slice(PREFIX.length).split('.');
  if (!body || !sig || extra !== undefined) return { ok: false, reason: 'format' };
  let valid = false;
  try {
    valid = ed25519.verify(fromBase64Url(sig), utf8ToBytes(body), fromBase64Url(publicKeyB64));
  } catch {
    return { ok: false, reason: 'format' };
  }
  if (!valid) return { ok: false, reason: 'signature' };
  let payload: UnlockPayload;
  try {
    payload = JSON.parse(bytesToUtf8(fromBase64Url(body))) as UnlockPayload;
  } catch {
    return { ok: false, reason: 'format' };
  }
  if (payload.v !== 1 || payload.plan !== 'tdx' || !Array.isArray(payload.features)) return { ok: false, reason: 'plan' };
  if (payload.exp && payload.exp < today) return { ok: false, reason: 'expired' };
  return { ok: true, payload };
}

// ── 用哪一種方式查 TDX ──

export type TdxMode = 'byok' | 'provider';
export type TdxAccess = { kind: 'byok'; keys: TdxKeys } | { kind: 'provider'; baseUrl: string; code: string };
/** 不能查的原因：沒填金鑰、還沒解鎖（或已過期）、解鎖了但供應商服務還沒開通 */
export type TdxBlocked = 'needKey' | 'locked' | 'providerUnavailable';

export function entitlementActive(e: Entitlement | null | undefined, today: string, feature?: TdxFeature): boolean {
  if (!e) return false;
  if (e.exp && e.exp < today) return false;
  return feature ? e.features.includes(feature) : e.features.length > 0;
}

/**
 * 依模式決定這個功能怎麼查：自己的金鑰免費；供應商服務要有效的解鎖，且 App 設定了代理伺服器網址。
 */
export function resolveTdxAccess(opts: {
  mode: TdxMode; keys: TdxKeys | null | undefined; entitlement: Entitlement | null | undefined; providerUrl: string | null | undefined; today: string; feature: TdxFeature;
}): { access: TdxAccess } | { blocked: TdxBlocked } {
  if (opts.mode === 'byok') return opts.keys ? { access: { kind: 'byok', keys: opts.keys } } : { blocked: 'needKey' };
  if (!entitlementActive(opts.entitlement, opts.today, opts.feature)) return { blocked: 'locked' };
  if (!opts.providerUrl) return { blocked: 'providerUnavailable' };
  return { access: { kind: 'provider', baseUrl: opts.providerUrl.replace(/\/+$/, ''), code: opts.entitlement!.code } };
}

// ── 供應商服務用量（估算 TDX 點數） ──

/**
 * TDX 計費（使用者提供，2026-11）：1,500 次呼叫＝1 點，或 100 MB 傳輸＝1 點；這裡兩者取大者估算，實際以 TDX 帳單為準。
 */
export const TDX_CALLS_PER_POINT = 1500;
export const TDX_BYTES_PER_POINT = 100 * 1024 * 1024;

export interface ProviderUsage { month: string; calls: number; bytes: number }

export function addProviderUsage(u: ProviderUsage | null, month: string, bytes: number): ProviderUsage {
  const cur = u && u.month === month ? u : { month, calls: 0, bytes: 0 };
  return { month, calls: cur.calls + 1, bytes: cur.bytes + Math.max(0, bytes) };
}

export function providerPoints(u: ProviderUsage | null): number {
  if (!u) return 0;
  return Math.max(u.calls / TDX_CALLS_PER_POINT, u.bytes / TDX_BYTES_PER_POINT);
}
