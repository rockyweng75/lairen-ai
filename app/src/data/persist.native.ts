import { makeSealedKv } from './dataCrypto';
import { cacheKv } from './db.native';
import { makePersist } from './kv';
import { getCipher, readMeta } from './vault';

/**
 * 離線快取（手機版）：SQLite home-cache.db 的 kv 表。
 * 依安全等級以資料加密金鑰加密（#56）；機密改用 secure（加密區）。
 */
/** 一般快取（SQLite kv）原始讀寫；機密資料改用 secure.ts */
export const plainKv = async () => cacheKv;
export const dataKv = makeSealedKv(plainKv, { cipher: getCipher, mode: async () => (await readMeta()).dataMode, aad: (k) => `d:${k}` });
export const persist = makePersist(async () => dataKv);
