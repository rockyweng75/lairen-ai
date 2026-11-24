import { defaultRandom, fromBase64Url, toBase64Url } from '@home/shared';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { nobleCipher, type Cipher } from './dataCrypto';
import { vaultTable } from './db.native';
import { secureKeyName } from './secureCore';
import { DEFAULT_META, makeSecretKv, metaCache, randomKid, type SecurityLevel, type VaultMeta } from './vaultCore';
import { DEK_AUTH_ITEM, makeDekStore, type DekBackend } from './dekStore';

/**
 * 手機版加密區（#56）：資料加密金鑰（DEK）存在 expo-secure-store（Android Keystore 包裝，不可匯出、不跟備份）。
 * SecureStore 只放 DEK 與 meta（避開大小限制）；機密以 DEK 加密後存 SQLite 的 vault 表。
 * 測試環境用記憶體。
 */
export const platform = 'native' as const;

interface Store {
  get(k: string, auth?: boolean): Promise<string | null>;
  set(k: string, v: string, auth?: boolean): Promise<void>;
  remove(k: string): Promise<void>;
}
const mem = new Map<string, string>();
const memoryStore: Store = {
  async get(k) { return mem.get(k) ?? null; },
  async set(k, v) { mem.set(k, v); },
  async remove(k) { mem.delete(k); },
};
/** 加強等級（#57）：requireAuthentication 讓 Keystore 金鑰要通過生物辨識才能用 */
const authOpts = (auth?: boolean): SecureStore.SecureStoreOptions | undefined =>
  auth ? { requireAuthentication: true, authenticationPrompt: '解鎖來人 AI' } : undefined;
const secureStore: Store = {
  get: (k, auth) => SecureStore.getItemAsync(k, authOpts(auth)),
  set: (k, v, auth) => SecureStore.setItemAsync(k, v, authOpts(auth)),
  remove: (k) => SecureStore.deleteItemAsync(k),
};
const store = () => (process.env.NODE_ENV === 'test' ? memoryStore : secureStore);

const DEK_ITEM = 'vault.dek';
const META_ITEM = 'vault.meta';
const random = (n: number) => (typeof Crypto.getRandomBytes === 'function' ? Crypto.getRandomBytes(n) : defaultRandom(n));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 讀取失敗（不是「沒有」）時重試 3 次後放棄，不重建金鑰，避免把現有資料變成解不開；加強等級的驗證取消不重試 */
const backend: DekBackend = {
  async get(k, auth) {
    if (auth) return store().get(k, true);
    let last: unknown;
    for (let i = 0; i < 3; i++) {
      try {
        return await store().get(k);
      } catch (e) {
        last = e;
        await sleep(150 * (i + 1));
      }
    }
    throw new Error(`無法開啟加密金鑰：${last instanceof Error ? last.message : String(last)}`);
  },
  set: (k, v, auth) => store().set(k, v, auth),
  remove: (k) => store().remove(k),
};

const meta = metaCache(
  async () => {
    const raw = await store().get(META_ITEM);
    return raw ? JSON.parse(raw) : DEFAULT_META;
  },
  (m: VaultMeta) => store().set(META_ITEM, JSON.stringify(m)),
);
export const readMeta = () => meta.read();
export const updateMeta = (patch: Partial<VaultMeta>) => meta.update(patch);

const newDek = () => JSON.stringify({ v: 1, kid: randomKid(random), key: toBase64Url(random(32)) });
const dek = makeDekStore(backend, meta, newDek);
const toCipher = (raw: string): Cipher => {
  const { kid, key } = JSON.parse(raw) as { kid: string; key: string };
  return nobleCipher(fromBase64Url(key), kid, random);
};

let rawDek: string | null = null;
let cipher: Promise<Cipher> | null = null;
/** 資料加密金鑰；加強等級第一次取用會跳生物辨識，之後留在記憶體直到 App 結束 */
export function getCipher(): Promise<Cipher> {
  return (cipher ??= dek.load().then((raw) => { rawDek = raw; return toCipher(raw); }).catch((e) => { cipher = null; throw e; }));
}

/** 這台能不能用「加強」：手機有設定生物辨識 */
export async function canUseAuthLevel(): Promise<boolean> {
  if (process.env.NODE_ENV === 'test') return true;
  try { return SecureStore.canUseBiometricAuthentication(); } catch { return false; }
}

/** 切換資料加密金鑰保存方式（標準 ↔ 加強）；加強會跳生物辨識（寫入後讀回確認） */
export async function setDekProtection(level: SecurityLevel): Promise<void> {
  await getCipher();
  await dek.switchTo(level, rawDek!);
}

/** 金鑰失效後重設（舊資料解不開，當作沒有）；回到標準等級 */
export async function resetDek(): Promise<void> {
  rawDek = await dek.reset();
  cipher = Promise.resolve(toCipher(rawDek));
}
export const authItemName = DEK_AUTH_ITEM;

export const secretKv = makeSecretKv({
  store: async () => vaultTable,
  cipher: getCipher,
  // PR #54 的版本把機密直接存在 SecureStore：讀到時搬進 vault 表
  legacy: {
    get: (k) => (k === DEK_ITEM || k === META_ITEM || k === DEK_AUTH_ITEM ? Promise.resolve(null) : store().get(secureKeyName(k))),
    remove: (k) => store().remove(secureKeyName(k)),
  },
});
