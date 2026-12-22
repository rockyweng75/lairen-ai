import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToUtf8, utf8ToBytes } from '@noble/ciphers/utils.js';
import { fromBase64Url, toBase64Url } from '../sync/crypto';
import type { MeteoAccess } from './openMeteo';
import type { TdxKeys } from './tdx';
import { trimTrailing } from '../trim';

/**
 * 付費開放資料平台的共同規則（所有平台方會收費的資料來源都一樣）：
 * 0. 平台有免費方案時（例：Open-Meteo 非商業）另外提供「免費」（free），由使用者自行選擇
 * 1. 使用者提供金鑰（byok）：免費，金鑰加密存在這支手機，請求直接從手機送到平台。
 * 2. 訂閱線上平台（subscription）：付費解鎖；請求送到我們的訂閱代理（`<訂閱網址>/<平台>/<原路徑>`），
 *    由代理帶平台金鑰轉送。App 裡沒有平台金鑰。
 *
 * 解鎖碼：供應商用 Ed25519 私鑰簽章，App 內建公鑰離線驗證（不需要伺服器）。之後接 Google Play 付款時，付款成功一樣換成解鎖碼。
 * 解鎖碼沒有綁定裝置：代理可依碼的 id 統計與停用。
 *
 * 新增付費平台：在 PAID_PLATFORMS 登記（名稱、功能、計費規則），資料抓取改用 resolveAccess 判斷，設定頁會自動出現兩種方式。
 */
export type PaidPlatform = 'tdx' | 'openMeteo';
export type AccessMode = 'free' | 'byok' | 'subscription';

export const ACCESS_MODE_LABEL: Record<AccessMode, string> = { free: '免費方案', byok: '自己的金鑰', subscription: '訂閱線上平台' };

export interface CostRule {
  /** 計費單位（例：點） */
  unit: string;
  /** 多少次呼叫算 1 單位 */
  callsPerUnit: number;
  /** 多少位元組算 1 單位 */
  bytesPerUnit: number;
}

export interface PaidPlatformInfo {
  id: PaidPlatform;
  name: string;
  provider: string;
  /** 這個平台可以解鎖的功能（id → 名稱） */
  features: Record<string, string>;
  /** 平台的計費規則（估算訂閱用量；實際以平台帳單為準）；按方案月費計時為 null */
  cost: CostRule | null;
  /** 計費說明（cost 為 null 時顯示） */
  costNote?: string;
  /** 平台的免費方案（有的話使用者可選「免費」） */
  freeTier?: { note: string };
  /** 使用者自行申請金鑰的網址 */
  signupUrl: string;
}

export const PAID_PLATFORMS: Record<PaidPlatform, PaidPlatformInfo> = {
  tdx: {
    id: 'tdx', name: 'TDX 車班', provider: '交通部 TDX 運輸資料流通服務',
    features: { rail: '台鐵／高鐵時刻表', bus: '公車即時到站' },
    // 使用者提供（2026-11）：1,500 次呼叫＝1 點，或 100 MB 傳輸＝1 點；兩者取大者估算
    cost: { unit: '點', callsPerUnit: 1500, bytesPerUnit: 100 * 1024 * 1024 },
    signupUrl: 'https://tdx.transportdata.tw/',
  },
  openMeteo: {
    id: 'openMeteo', name: '天氣與空品', provider: 'Open-Meteo',
    features: { weather: '天氣預報', air: '空氣品質' },
    cost: null,
    costNote: '商用方案依每月呼叫額度計費（見 Open-Meteo 方案頁）',
    freeTier: { note: '免費方案限非商業使用，每日少於 10,000 次（以 IP 計）' },
    signupUrl: 'https://open-meteo.com/en/pricing',
  },
};

export const PAID_PLATFORM_IDS = Object.keys(PAID_PLATFORMS) as PaidPlatform[];

// ── 解鎖碼 ──

export interface UnlockPayload {
  v: 2;
  /** 解鎖碼編號（代理用來統計與停用） */
  id: string;
  plan: 'opendata';
  /** 各平台解鎖的功能 */
  platforms: Partial<Record<PaidPlatform, string[]>>;
  /** 到期日（含當天，台北日期）；null 為不限期 */
  exp: string | null;
}

/** 第一版解鎖碼（只有 TDX）：{ v:1, plan:'tdx', features } */
interface UnlockPayloadV1 { v: 1; id: string; plan: 'tdx'; features: string[]; exp: string | null }

export interface Entitlement extends UnlockPayload {
  /** 原始解鎖碼（送給訂閱代理驗證） */
  code: string;
  /** 解鎖時間（ms） */
  at: number;
}

