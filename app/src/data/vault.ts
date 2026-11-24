import { defaultRandom } from '@home/shared';
import { nobleCipher, type Cipher } from './dataCrypto';
import type { Kv } from './kv';
import { DEFAULT_META, makeSecretKv, metaCache, randomKid, type SecurityLevel, type VaultMeta } from './vaultCore';

/**
 * 網頁版加密區（#56）：資料加密金鑰用 WebCrypto 產生 **不可匯出（non-extractable）** 的 CryptoKey，存在 IndexedDB；
 * 機密密文存 IndexedDB，localStorage 只放密文；自備金鑰沒勾「記住」時存 sessionStorage（密文，關閉分頁即清除）。
 * 限制：不可匯出只防「把金鑰複製走」，同網域的惡意腳本或擴充功能仍能叫用金鑰解密 → 網頁版標示「較不安全」。
 * 非安全來源（http 區網 IP，沒有 crypto.subtle）退回純 JS、金鑰原始值存 IndexedDB；沒有 IndexedDB 時金鑰只在記憶體。
 */
export const platform = 'web' as const;

const DB = 'home-vault';
const STORES = ['meta', 'secrets'] as const;
type StoreName = (typeof STORES)[number];

let dbp: Promise<IDBDatabase | null> | null = null;
function openDb(): Promise<IDBDatabase | null> {
  return (dbp ??= new Promise((resolve) => {
    try {
      const idb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
      if (!idb) return resolve(null);
      const req = idb.open(DB, 1);
      req.onupgradeneeded = () => { for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  }));
}

const memory: Record<StoreName, Map<string, unknown>> = { meta: new Map(), secrets: new Map() };

async function idb<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDb();
  if (!db) throw new Error('no idb');
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result as T);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
async function get<T>(store: StoreName, k: string): Promise<T | null> {
  if (!(await openDb())) return (memory[store].get(k) as T) ?? null;
  return ((await idb<T | undefined>(store, 'readonly', (s) => s.get(k))) ?? null) as T | null;
}
async function put(store: StoreName, k: string, v: unknown): Promise<void> {
  if (!(await openDb())) {
    if (v === null) memory[store].delete(k);
    else memory[store].set(k, v);
    return;
  }
  await idb(store, 'readwrite', (s) => (v === null ? s.delete(k) : s.put(v, k)));
}
async function keysOf(store: StoreName): Promise<string[]> {
  if (!(await openDb())) return [...memory[store].keys()];
  return (await idb<IDBValidKey[]>(store, 'readonly', (s) => s.getAllKeys())).map(String);
}

function subtleCipher(key: CryptoKey, kid: string): Cipher {
  const subtle = globalThis.crypto.subtle;
  return {
    kid,
    async seal(plain, aad) {
      const iv = defaultRandom(12);
      const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource }, key, plain as BufferSource));
      const out = new Uint8Array(12 + ct.length);
      out.set(iv, 0);
      out.set(ct, 12);
      return out;
    },
    async open(sealed, aad) {
      if (sealed.length < 28) throw new Error('密文長度不正確');
      return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: sealed.slice(0, 12) as BufferSource, additionalData: aad as BufferSource }, key, sealed.slice(12) as BufferSource));
    },
  };
}

interface DekRecord {
  v: 1;
  kid: string;
  /** 不可匯出的 CryptoKey（一般情況） */
  key?: CryptoKey;
  /** 非安全來源的退回作法：原始金鑰 */
  raw?: Uint8Array;
}

async function loadCipher(): Promise<Cipher> {
  const hasIdb = !!(await openDb());
  const subtle = globalThis.crypto?.subtle;
  let rec = await get<DekRecord>('meta', 'dek');
  if (!rec) {
    const kid = randomKid(defaultRandom);
    rec = subtle
      ? { v: 1, kid, key: await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) }
      : { v: 1, kid, raw: defaultRandom(32) };
    await put('meta', 'dek', rec);
    const back = await get<DekRecord>('meta', 'dek');
    if (!back || back.kid !== kid) throw new Error('加密金鑰寫入失敗');
  }
  const weak = !hasIdb ? '這個瀏覽器不能保存加密金鑰，關閉後資料會消失' : rec.raw ? '這個網址不是安全連線（HTTPS），加密金鑰無法鎖在瀏覽器內' : undefined;
  if (rec.key && subtle) return Object.assign(subtleCipher(rec.key, rec.kid), weak ? { weak } : {});
  if (rec.raw) return nobleCipher(rec.raw, rec.kid, defaultRandom, weak);
  throw new Error('無法開啟加密金鑰');
}

let cipher: Promise<Cipher> | null = null;
export function getCipher(): Promise<Cipher> {
  return (cipher ??= loadCipher().catch((e) => { cipher = null; throw e; }));
}

const meta = metaCache(
  async () => (await get<VaultMeta>('meta', 'state')) ?? DEFAULT_META,
  (m: VaultMeta) => put('meta', 'state', m),
);
export const readMeta = () => meta.read();
export const updateMeta = (patch: Partial<VaultMeta>) => meta.update(patch);

const idbSecrets: Kv = {
  get: (k) => get<string>('secrets', k),
  set: (k, v) => put('secrets', k, v),
  keys: () => keysOf('secrets'),
};

function sessionKv(): Kv {
  const mem = new Map<string, string>();
  const ss = (): Storage | null => {
    try {
      return globalThis.sessionStorage ?? null;
    } catch {
      return null;
    }
  };
  return {
    async get(k) { const s = ss(); return s ? s.getItem(`vault.${k}`) : mem.get(k) ?? null; },
    async set(k, v) {
      const s = ss();
      if (s) { if (v === null) s.removeItem(`vault.${k}`); else s.setItem(`vault.${k}`, v); }
      else if (v === null) mem.delete(k);
      else mem.set(k, v);
    },
    async keys() {
      const s = ss();
      if (!s) return [...mem.keys()];
      return Array.from({ length: s.length }, (_, i) => s.key(i)).filter((k): k is string => !!k && k.startsWith('vault.')).map((k) => k.slice(6));
    },
  };
}
const session = sessionKv();

export const secretKv = makeSecretKv({
  store: async () => idbSecrets,
  session: async () => session,
  cipher: getCipher,
  rememberByok: async () => (await meta.read()).rememberByok === true,
});

/** 「加強」等級（#57）只限手機版：網頁沒有綁生物辨識的金鑰保存區 */
export async function canUseAuthLevel(): Promise<boolean> {
  return false;
}
export async function setDekProtection(_level: SecurityLevel): Promise<void> { // eslint-disable-line @typescript-eslint/no-unused-vars
  throw new Error('網頁版只能使用「標準」');
}
export async function resetDek(): Promise<void> {
  throw new Error('網頁版不需要重設');
}
export const authItemName = 'vault.dek.auth';
