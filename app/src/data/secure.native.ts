import * as SecureStore from 'expo-secure-store';
import { plainKv } from './persist';
import { makeSecure, type SecureKv } from './secureCore';

/** 手機版：機密資料存在 expo-secure-store（Android Keystore 加密）；測試環境用記憶體 */
const mem = new Map<string, string>();
const memoryKv: SecureKv = {
  async get(k) { return mem.get(k) ?? null; },
  async set(k, v) { if (v === null) mem.delete(k); else mem.set(k, v); },
};
const storeKv: SecureKv = {
  get: (k) => SecureStore.getItemAsync(k),
  set: (k, v) => (v === null ? SecureStore.deleteItemAsync(k) : SecureStore.setItemAsync(k, v)),
};

export const secure = makeSecure(async () => (process.env.NODE_ENV === 'test' ? memoryKv : storeKv), plainKv);
