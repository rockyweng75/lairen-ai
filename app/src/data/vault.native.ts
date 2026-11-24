import { defaultRandom, fromBase64Url, toBase64Url } from '@home/shared';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { nobleCipher, type Cipher } from './dataCrypto';
import { vaultTable } from './db.native';
import { secureKeyName } from './secureCore';
import { DEFAULT_META, makeSecretKv, metaCache, randomKid, type VaultMeta } from './vaultCore';

/**
 * 手機版加密區（#56）：資料加密金鑰（DEK）存在 expo-secure-store（Android Keystore 包裝，不可匯出、不跟備份）。
 * SecureStore 只放 DEK 與 meta（避開大小限制）；機密以 DEK 加密後存 SQLite 的 vault 表。
 * 測試環境用記憶體。
 */
export const platform = 'native' as const;

interface Store {
  get(k: string): Promise<string | null>;
  set(k: string, v: string): Promise<void>;
  remove(k: string): Promise<void>;
}
const mem = new Map<string, string>();
const memoryStore: Store = {
  async get(k) { return mem.get(k) ?? null; },
  async set(k, v) { mem.set(k, v); },
  async remove(k) { mem.delete(k); },
};
const secureStore: Store = {
  get: (k) => SecureStore.getItemAsync(k),
  set: (k, v) => SecureStore.setItemAsync(k, v),
  remove: (k) => SecureStore.deleteItemAsync(k),
};
const store = () => (process.env.NODE_ENV === 'test' ? memoryStore : secureStore);

const DEK_ITEM = 'vault.dek';
const META_ITEM = 'vault.meta';
const random = (n: number) => (typeof Crypto.getRandomBytes === 'function' ? Crypto.getRandomBytes(n) : defaultRandom(n));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function readDekItem(): Promise<string | null> {
  let last: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      return await store().get(DEK_ITEM);
    } catch (e) {
      last = e;
      await sleep(150 * (i + 1));
    }
  }
  // 讀取失敗（不是「沒有」）時不重建金鑰，避免把現有資料變成解不開
  throw new Error(`無法開啟加密金鑰：${last instanceof Error ? last.message : String(last)}`);
}

async function loadCipher(): Promise<Cipher> {
  let raw = await readDekItem();
  if (raw === null) {
    const item = JSON.stringify({ v: 1, kid: randomKid(random), key: toBase64Url(random(32)) });
    await store().set(DEK_ITEM, item);
    raw = await store().get(DEK_ITEM);
    if (raw !== item) throw new Error('加密金鑰寫入失敗');
  }
  const { kid, key } = JSON.parse(raw) as { kid: string; key: string };
  return nobleCipher(fromBase64Url(key), kid, random);
}

let cipher: Promise<Cipher> | null = null;
export function getCipher(): Promise<Cipher> {
  return (cipher ??= loadCipher().catch((e) => { cipher = null; throw e; }));
}

const meta = metaCache(
  async () => {
    const raw = await store().get(META_ITEM);
    return raw ? JSON.parse(raw) : DEFAULT_META;
  },
  (m: VaultMeta) => store().set(META_ITEM, JSON.stringify(m)),
);
export const readMeta = () => meta.read();
export const updateMeta = (patch: Partial<VaultMeta>) => meta.update(patch);

export const secretKv = makeSecretKv({
  store: async () => vaultTable,
  cipher: getCipher,
  // PR #54 的版本把機密直接存在 SecureStore：讀到時搬進 vault 表
  legacy: {
    get: (k) => (k === DEK_ITEM || k === META_ITEM ? Promise.resolve(null) : store().get(secureKeyName(k))),
    remove: (k) => store().remove(secureKeyName(k)),
  },
});
