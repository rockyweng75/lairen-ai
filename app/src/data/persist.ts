/**
 * 離線快取（網頁版）：localStorage；不可用時退回記憶體。
 * 手機版見 persist.native.ts（SQLite）。存放同步快照與待送佇列。
 */
import { makePersist, webKv } from './kv';

export const plainKv = async () => webKv;
export const persist = makePersist(plainKv);
