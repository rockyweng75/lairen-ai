import { persist } from './persist';

/**
 * 網頁版沒有加密儲存區：機密資料仍存在瀏覽器 localStorage（與一般快取相同）。
 * 手機版見 secure.native.ts（Android Keystore 加密）。
 */
export const secure = persist;
