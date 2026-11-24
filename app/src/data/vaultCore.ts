import type { SecureKv } from './secureCore';
import { openString, sealString, type Cipher, type DataMode } from './dataCrypto';
import type { Kv } from './kv';
import { isByokKey } from './secretKeys';

/**
 * 加密區共用邏輯（#56）：手機版（vault.native.ts，Android Keystore）與網頁版（vault.ts，IndexedDB）共用。
 *
 * 安全等級（#59 預留）：
 * - basic 基本：資料快取不加密（只限手機、自架中繼或未設定同步），金鑰類機密仍加密
 * - standard 標準（預設）：資料加密金鑰由 Keystore 包裝，資料與機密都加密
 * - enhanced 加強、highest 最高：之後開放（#57、#59）
 */
export type SecurityLevel = 'basic' | 'standard' | 'enhanced' | 'highest';

export interface VaultMeta {
  v: 1;
  level: SecurityLevel;
  /** 寫入資料時用的模式；讀取兩種都認 */
  dataMode: DataMode;
  /** 既有資料是否都已轉成 dataMode（false＝需要繼續轉換，可中斷重試） */
  done: boolean;
  /** 網頁版：自備金鑰記住在這台電腦（預設只存本次工作階段） */
  rememberByok?: boolean;
}

export const DEFAULT_META: VaultMeta = { v: 1, level: 'standard', dataMode: 'encrypted', done: false };

export function normalizeMeta(raw: unknown): VaultMeta {
  const m = (raw ?? {}) as Partial<VaultMeta>;
  const level: SecurityLevel = m.level === 'basic' || m.level === 'enhanced' || m.level === 'highest' ? m.level : 'standard';
  return { v: 1, level, dataMode: m.dataMode === 'plain' ? 'plain' : 'encrypted', done: m.done === true, ...(m.rememberByok ? { rememberByok: true } : {}) };
}

/** meta 快取：讀一次，寫入時更新 */
export function metaCache(read: () => Promise<unknown>, write: (m: VaultMeta) => Promise<void>) {
  let cur: Promise<VaultMeta> | null = null;
  return {
    read(): Promise<VaultMeta> {
      return (cur ??= read().then(normalizeMeta, (e) => { cur = null; throw e; }));
    },
    async write(m: VaultMeta): Promise<void> {
      await write(m);
      cur = Promise.resolve(m);
    },
    async update(patch: Partial<VaultMeta>): Promise<VaultMeta> {
      const next = { ...(await this.read()), ...patch };
      await this.write(next);
      return next;
    },
  };
}

/**
 * 機密區 kv：值一律以 DEK 加密（AAD＝`s:<鍵名>`），寫入後讀回比對，失敗就丟錯（呼叫端保留明文下次再搬）。
 * session：網頁版的本次工作階段儲存（sessionStorage），自備金鑰在沒有勾「記住」時存這裡。
 * legacy：舊版直接存在 SecureStore 的機密（PR #54），第一次讀取時搬過來。
 */
export function makeSecretKv(opts: {
  store: () => Promise<Kv>;
  cipher: () => Promise<Cipher>;
  session?: () => Promise<Kv>;
  rememberByok?: () => Promise<boolean>;
  legacy?: { get(k: string): Promise<string | null>; remove(k: string): Promise<void> };
}): SecureKv & { keys(): Promise<string[]> } {
  const aad = (k: string) => `s:${k}`;
  const kv: SecureKv & { keys(): Promise<string[]> } = {
    async get(k) {
      const store = await opts.store();
      const session = opts.session ? await opts.session() : null;
      const v = (await store.get(k)) ?? (session ? await session.get(k) : null);
      if (v !== null) return openString(await opts.cipher(), v, aad(k));
      const old = opts.legacy ? await opts.legacy.get(k).catch(() => null) : null;
      if (old === null) return null;
      try {
        await kv.set(k, old);
        await opts.legacy!.remove(k);
      } catch {
        /* 下次再搬 */
      }
      return old;
    },
    async set(k, v) {
      const store = await opts.store();
      const session = opts.session ? await opts.session() : null;
      if (v === null) {
        await store.set(k, null);
        if (session) await session.set(k, null);
        return;
      }
      const c = await opts.cipher();
      const sealed = await sealString(c, v, aad(k));
      const toSession = !!session && isByokKey(k) && !(await (opts.rememberByok?.() ?? Promise.resolve(false)));
      const target = toSession ? session! : store;
      await target.set(k, sealed);
      const back = await target.get(k);
      if (back === null || (await openString(c, back, aad(k))) !== v) throw new Error('加密區寫入失敗');
      if (toSession) await store.set(k, null);
      else if (session) await session.set(k, null);
    },
    async keys() {
      const store = await opts.store();
      const session = opts.session ? await opts.session() : null;
      return [...new Set([...((await store.keys?.()) ?? []), ...(session ? (await session.keys?.()) ?? [] : [])])];
    },
  };
  return kv;
}

export function randomKid(random: (n: number) => Uint8Array): string {
  return Array.from(random(6), (b) => b.toString(16).padStart(2, '0')).join('');
}
