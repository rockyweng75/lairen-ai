import { legacyChain, makeSecure, secureKeyName, type SecureKv } from '../src/data/secureCore';
import type { Kv } from '../src/data/kv';

function stores() {
  const enc = new Map<string, string>();
  const plain = new Map<string, string>();
  const secureKv: SecureKv & { broken?: boolean } = {
    async get(k) { if (secureKv.broken) throw new Error('無法解開'); return enc.get(k) ?? null; },
    async set(k, v) { if (secureKv.broken) throw new Error('無法寫入'); if (v === null) enc.delete(k); else enc.set(k, v); },
  };
  const plainKv: Kv = {
    async get(k) { return plain.get(k) ?? null; },
    async set(k, v) { if (v === null) plain.delete(k); else plain.set(k, v); },
  };
  return { enc, plain, secureKv, s: makeSecure(async () => secureKv, async () => plainKv) };
}

describe('機密資料加密保存', () => {
  it('寫入加密區，不留明文', async () => {
    const { enc, plain, s } = stores();
    plain.set('life.keys', '{"tdx":{"clientId":"old"}}');
    await s.write('life.keys', { tdx: { clientId: 'id', clientSecret: 'sec' } });
    expect(JSON.parse(enc.get('life.keys')!)).toEqual({ tdx: { clientId: 'id', clientSecret: 'sec' } });
    expect(plain.has('life.keys')).toBe(false);
    expect(await s.read('life.keys')).toEqual({ tdx: { clientId: 'id', clientSecret: 'sec' } });
  });

  it('舊版明文：第一次讀取搬進加密區並刪掉明文', async () => {
    const { enc, plain, s } = stores();
    plain.set('household.h1', '{"key":"k","epoch":1}');
    expect(await s.read('household.h1')).toEqual({ key: 'k', epoch: 1 });
    expect(enc.get('household.h1')).toBe('{"key":"k","epoch":1}');
    expect(plain.has('household.h1')).toBe(false);
  });

  it('加密區讀不出來（例如備份還原到新手機）：當作沒有資料，App 不會壞', async () => {
    const { secureKv, s } = stores();
    secureKv.broken = true;
    expect(await s.read('ai.online')).toBeNull();
  });

  it('加密區暫時寫不進去：保留明文下次再搬', async () => {
    const { secureKv, plain, s } = stores();
    plain.set('gdrive.auth', '{"accessToken":"a"}');
    const set = secureKv.set;
    secureKv.set = async () => { throw new Error('忙碌'); };
    expect(await s.read('gdrive.auth')).toEqual({ accessToken: 'a' });
    expect(plain.has('gdrive.auth')).toBe(true);
    secureKv.set = set;
  });

  it('刪除：加密區與明文都清掉', async () => {
    const { enc, plain, s } = stores();
    enc.set('life.entitlement', '{}');
    plain.set('life.entitlement', '{}');
    await s.write('life.entitlement', null);
    expect(enc.size + plain.size).toBe(0);
  });

  it('鍵名只留加密區允許的字元', () => {
    expect(secureKeyName('household.0a1b-2c')).toBe('household.0a1b-2c');
    expect(secureKeyName('a/b:c d')).toBe('a_b_c_d');
  });
});

describe('從 PR #54 版本升級（機密直存在 expo-secure-store）', () => {
  function setup() {
    const vault = new Map<string, string>();
    const plain = new Map<string, string>();
    const old = new Map<string, string>();
    const vaultKv: SecureKv = { async get(k) { return vault.get(k) ?? null; }, async set(k, v) { if (v === null) vault.delete(k); else vault.set(k, v); } };
    const plainKv: Kv = { async get(k) { return plain.get(k) ?? null; }, async set(k, v) { if (v === null) plain.delete(k); else plain.set(k, v); } };
    const oldKv: SecureKv = { async get(k) { return old.get(k) ?? null; }, async set(k, v) { if (v === null) old.delete(k); else old.set(k, v); } };
    const s = makeSecure(async () => vaultKv, legacyChain(async () => plainKv, async () => oldKv));
    return { vault, plain, old, s };
  }

  it('舊 expo-secure-store 的家庭金鑰搬進加密區並刪掉舊值', async () => {
    const { vault, old, s } = setup();
    old.set(secureKeyName('household.h1'), '{"key":"k","epoch":1}');
    expect(await s.read('household.h1')).toEqual({ key: 'k', epoch: 1 });
    expect(JSON.parse(vault.get(secureKeyName('household.h1'))!)).toEqual({ key: 'k', epoch: 1 });
    expect(old.has(secureKeyName('household.h1'))).toBe(false);
  });

  it('明文優先於舊加密區；兩邊都沒有回傳 null', async () => {
    const { plain, old, s } = setup();
    plain.set('ai.online', '{"provider":"a"}');
    old.set('ai.online', '{"provider":"b"}');
    expect(await s.read('ai.online')).toEqual({ provider: 'a' });
    expect(await s.read('life.keys')).toBeNull();
  });

  it('不會讀取或刪除加密區自己的 vault.* 項目', async () => {
    const { old, s } = setup();
    old.set('vault.dek', 'DEK');
    expect(await s.read('vault.dek')).toBeNull();
    await s.write('vault.dek', null);
    expect(old.get('vault.dek')).toBe('DEK');
  });
});