const PREFIX = 'TDX1-';

/** 供應商簽發解鎖碼（scripts/unlock-code.js 與測試用；App 不含私鑰） */
export function signUnlockCode(payload: UnlockPayload | UnlockPayloadV1, privateKeyB64: string): string {
  const body = toBase64Url(utf8ToBytes(JSON.stringify(payload)));
  const sig = ed25519.sign(utf8ToBytes(body), fromBase64Url(privateKeyB64));
  return `${PREFIX}${body}.${toBase64Url(sig)}`;
}

export function unlockKeyPair(seed?: Uint8Array): { privateKey: string; publicKey: string } {
  const priv = seed ?? ed25519.utils.randomSecretKey();
  return { privateKey: toBase64Url(priv), publicKey: toBase64Url(ed25519.getPublicKey(priv)) };
}

export type UnlockResult = { ok: true; payload: UnlockPayload } | { ok: false; reason: 'format' | 'signature' | 'expired' | 'plan' | 'noKey' };

export const UNLOCK_REASON_TEXT: Record<Exclude<UnlockResult, { ok: true }>['reason'], string> = {
  format: '解鎖碼格式不正確，請確認有完整貼上',
  signature: '解鎖碼無效',
  expired: '解鎖碼已過期',
  plan: '這組解鎖碼不適用這個 App',
  noKey: '這個版本還不能解鎖',
};

function normalizePayload(p: unknown): UnlockPayload | null {
  const o = p as { v?: number; id?: unknown; plan?: string; features?: unknown; platforms?: Record<string, unknown>; exp?: string | null } | null;
  if (!o || typeof o.id !== 'string') return null;
  const known = (k: PaidPlatform, list: unknown): string[] => (Array.isArray(list) ? list.filter((f): f is string => typeof f === 'string' && f in PAID_PLATFORMS[k].features) : []);
  if (o.v === 1 && o.plan === 'tdx' && Array.isArray(o.features)) return { v: 2, id: o.id, plan: 'opendata', platforms: { tdx: known('tdx', o.features) }, exp: o.exp ?? null };
  if (o.v === 2 && o.plan === 'opendata' && o.platforms && typeof o.platforms === 'object') {
    const platforms: UnlockPayload['platforms'] = {};
    for (const k of PAID_PLATFORM_IDS) if (Array.isArray(o.platforms[k])) platforms[k] = known(k, o.platforms[k]);
    return { v: 2, id: o.id, plan: 'opendata', platforms, exp: o.exp ?? null };
  }
  return null;
}

/** 驗證解鎖碼（簽章、方案、到期日）；第一版（只有 TDX）的碼也接受 */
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
  let raw: unknown;
  try {
    raw = JSON.parse(bytesToUtf8(fromBase64Url(body)));
  } catch {
    return { ok: false, reason: 'format' };
  }
  const payload = normalizePayload(raw);
  if (!payload) return { ok: false, reason: 'plan' };
  if (payload.exp && payload.exp < today) return { ok: false, reason: 'expired' };
  return { ok: true, payload };
}

/** 解鎖是否有效（未過期），且包含該平台（與功能） */
export function entitlementCovers(e: Entitlement | null | undefined, today: string, platform: PaidPlatform, feature?: string): boolean {
  if (!e) return false;
  if (e.exp && e.exp < today) return false;
  const list = e.platforms?.[platform] ?? [];
  return feature ? list.includes(feature) : list.length > 0;
}

// ── 用哪一種方式查 ──

/** 不能查的原因：沒填金鑰、還沒解鎖（或已過期、不含這個功能）、解鎖了但訂閱平台還沒開通 */
export type AccessBlocked = 'needKey' | 'locked' | 'subscriptionUnavailable';
export type PlatformAccess = { kind: 'free' } | { kind: 'byok' } | { kind: 'subscription'; baseUrl: string; code: string };

/**
 * 依模式決定這個平台功能怎麼查：自己的金鑰免費；訂閱要有效的解鎖，且 App 設定了訂閱網址。
 * 訂閱的 baseUrl 已含平台路徑（`<訂閱網址>/<平台>`）。
 */
