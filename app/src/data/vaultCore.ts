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
 * - enhanced 加強（#57）：標準＋資料加密金鑰綁生物辨識（SecureStore requireAuthentication），只限手機
 * - highest 最高（#59）：加強＋安全晶片內的裝置身分金鑰（docs/security.md §14.1）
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
  /** 切換資料加密金鑰保存方式（標準 ↔ 加強）進行中的目標；中斷後下次開啟完成 */
  pendingLevel?: SecurityLevel;
  /** 已經建立過資料加密金鑰（加強等級讀不到時代表失效，不默默重建） */
  hasDek?: boolean;
  /** App 鎖（#57）；沒有＝不鎖 */
  appLock?: AppLockSettings;
  /** 模組上鎖（#94）；沒有＝都不鎖 */
  moduleLock?: ModuleLockSettings;
}

export interface AppLockSettings {
  /** app＝開 App 時；sensitive＝只在看個人帳、金鑰、邀請碼時 */
  mode: 'app' | 'sensitive';
  /** 背景超過幾分鐘要重新解鎖；0＝直到離開 App（一進背景就上鎖，#94） */
  timeoutMin: LockTimeout;
}
export type LockTimeout = 0 | 1 | 5 | 15;
const isTimeout = (x: unknown): x is LockTimeout => x === 0 || x === 1 || x === 5 || x === 15;

/** 模組上鎖（#94）：哪些模組進入時要驗證（倉管、家計簿…與助手）；逾時與 App 鎖共用 */
export interface ModuleLockSettings {
  modules: string[];
  timeoutMin: LockTimeout;
}
export function normalizeModuleLock(raw: unknown): ModuleLockSettings | undefined {
  const a = raw as Partial<ModuleLockSettings> | null | undefined;
  if (!a || typeof a !== 'object' || !Array.isArray(a.modules)) return undefined;
  const modules = [...new Set(a.modules.filter((m): m is string => typeof m === 'string' && /^[a-z]+$/.test(m)))];
  if (!modules.length) return undefined;
  return { modules, timeoutMin: isTimeout(a.timeoutMin) ? a.timeoutMin : 5 };
}

const LEVELS: SecurityLevel[] = ['basic', 'standard', 'enhanced', 'highest'];
export function normalizeAppLock(raw: unknown): AppLockSettings | undefined {
  const a = raw as Partial<AppLockSettings> | null | undefined;
  if (!a || typeof a !== 'object') return undefined;
  return { mode: a.mode === 'sensitive' ? 'sensitive' : 'app', timeoutMin: isTimeout(a.timeoutMin) ? a.timeoutMin : 5 };
}

export const DEFAULT_META: VaultMeta = { v: 1, level: 'standard', dataMode: 'encrypted', done: false };

export function normalizeMeta(raw: unknown): VaultMeta {
  const m = (raw ?? {}) as Partial<VaultMeta>;
  const level: SecurityLevel = m.level === 'basic' || m.level === 'enhanced' || m.level === 'highest' ? m.level : 'standard';
  const appLock = normalizeAppLock(m.appLock);
  const moduleLock = normalizeModuleLock(m.moduleLock);
  return {
    v: 1, level, dataMode: m.dataMode === 'plain' ? 'plain' : 'encrypted', done: m.done === true,
    ...(m.rememberByok ? { rememberByok: true } : {}),
    ...(m.pendingLevel && LEVELS.includes(m.pendingLevel) ? { pendingLevel: m.pendingLevel } : {}),
    ...(m.hasDek ? { hasDek: true } : {}),
    ...(appLock ? { appLock } : {}),
    ...(moduleLock ? { moduleLock } : {}),
  };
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
      // undefined＝刪除這個欄位
      const next = normalizeMeta({ ...(await this.read()), ...patch });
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
