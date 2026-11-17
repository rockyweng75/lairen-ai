import * as Notifications from 'expo-notifications';

/** 首次設定請求系統權限（開關打開時才請求；關閉＝用到時再問） */
export type PermissionKind = 'camera' | 'notifications' | 'photos';
export const permissionsSupported = true;
export async function requestPermission(kind: PermissionKind): Promise<boolean> {
  try {
    if (kind === 'notifications') return (await Notifications.requestPermissionsAsync()).granted;
    const ImagePicker = await import('expo-image-picker');
    if (kind === 'camera') return (await ImagePicker.requestCameraPermissionsAsync()).granted;
    return (await ImagePicker.requestMediaLibraryPermissionsAsync()).granted;
  } catch {
    return false;
  }
}