export function resolveAccess(opts: {
  platform: PaidPlatform; feature: string; mode: AccessMode; hasKey: boolean;
  entitlement: Entitlement | null | undefined; subscriptionUrl: string | null | undefined; today: string;
}): { access: PlatformAccess } | { blocked: AccessBlocked } {
  if (opts.mode === 'free') return PAID_PLATFORMS[opts.platform].freeTier ? { access: { kind: 'free' } } : { blocked: 'needKey' };
  if (opts.mode === 'byok') return opts.hasKey ? { access: { kind: 'byok' } } : { blocked: 'needKey' };
  if (!entitlementCovers(opts.entitlement, opts.today, opts.platform, opts.feature)) return { blocked: 'locked' };
  if (!opts.subscriptionUrl) return { blocked: 'subscriptionUnavailable' };
  return { access: { kind: 'subscription', baseUrl: `${trimTrailing(opts.subscriptionUrl, '/')}/${opts.platform}`, code: opts.entitlement!.code } };
}

// ── TDX ──

export type TdxAccess = { kind: 'byok'; keys: TdxKeys } | { kind: 'subscription'; baseUrl: string; code: string };

export function resolveTdxAccess(opts: {
  mode: AccessMode; keys: TdxKeys | null | undefined; entitlement: Entitlement | null | undefined; subscriptionUrl: string | null | undefined; today: string; feature: string;
}): { access: TdxAccess } | { blocked: AccessBlocked } {
  const r = resolveAccess({ platform: 'tdx', feature: opts.feature, mode: opts.mode, hasKey: !!opts.keys, entitlement: opts.entitlement, subscriptionUrl: opts.subscriptionUrl, today: opts.today });
  if ('blocked' in r) return r;
  if (r.access.kind === 'free') return { blocked: 'needKey' };
  return { access: r.access.kind === 'byok' ? { kind: 'byok', keys: opts.keys! } : r.access };
}

// ── Open-Meteo（天氣、空品） ──

export function resolveMeteoAccess(opts: {
  mode: AccessMode; apiKey: string | null | undefined; entitlement: Entitlement | null | undefined; subscriptionUrl: string | null | undefined; today: string; feature: 'weather' | 'air';
}): { access: MeteoAccess } | { blocked: AccessBlocked } {
  const r = resolveAccess({ platform: 'openMeteo', feature: opts.feature, mode: opts.mode, hasKey: !!opts.apiKey, entitlement: opts.entitlement, subscriptionUrl: opts.subscriptionUrl, today: opts.today });
  if ('blocked' in r) return r;
  return { access: r.access.kind === 'byok' ? { kind: 'byok', apiKey: opts.apiKey! } : r.access };
}

// ── 訂閱用量（依各平台計費規則估算） ──

export interface UsageMonth { month: string; calls: number; bytes: number }
export type SubscriptionUsage = Partial<Record<PaidPlatform, UsageMonth>>;

export function addUsage(u: SubscriptionUsage | null, platform: PaidPlatform, month: string, bytes: number): SubscriptionUsage {
  const prev = u?.[platform];
  const cur = prev && prev.month === month ? prev : { month, calls: 0, bytes: 0 };
  return { ...(u ?? {}), [platform]: { month, calls: cur.calls + 1, bytes: cur.bytes + Math.max(0, bytes) } };
}

/** 本月估算的計費單位（次數與流量取大者） */
export function usageCost(platform: PaidPlatform, m: UsageMonth | null | undefined): number | null {
  const c = PAID_PLATFORMS[platform].cost;
  if (!c) return null;
  if (!m) return 0;
  return Math.max(m.calls / c.callsPerUnit, m.bytes / c.bytesPerUnit);
}

/** 訂閱請求的網址屬於哪個平台（統計用量用） */
export function platformOfUrl(url: string, subscriptionUrl: string | null | undefined): PaidPlatform | null {
  if (!subscriptionUrl) return null;
  const base = trimTrailing(subscriptionUrl, '/');
  for (const p of PAID_PLATFORM_IDS) if (url.startsWith(`${base}/${p}/`)) return p;
  return null;
}

/** 這個平台可以選的方式（有免費方案才有「免費」） */
export const accessModesFor = (platform: PaidPlatform): AccessMode[] => (PAID_PLATFORMS[platform].freeTier ? ['free', 'byok', 'subscription'] : ['byok', 'subscription']);

/** 設定裡的模式（預設：有免費方案用免費，否則自己的金鑰；相容舊版 tdxMode: 'provider'） */
export function accessModeOf(settings: { accessModes?: Partial<Record<PaidPlatform, AccessMode>>; tdxMode?: string }, platform: PaidPlatform): AccessMode {
  const m = settings.accessModes?.[platform];
  if (m && accessModesFor(platform).includes(m)) return m;
  if (platform === 'tdx' && (settings.tdxMode === 'provider' || settings.tdxMode === 'subscription')) return 'subscription';
  return PAID_PLATFORMS[platform].freeTier ? 'free' : 'byok';
}
