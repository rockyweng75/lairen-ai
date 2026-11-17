/** 網頁版沒有系統權限可請求：首次設定只顯示說明 */
export type PermissionKind = 'camera' | 'notifications' | 'photos';
export const permissionsSupported = false;
export async function requestPermission(_kind: PermissionKind): Promise<boolean> {
  return false;
}
