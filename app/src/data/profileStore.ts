import type { DeviceKeyPair } from '@home/shared';
import { PROFILE_KEY, type Profile } from './localStore';
import { persist } from './persist';
import { secure } from './secure';

/**
 * 這台裝置的身分（#56）：profile 的非機密部分（裝置 id、成員 id、家庭 id、流水號）存一般快取；
 * 裝置私鑰（device.keys）與這台自己的個人帳金鑰（device.personalKey）存加密區。
 * 舊版 profile 內含明文金鑰：讀取時先複製到加密區、讀回確認，再改寫 profile 刪掉明文（中斷時明文還在，下次重做）。
 */
export const DEVICE_KEYS = 'device.keys';
export const DEVICE_PERSONAL_KEY = 'device.personalKey';

const strip = ({ keys: _k, personalKey: _p, ...rest }: Profile): Profile => rest;
/** 已寫入加密區的值（避免每次存 profile 都重寫機密） */
let written: { keys?: string; personalKey?: string } = {};

async function putSecret(key: string, value: unknown, slot: 'keys' | 'personalKey'): Promise<boolean> {
  const json = JSON.stringify(value);
  if (written[slot] === json) return true;
  await secure.write(key, value);
  const back = await secure.read<unknown>(key);
  if (JSON.stringify(back) !== json) return false;
  written = { ...written, [slot]: json };
  return true;
}

export async function loadProfile(): Promise<Profile | null> {
  const stored = await persist.read<Profile>(PROFILE_KEY);
  if (!stored) return null;
  let keys = await secure.read<DeviceKeyPair>(DEVICE_KEYS);
  let personalKey = await secure.read<string>(DEVICE_PERSONAL_KEY);
  if (stored.keys || stored.personalKey) {
    // 舊版明文：加密區沒有才搬（已經有就以加密區為準）
    let ok = true;
    if (stored.keys && !keys) {
      ok = (await putSecret(DEVICE_KEYS, stored.keys, 'keys').catch(() => false)) && ok;
      if (ok) keys = stored.keys;
    }
    if (stored.personalKey && !personalKey) {
      ok = (await putSecret(DEVICE_PERSONAL_KEY, stored.personalKey, 'personalKey').catch(() => false)) && ok;
      if (ok) personalKey = stored.personalKey;
    }
    if (ok) await persist.write(PROFILE_KEY, strip(stored));
    else return stored; // 加密區暫時寫不進去：照舊使用，下次再搬
  }
  if (keys) written.keys = JSON.stringify(keys);
  if (personalKey) written.personalKey = JSON.stringify(personalKey);
  return { ...strip(stored), ...(keys ? { keys } : {}), ...(personalKey ? { personalKey } : {}) };
}

/** 存 profile：機密先進加密區（有變才寫），一般快取只存非機密部分 */
export async function saveProfile(p: Profile): Promise<void> {
  if (p.keys && !(await putSecret(DEVICE_KEYS, p.keys, 'keys'))) throw new Error('裝置金鑰寫入加密區失敗');
  if (p.personalKey && !(await putSecret(DEVICE_PERSONAL_KEY, p.personalKey, 'personalKey'))) throw new Error('個人帳金鑰寫入加密區失敗');
  await persist.write(PROFILE_KEY, strip(p));
}

/** 測試用 */
export function resetProfileCache() {
  written = {};
}
