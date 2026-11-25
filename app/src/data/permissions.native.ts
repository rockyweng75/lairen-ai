import * as ImagePicker from 'expo-image-picker';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { photoPermissionNeeded } from './photoPermission';

/** 首次設定請求系統權限（開關打開時才請求；關閉＝用到時再問） */
export type PermissionKind = 'camera' | 'notifications' | 'photos';
export const permissionsSupported = true;
export async function requestPermission(kind: PermissionKind): Promise<boolean> {
  try {
    if (kind === 'notifications') return (await Notifications.requestPermissionsAsync()).granted;
    // #79：Android 13 以上選照片不需要權限，只記錄偏好、不跳權限視窗
    if (kind === 'photos' && !photoPermissionNeeded(Platform.OS, Platform.Version)) return true;
    if (kind === 'camera') return (await ImagePicker.requestCameraPermissionsAsync()).granted;
    return (await ImagePicker.requestMediaLibraryPermissionsAsync()).granted;
  } catch {
    return false;
  }
}
