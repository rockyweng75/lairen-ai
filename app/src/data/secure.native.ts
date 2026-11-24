import * as SecureStore from 'expo-secure-store';
import { plainKv } from './persist';
import { legacyChain, makeSecure, type SecureKv } from './secureCore';
import { secretKv } from './vault';

/** PR #54 版本把機密直接存在 expo-secure-store；升級後由這裡讀出、搬進加密區並刪除 */
const oldSecureStore = async (): Promise<SecureKv | null> =>
  process.env.NODE_ENV === 'test'
    ? null
    : {
        get: (k) => SecureStore.getItemAsync(k),
        set: (k, v) => (v === null ? SecureStore.deleteItemAsync(k) : SecureStore.setItemAsync(k, v)),
      };

/**
 * 機密資料（金鑰、權杖、自備金鑰）的讀寫（#56）：以資料加密金鑰加密存在加密區
 * （手機：DEK 由 Android Keystore 包裝、密文在 SQLite vault 表）。
 * 舊資料（一般快取的明文、PR #54 版本直存在 expo-secure-store 的值）在第一次讀取時搬進加密區並刪除舊的。請透過 secrets.ts 使用。
 */
export const secure = makeSecure(async () => secretKv, legacyChain(plainKv, oldSecureStore));
