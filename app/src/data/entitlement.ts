import { addUsage, verifyUnlockCode, type Entitlement, type PaidPlatform, type SubscriptionUsage, UNLOCK_REASON_TEXT } from '@home/shared';
import Constants from 'expo-constants';
import { persist } from './persist';
import { secure } from './secure';
import { emitOwnKeyChange, loadKeyShare, usableShares } from './keyShare';

/**
 * 付費開放資料平台的訂閱解鎖（加密存在這台裝置，不同步、不放進邀請碼）：
 * - 解鎖碼由供應商簽發，App 用內建公鑰（app.json extra.unlockPublicKey）離線驗證；一組碼可解鎖多個平台
 * - 訂閱代理網址（extra.subscriptionUrl）還沒架設時為 null：解鎖後顯示「訂閱平台尚未開通」
 * - 各平台用量（次數、位元組）按月記在裝置，依平台計費規則估算
 */
export const ENTITLEMENT_KEY = 'life.entitlement';
export const SUBSCRIPTION_USAGE_KEY = 'life.subscriptionUsage';

const extra = (Constants.expoConfig?.extra ?? {}) as { unlockPublicKey?: unknown; subscriptionUrl?: unknown };
/** 只接受非空字串（打包時 app.json 的 null 會變成 {}，不能當成已設定） */
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
export const unlockPublicKey = (): string | null => str(extra.unlockPublicKey);
/** 訂閱代理網址：在 app.json extra.subscriptionUrl 設定（例 https://sub.example.com）；沒設定＝訂閱平台尚未開通 */
export const subscriptionUrl = (): string | null => {
  const u = str(extra.subscriptionUrl);
  return u && /^https:\/\//.test(u) ? u : null;
};

export async function loadEntitlement(): Promise<Entitlement | null> {
  const e = (await loadOwnEntitlement()) ?? (await loadSharedEntitlement());
  return e;
}

/** #93 家人分享的解鎖碼：這台自己沒有解鎖才用；一樣用內建公鑰重新驗證 */
export async function loadSharedEntitlement(): Promise<(Entitlement & { sharedBy: string }) | null> {
  const ks = await loadKeyShare().catch(() => null);
  const r = ks ? usableShares(ks, ks.householdId).find((x) => x.service === 'unlock') : undefined;
  if (!r || typeof r.secret !== 'string') return null;
  const v = verifyUnlockCode(r.secret, unlockPublicKey(), '0000-00-00');
  return v.ok ? { ...v.payload, code: r.secret, at: 0, sharedBy: r.owner } : null;
}

/** 這台自己兌換的解鎖碼（分享給家人時用這份） */
export async function loadOwnEntitlement(): Promise<Entitlement | null> {
  const e = (await secure.read<Entitlement>(ENTITLEMENT_KEY).catch(() => null)) ?? null;
  if (!e) return null;
  // 舊版存的是第一版（只有 TDX）的內容：重新驗證一次換成新格式
  if (!('platforms' in e)) {
    const r = verifyUnlockCode((e as { code: string }).code, unlockPublicKey(), '0000-00-00');
    return r.ok ? { ...r.payload, code: (e as { code: string }).code, at: (e as { at: number }).at } : null;
  }
  return e;
}

/** 驗證並保存解鎖碼；失敗回傳原因文字 */
export async function redeemUnlockCode(code: string, today: string, publicKey = unlockPublicKey()): Promise<{ ok: true; entitlement: Entitlement } | { ok: false; message: string }> {
  const r = verifyUnlockCode(code, publicKey, today);
  if (!r.ok) return { ok: false, message: UNLOCK_REASON_TEXT[r.reason] };
  const entitlement: Entitlement = { ...r.payload, code: code.trim().replace(/\s+/g, ''), at: Date.now() };
  await secure.write(ENTITLEMENT_KEY, entitlement);
  emitOwnKeyChange();
  return { ok: true, entitlement };
}

export async function clearEntitlement(): Promise<void> {
  await secure.write(ENTITLEMENT_KEY, null);
  emitOwnKeyChange();
}
export async function restoreEntitlement(e: Entitlement): Promise<void> {
  await secure.write(ENTITLEMENT_KEY, e);
  emitOwnKeyChange();
}

export async function loadSubscriptionUsage(): Promise<SubscriptionUsage | null> {
  return (await persist.read<SubscriptionUsage>(SUBSCRIPTION_USAGE_KEY).catch(() => null)) ?? null;
}

/** 記一次訂閱請求（依序寫入，避免同時寫入互相覆蓋） */
let chain: Promise<void> = Promise.resolve();
export function recordSubscriptionUsage(platform: PaidPlatform, month: string, bytes: number): Promise<void> {
  chain = chain.then(async () => {
    await persist.write(SUBSCRIPTION_USAGE_KEY, addUsage(await loadSubscriptionUsage(), platform, month, bytes));
  }).catch(() => {});
  return chain;
}
