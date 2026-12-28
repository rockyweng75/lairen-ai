import { Platform } from 'react-native';
import {
  normalizePhoneNormal, phoneFixToast, undoAction,
  type PhoneAction, type PhoneNormal, type PhonePanel, type PhonePermission, type PhoneState,
} from '@home/shared';
import { phoneSettingsNative } from '../../modules/expo-phone-settings/src';
import { persist } from './persist';

/**
 * ＃289 手機設定小幫手（App 端）：讀寫手機設定（原生模組 expo-phone-settings，Android 限定）、
 * 正常值與「已拒絕的權限」只存在這台裝置（persist），不同步、不寫變更紀錄、不送線上模型、不進診斷日誌。
 * 判斷與文字在 @home/shared phoneCheck。
 */
export const PHONE_NORMAL_KEY = 'phone.normal';
export const PHONE_DECLINED_KEY = 'phone.declined';

export const phoneSupported = (): boolean => Platform.OS === 'android' && !!phoneSettingsNative;

export async function readPhoneState(): Promise<PhoneState | null> {
  if (!phoneSettingsNative) return null;
  return phoneSettingsNative.getState().catch(() => null);
}

export async function loadPhoneNormal(): Promise<PhoneNormal> {
  return normalizePhoneNormal(await persist.read<PhoneNormal>(PHONE_NORMAL_KEY).catch(() => null));
}
export async function savePhoneNormal(n: PhoneNormal | null): Promise<void> {
  await persist.write(PHONE_NORMAL_KEY, n ? normalizePhoneNormal(n) : null);
}

/** 請求過、但使用者沒有打開的權限：之後不再要求，改成引導 */
export async function loadDeclined(): Promise<Set<PhonePermission>> {
  const v = await persist.read<PhonePermission[]>(PHONE_DECLINED_KEY).catch(() => null);
  return new Set((Array.isArray(v) ? v : []).filter((x): x is PhonePermission => x === 'writeSettings' || x === 'dnd'));
}
export async function setDeclined(p: PhonePermission, declined: boolean): Promise<void> {
  const s = await loadDeclined();
  if (declined) s.add(p); else s.delete(p);
  await persist.write(PHONE_DECLINED_KEY, s.size ? [...s] : null);
}

/** 權限頁回來後：開了就清掉「已拒絕」，沒開就記下（不重複要求） */
export async function settlePermission(p: PhonePermission, state: PhoneState | null): Promise<boolean> {
  const granted = p === 'writeSettings' ? !!state?.canWriteSettings : !!state?.canDnd;
  await setDeclined(p, !granted);
  return granted;
}

export const permissionPanel = (p: PhonePermission): PhonePanel => (p === 'writeSettings' ? 'writeSettings' : 'dndAccess');

export function openPhonePanel(panel: PhonePanel): boolean {
  if (!phoneSettingsNative) return false;
  try { return phoneSettingsNative.openPanel(panel); } catch { return false; }
}

/** 執行一個直接調的動作；成功回傳 true */
export async function applyPhoneAction(a: PhoneAction): Promise<boolean> {
  const n = phoneSettingsNative;
  if (!n) return false;
  try {
    switch (a.type) {
      case 'volume': return await n.setVolume(a.ring, a.media, a.ringerMode ?? null);
      case 'dnd': return await n.setDnd(a.on);
      case 'brightness': return await n.setBrightness(a.value === 'auto' ? 0 : a.value, a.value === 'auto');
      case 'rotation': return await n.setAutoRotate(a.on);
      case 'torch': return await n.setTorch(a.on);
      case 'keyboard': return await n.showInputPicker();
    }
  } catch {
    return false;
  }
}

/**
 * 依序執行多個動作，回傳成功的動作、復原用的動作與提示列文字。
 * 調整前的值只存在記憶體（復原用），不存檔。
 */
export async function applyPhoneFixes(actions: readonly PhoneAction[], before: PhoneState): Promise<{ done: PhoneAction[]; undo: PhoneAction[]; toast: string }> {
  const done: PhoneAction[] = [];
  const undo: PhoneAction[] = [];
  for (const a of actions) {
    if (!(await applyPhoneAction(a))) continue;
    done.push(a);
    const u = undoAction(a, before);
    if (u) undo.push(u);
  }
  return { done, undo, toast: phoneFixToast(done) };
}
