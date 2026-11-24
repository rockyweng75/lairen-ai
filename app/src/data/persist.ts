/**
 * 離線快取（網頁版）：localStorage；不可用時退回記憶體。手機版見 persist.native.ts（SQLite）。
 * 存放同步快照、照片、設定等一般資料；依安全等級以資料加密金鑰加密（#56），機密改用 secure（加密區）。
 */
import { makeSealedKv } from './dataCrypto';
import { makePersist, webKv } from './kv';
import { getCipher, readMeta } from './vault';

/** 一般快取原始讀寫（不解密）；機密資料改用 secure.ts */
export const plainKv = async () => webKv;
export const dataKv = makeSealedKv(plainKv, { cipher: getCipher, mode: async () => (await readMeta()).dataMode, aad: (k) => `d:${k}` });
export const persist = makePersist(async () => dataKv);
