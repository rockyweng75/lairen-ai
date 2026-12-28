import { addKnown, normalizeKnown, removeKnown, type KnownApp, type SecurityApp, type SecurityState } from '@home/shared';
import { Linking, Platform } from 'react-native';
import { phoneSettingsNative, type SecurityPanel } from '../../modules/expo-phone-settings/src';
import { persist } from './persist';

/**
 * ＃292 可疑權限健檢（App 端）：讀哪些 App 拿了無障礙、裝置管理員等危險權限（原生模組 expo-phone-settings，Android 限定）。
 * 「我認得」清單只存在這台裝置（persist），不同步、不寫變更紀錄、不送線上模型、不進診斷日誌。
 * 判斷與文字在 @home/shared phoneSecurity。
 */
export const SECURITY_KNOWN_KEY = 'security.known';

export const securitySupported = (): boolean => Platform.OS === 'android' && !!phoneSettingsNative?.getSecurityState;

export async function readSecurityState(): Promise<SecurityState | null> {
  if (!securitySupported()) return null;
  try {
    return await phoneSettingsNative!.getSecurityState();
  } catch {
    return null;
  }
}

export async function loadKnown(): Promise<KnownApp[]> {
  return normalizeKnown(await persist.read(SECURITY_KNOWN_KEY));
}
export async function markKnown(app: SecurityApp): Promise<KnownApp[]> {
  const next = addKnown(await loadKnown(), app);
  await persist.write(SECURITY_KNOWN_KEY, next);
  return next;
}
export async function unmarkKnown(pkg: string): Promise<KnownApp[]> {
  const next = removeKnown(await loadKnown(), pkg);
  await persist.write(SECURITY_KNOWN_KEY, next.length ? next : null);
  return next;
}

export const openAppInfo = (pkg: string): boolean => !!phoneSettingsNative?.openAppInfo(pkg);
export const openSecurityPanel = (kind: SecurityPanel): boolean => !!phoneSettingsNative?.openPanel(kind);

/** 165 反詐騙專線：開撥號畫面（不會直接撥出） */
export const call165 = (): Promise<void> => Linking.openURL('tel:165').catch(() => undefined);
