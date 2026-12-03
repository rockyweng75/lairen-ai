import { deviceTrust, normalizeHouseholdRule, revokedSerials, HOUSEHOLD_RULE_ID, type DeviceTrust, type HouseholdSecurityRule } from '@home/shared';
import { deviceIdentities, trustState } from './householdRotation';
import { persist } from './persist';
import { getRow, liveRows, type SyncState } from './sync';

/**
 * 全家共用的安全規則（#59）在 App 端：讀規則、全家裝置的硬體證明狀態、這台的「標記為自架」、
 * Google 撤銷清單（有網路且規則開啟時才查，快取 24 小時；只下載公開清單，不送出任何資料）。
 */
export const householdRuleOf = (s: SyncState): HouseholdSecurityRule => normalizeHouseholdRule(getRow(s, 'householdRule', HOUSEHOLD_RULE_ID));

/** 規則最後由誰、何時變更（設定頁顯示） */
export function householdRuleChange(s: SyncState): { by: string | null; at: string } | null {
  const r = getRow<{ updatedAt?: string; createdBy?: string | null; changedBy?: string | null }>(s, 'householdRule', HOUSEHOLD_RULE_ID);
  if (!r?.updatedAt) return null;
  const who = r.changedBy ?? r.createdBy ?? null;
  const name = who ? getRow<{ displayName?: string }>(s, 'member', who)?.displayName ?? null : null;
  return { by: name, at: r.updatedAt };
}

/** 這台把同步目的地標記為自架（主機名稱網址，例如 nas.local）；只存在這台，不同步 */
const markKey = (hid: string) => `selfhost.mark.${hid}`;
export const readSelfHostMark = async (hid: string) => (await persist.read<boolean>(markKey(hid)).catch(() => null)) === true;
export const writeSelfHostMark = (hid: string, on: boolean) => persist.write(markKey(hid), on ? true : null);

const STATUS_URL = 'https://android.googleapis.com/attestation/status';
const STATUS_KEY = 'attest.status';
const DAY = 24 * 60 * 60 * 1000;

/** 撤銷的憑證序號（快取 24 小時）；離線或失敗時用舊快取，沒有就空集合 */
export async function attestationRevocations(f: typeof fetch = fetch, now = Date.now()): Promise<Set<string>> {
  const cached = await persist.read<{ at: number; serials: string[] }>(STATUS_KEY).catch(() => null);
  if (cached && now - cached.at < DAY) return new Set(cached.serials);
  try {
    const r = await f(STATUS_URL, { headers: { 'Cache-Control': 'no-cache' } });
    if (!r.ok) throw new Error(String(r.status));
    const serials = [...revokedSerials(await r.json())];
    await persist.write(STATUS_KEY, { at: now, serials });
    return new Set(serials);
  } catch {
    return new Set(cached?.serials ?? []);
  }
}

/** 全家裝置的硬體證明狀態 */
export function householdDeviceTrust(s: SyncState, householdId: string, revoked?: Set<string>, opts: { roots?: string[]; now?: number } = {}): DeviceTrust[] {
  const revokedDevices = new Set(liveRows<{ deviceId: string }>(s, 'deviceRevoke').map((r) => r.deviceId));
  return deviceTrust({ householdId, members: trustState(s).members, identities: deviceIdentities(s, householdId), rule: householdRuleOf(s), revokedDevices, revoked, ...opts });
}
