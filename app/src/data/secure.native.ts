import { plainKv } from './persist';
import { makeSecure } from './secureCore';
import { secretKv } from './vault';

/**
 * 機密資料（金鑰、權杖、自備金鑰）的讀寫（#56）：以資料加密金鑰加密存在加密區
 * （手機：DEK 由 Android Keystore 包裝、密文在 SQLite vault 表；網頁：不可匯出的 CryptoKey、密文在 IndexedDB）。
 * 舊版明文在第一次讀取時搬進加密區並刪除明文。請透過 secrets.ts 使用。
 */
export const secure = makeSecure(async () => secretKv, plainKv);
