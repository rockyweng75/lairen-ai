import { addProviderUsage, verifyUnlockCode, type Entitlement, type ProviderUsage, UNLOCK_REASON_TEXT } from '@home/shared';
import Constants from 'expo-constants';
import { persist } from './persist';
import { secure } from './secure';

/**
 * TDX 車班付費解鎖（只存在這台裝置的加密儲存區，不同步、不放進邀請碼）：
 * - 解鎖碼由供應商簽發，App 用內建公鑰（app.json extra.unlockPublicKey）離線驗證
 * - 供應商代理伺服器網址（extra.tdxProviderUrl）還沒架設時為 null：解鎖後顯示「供應商服務尚未開通」
 * - 用量（次數、位元組）按月記在裝置，用來估算 TDX 點數
 */
export const ENTITLEMENT_KEY = 'life.entitlement';
export const PROVIDER_USAGE_KEY = 'life.providerUsage';

const extra = (Constants.expoConfig?.extra ?? {}) as { unlockPublicKey?: string; tdxProviderUrl?: string | null };
export const unlockPublicKey = (): string | null => extra.unlockPublicKey || null;
export const tdxProviderUrl = (): string | null => extra.tdxProviderUrl || null;

export async function loadEntitlement(): Promise<Entitlement | null> {
  return (await secure.read<Entitlement>(ENTITLEMENT_KEY).catch(() => null)) ?? null;
}

/** 驗證並保存解鎖碼；失敗回傳原因文字 */
export async function redeemUnlockCode(code: string, today: string, publicKey = unlockPublicKey()): Promise<{ ok: true; entitlement: Entitlement } | { ok: false; message: string }> {
  const r = verifyUnlockCode(code, publicKey, today);
  if (!r.ok) return { ok: false, message: UNLOCK_REASON_TEXT[r.reason] };
  const entitlement: Entitlement = { ...r.payload, code: code.trim().replace(/\s+/g, ''), at: Date.now() };
  await secure.write(ENTITLEMENT_KEY, entitlement);
  return { ok: true, entitlement };
}

export async function clearEntitlement(): Promise<void> {
  await secure.write(ENTITLEMENT_KEY, null);
}
export async function restoreEntitlement(e: Entitlement): Promise<void> {
  await secure.write(ENTITLEMENT_KEY, e);
}

export async function loadProviderUsage(): Promise<ProviderUsage | null> {
  return (await persist.read<ProviderUsage>(PROVIDER_USAGE_KEY).catch(() => null)) ?? null;
}

/** 記一次供應商服務請求（依序寫入，避免同時寫入互相覆蓋） */
let chain: Promise<void> = Promise.resolve();
export function recordProviderUsage(month: string, bytes: number): Promise<void> {
  chain = chain.then(async () => {
    await persist.write(PROVIDER_USAGE_KEY, addProviderUsage(await loadProviderUsage(), month, bytes));
  }).catch(() => {});
  return chain;
}
