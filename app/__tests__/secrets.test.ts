import { generateKey, fromBase64Url } from '@home/shared';
import * as fs from 'fs';
import * as path from 'path';
import { convertKv, isSealed, makeSealedKv, nobleCipher, openString, sealString, type Cipher } from '../src/data/dataCrypto';
import type { Kv } from '../src/data/kv';
import { opRows, opStore } from '../src/data/opstore.native';
import { persist, plainKv } from '../src/data/persist';
import { loadProfile, resetProfileCache, saveProfile } from '../src/data/profileStore';
import { clearHouseholdLocal, convertData, getSecurityState, levelProblem, prepareSecurity, readSecret, setAppLock, setSecurityLevel, writeSecret } from '../src/data/secrets';
import { isSecretKey } from '../src/data/secretKeys';
import { vaultTable } from '../src/data/db.native';
import { makeSecretKv } from '../src/data/vaultCore';

const rnd = (n: number) => { const a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = Math.floor(Math.random() * 256); return a; };
const key = () => fromBase64Url(generateKey(rnd));
function memKv(): Kv & { m: Map<string, string> } {
  const m = new Map<string, string>();
  return {
    m,
    async get(k) { return m.get(k) ?? null; },
    async set(k, v) { if (v === null) m.delete(k); else m.set(k, v); },
    async keys() { return [...m.keys()]; },
    async cas(k, e, n) { if (m.get(k) !== e) return false; m.set(k, n); return true; },
  };
}
const raw = async (k: string) => (await plainKv()).get(k);

describe('本機資料加密格式（#56）', () => {
  const c = nobleCipher(key(), 'kid1', rnd);

  it('加密後解得回來；明文不出現在密文裡', async () => {
    const v = await sealString(c, '{"name":"醬油"}', 'd:item');
    expect(v.startsWith('enc1:kid1:')).toBe(true);
    expect(v).not.toContain('醬油');
    expect(await openString(c, v, 'd:item')).toBe('{"name":"醬油"}');
  });

  it('AAD 綁鍵名：密文搬到別的鍵解不開；換了金鑰（還原到新手機）當作沒有資料', async () => {
    const v = await sealString(c, 'secret', 'd:a');
    expect(await openString(c, v, 'd:b')).toBeNull();
    expect(await openString(nobleCipher(key(), 'kid2', rnd), v, 'd:a')).toBeNull();
    expect(await openString(nobleCipher(key(), 'kid1', rnd), v, 'd:a')).toBeNull();
  });

  it('不是密文就原樣回傳（舊資料、基本等級）', async () => {
    expect(await openString(c, '{"a":1}', 'd:x')).toBe('{"a":1}');
  });
});

describe('就地轉換（可中斷重試、不遺失資料）', () => {
  const aad = (k: string) => `d:${k}`;

  it('中途失敗後重跑可以完成，所有值都還讀得到', async () => {
    const kv = memKv();
    for (let i = 0; i < 20; i++) kv.m.set(`k${i}`, JSON.stringify({ i }));
    const good = nobleCipher(key(), 'kid', rnd);
    let calls = 0;
    const flaky: Cipher = { ...good, seal: async (p, a) => { if (++calls === 8) throw new Error('程式被關掉'); return good.seal(p, a); } };
    await expect(convertKv(kv, flaky, 'encrypted', { aad })).rejects.toThrow('程式被關掉');
    const sealedCount = [...kv.m.values()].filter(isSealed).length;
    expect(sealedCount).toBe(7);
    const r = await convertKv(kv, good, 'encrypted', { aad });
    expect(r.converted).toBe(13);
    const s = makeSealedKv(async () => kv, { cipher: async () => good, mode: async () => 'encrypted', aad });
    for (let i = 0; i < 20; i++) expect(JSON.parse((await s.get(`k${i}`))!)).toEqual({ i });
    // 轉回不加密
    await convertKv(kv, good, 'plain', { aad });
    expect([...kv.m.values()].some(isSealed)).toBe(false);
    expect(JSON.parse(kv.m.get('k3')!)).toEqual({ i: 3 });
  });

  it('轉換期間 App 寫入的新值不會被舊值蓋掉', async () => {
    const kv = memKv();
    kv.m.set('profile', '{"seq":1}');
    const c = nobleCipher(key(), 'kid', rnd);
    const slow: Cipher = { ...c, seal: async (p, a) => { kv.m.set('profile', '{"seq":2}'); return c.seal(p, a); } };
    await convertKv(kv, slow, 'encrypted', { aad });
    expect(kv.m.get('profile')).toBe('{"seq":2}');
  });

  it('解不開的值保留原樣並計數，不會被刪掉', async () => {
    const kv = memKv();
    const other = nobleCipher(key(), 'old', rnd);
    kv.m.set('x', await sealString(other, 'v', 'd:x'));
    const r = await convertKv(kv, nobleCipher(key(), 'new', rnd), 'plain', { aad });
    expect(r.failed).toBe(1);
    expect(kv.m.get('x')!.startsWith('enc1:old:')).toBe(true);
  });

  it('機密鍵名不轉換（留給加密區搬）', async () => {
    const kv = memKv();
    kv.m.set('household.h1', '{"key":"k"}');
    kv.m.set('snapshot.h1', '{}');
    await convertKv(kv, nobleCipher(key(), 'kid', rnd), 'encrypted', { aad, skip: isSecretKey });
    expect(kv.m.get('household.h1')).toBe('{"key":"k"}');
    expect(isSealed(kv.m.get('snapshot.h1')!)).toBe(true);
  });
});

describe('一般快取與機密區', () => {
  beforeAll(() => prepareSecurity());

  it('一般快取寫入的是密文（標準等級），讀得回來', async () => {
    await persist.write('snapshot.h-enc', { data: { item: '洗衣精' } });
    const v = (await raw('snapshot.h-enc'))!;
    expect(v.startsWith('enc1:')).toBe(true);
    expect(v).not.toContain('洗衣精');
    expect(await persist.read('snapshot.h-enc')).toEqual({ data: { item: '洗衣精' } });
  });

  it('機密不能經由一般快取讀寫', async () => {
    await expect(persist.write('household.h1', { key: 'k' })).rejects.toThrow('機密');
    await expect(persist.read('ai.online')).rejects.toThrow('機密');
    await expect(persist.write('device.keys', {})).rejects.toThrow('機密');
    await expect(persist.write('device.access', { a: 1 })).resolves.toBeUndefined();
  });

  it('機密存進加密區（密文），一般快取沒有明文', async () => {
    await writeSecret('ai.online', { enabled: true, apiKey: 'sk-test-12345678' });
    expect(await raw('ai.online')).toBeNull();
    const sealed = (await vaultTable.get('ai.online'))!;
    expect(sealed.startsWith('enc1:')).toBe(true);
    expect(sealed).not.toContain('sk-test');
    expect(await readSecret('ai.online')).toEqual({ enabled: true, apiKey: 'sk-test-12345678' });
    await writeSecret('ai.online', null);
    expect(await vaultTable.get('ai.online')).toBeNull();
    expect(await readSecret('ai.online')).toBeNull();
  });

  it('遷移：舊版明文機密搬進加密區並刪掉明文', async () => {
    const kv = await plainKv();
    await kv.set('household.h-old', JSON.stringify({ key: 'K1', epoch: 1, sync: { kind: 'relay', url: 'http://x', token: 'tok-1234567890abcdef' } }));
    await kv.set('life.keys', JSON.stringify({ tdx: { clientId: 'id', clientSecret: 'sec' } }));
    await prepareSecurity();
    expect(await kv.get('household.h-old')).toBeNull();
    expect(await kv.get('life.keys')).toBeNull();
    expect(await readSecret<{ key: string }>('household.h-old')).toMatchObject({ key: 'K1' });
    expect(await readSecret('life.keys')).toEqual({ tdx: { clientId: 'id', clientSecret: 'sec' } });
  });

  it('遷移中斷：加密區寫不進去時保留明文，下次再搬', async () => {
    const kv = await plainKv();
    await kv.set('gdrive.auth', JSON.stringify({ accessToken: 'ya29.token' }));
    const set = vaultTable.set;
    vaultTable.set = async () => { throw new Error('忙碌'); };
    await prepareSecurity();
    expect(await kv.get('gdrive.auth')).toBe(JSON.stringify({ accessToken: 'ya29.token' }));
    vaultTable.set = set;
    await prepareSecurity();
    expect(await kv.get('gdrive.auth')).toBeNull();
    expect(await readSecret('gdrive.auth')).toEqual({ accessToken: 'ya29.token' });
  });

  it('profile：裝置私鑰與個人帳金鑰拆進加密區，舊版明文搬完後刪除', async () => {
    resetProfileCache();
    const kv = await plainKv();
    const legacy = { deviceId: 'd1', memberId: 'm1', householdId: 'h1', seq: 3, keys: { privateKey: 'PRIV-abcdefghijklmnop', publicKey: 'PUB' }, personalKey: 'PK-abcdefghijklmnop' };
    await kv.set('profile', JSON.stringify(legacy));
    const p = await loadProfile();
    expect(p).toEqual(legacy);
    const stored = (await kv.get('profile'))!;
    expect(stored).not.toContain('PRIV-');
    expect(stored).not.toContain('PK-');
    expect(await persist.read('profile')).toEqual({ deviceId: 'd1', memberId: 'm1', householdId: 'h1', seq: 3 });
    await saveProfile({ ...p!, seq: 4 });
    resetProfileCache();
    expect(await loadProfile()).toEqual({ ...legacy, seq: 4 });
  });

  it('變更紀錄的內容加密存放，讀取時解密', async () => {
    const op = { id: 'op-1', device: 'd1', seq: 1, hlc: '0001', author: 'm1', entity: 'item', entityId: 'i1', kind: 'create' as const, fields: { name: '咖啡豆' } };
    await opStore.append('h-ops', [op]);
    const rows = await opRows('h-ops');
    expect(rows[0].body.startsWith('enc1:')).toBe(true);
    expect(rows[0].body).not.toContain('咖啡豆');
    expect(await opStore.load('h-ops')).toEqual([op]);
  });

  it('切換到「基本」：資料改成明文、機密仍加密；切回「標準」再加密', async () => {
    await persist.write('snapshot.h-level', { v: '牙膏' });
    await opStore.append('h-level', [{ id: 'op-l', device: 'd', seq: 1, hlc: '1', author: 'm', entity: 'item', entityId: 'x', kind: 'create', fields: { name: '牙膏' } }]);
    await writeSecret('household.h-level', { key: 'KEY-level' });
    await setSecurityLevel('basic', { sync: 'relay' });
    expect(await raw('snapshot.h-level')).toBe(JSON.stringify({ v: '牙膏' }));
    expect((await opRows('h-level'))[0].body).toContain('牙膏');
    expect((await vaultTable.get('household.h-level'))!.startsWith('enc1:')).toBe(true);
    expect(await getSecurityState()).toMatchObject({ level: 'basic', dataMode: 'plain', done: true });
    // 基本等級寫入的新資料也是明文
    await persist.write('device.access', { aiOnline: false });
    expect(await raw('device.access')).toBe(JSON.stringify({ aiOnline: false }));
    await setSecurityLevel('standard', { sync: 'relay' });
    expect((await raw('snapshot.h-level'))!.startsWith('enc1:')).toBe(true);
    expect((await raw('device.access'))!.startsWith('enc1:')).toBe(true);
    expect((await opRows('h-level'))[0].body.startsWith('enc1:')).toBe(true);
    expect(await persist.read('snapshot.h-level')).toEqual({ v: '牙膏' });
    expect(await getSecurityState()).toMatchObject({ level: 'standard', dataMode: 'encrypted', done: true });
  });

  it('切換到「加強」（#57）：資料加密金鑰改存需要生物辨識的位置、App 鎖改成開 App 時；切回「標準」資料都還在', async () => {
    await persist.write('snapshot.h-enh', { v: '洗髮精' });
    await writeSecret('household.h-enh', { key: 'KEY-enh' });
    await setSecurityLevel('enhanced', { sync: 'relay' });
    expect(await getSecurityState()).toMatchObject({ level: 'enhanced', dataMode: 'encrypted', done: true, pendingLevel: null, appLock: { mode: 'app', timeoutMin: 5 } });
    expect(await readSecret('household.h-enh')).toEqual({ key: 'KEY-enh' });
    await expect(setAppLock(null)).rejects.toThrow('加強');
    await setSecurityLevel('standard', { sync: 'relay' });
    expect(await getSecurityState()).toMatchObject({ level: 'standard', pendingLevel: null });
    expect(await persist.read('snapshot.h-enh')).toEqual({ v: '洗髮精' });
    expect(await readSecret('household.h-enh')).toEqual({ key: 'KEY-enh' });
    await setAppLock(null);
    expect((await getSecurityState()).appLock).toBeNull();
  });

  it('切換中斷：寫入模式已改，重跑轉換即完成', async () => {
    await persist.write('snapshot.h-int', { v: 1 });
    const kv = await plainKv();
    const keys = kv.keys!;
    kv.keys = async () => { throw new Error('被關掉'); };
    await expect(setSecurityLevel('basic', { sync: null })).rejects.toThrow('被關掉');
    expect(await getSecurityState()).toMatchObject({ level: 'basic', dataMode: 'plain', done: false });
    kv.keys = keys;
    await convertData();
    expect(await raw('snapshot.h-int')).toBe('{"v":1}');
    expect((await getSecurityState()).done).toBe(true);
    await setSecurityLevel('standard', { sync: null });
  });

  it('離開家庭：機密、快照、變更紀錄都清掉', async () => {
    await writeSecret('household.h-leave', { key: 'K' });
    await persist.write('snapshot.h-leave', { a: 1 });
    await opStore.append('h-leave', [{ id: 'op-x', device: 'd', seq: 1, hlc: '1', author: 'm', entity: 'item', entityId: 'x', kind: 'create' }]);
    await clearHouseholdLocal('h-leave');
    expect(await readSecret('household.h-leave')).toBeNull();
    expect(await vaultTable.get('household.h-leave')).toBeNull();
    expect(await raw('snapshot.h-leave')).toBeNull();
    expect(await opStore.load('h-leave')).toEqual([]);
  });
});

describe('安全等級規則（#59）', () => {
  it('開放基本、標準、加強（#57）、最高；網頁只能標準；雲端硬碟同步不能選基本', () => {
    expect(levelProblem('standard', { platform: 'native', sync: 'gdrive' })).toBeNull();
    expect(levelProblem('basic', { platform: 'native', sync: 'relay' })).toBeNull();
    expect(levelProblem('basic', { platform: 'native', sync: null })).toBeNull();
    expect(levelProblem('basic', { platform: 'native', sync: 'gdrive' })).toMatch('雲端硬碟');
    expect(levelProblem('basic', { platform: 'web', sync: null })).toMatch('網頁版');
    expect(levelProblem('enhanced', { platform: 'native', sync: null })).toBeNull();
    expect(levelProblem('highest', { platform: 'native', sync: null })).toBeNull();
    expect(levelProblem('highest', { platform: 'web', sync: null })).toMatch('網頁版');
  });
});

describe('網頁版自備金鑰：預設只存本次工作階段', () => {
  it('沒勾記住存 session；勾了存 IndexedDB；其他機密一律存 IndexedDB', async () => {
    const store = memKv();
    const session = memKv();
    let remember = false;
    const c = nobleCipher(key(), 'kid', rnd);
    const kv = makeSecretKv({ store: async () => store, session: async () => session, cipher: async () => c, rememberByok: async () => remember });
    await kv.set('ai.online', '{"apiKey":"sk-1"}');
    expect(store.m.has('ai.online')).toBe(false);
    expect(isSealed(session.m.get('ai.online')!)).toBe(true);
    expect(await kv.get('ai.online')).toBe('{"apiKey":"sk-1"}');
    await kv.set('household.h', '{"key":"k"}');
    expect(store.m.has('household.h')).toBe(true);
    remember = true;
    await kv.set('ai.online', '{"apiKey":"sk-1"}');
    expect(session.m.has('ai.online')).toBe(false);
    expect(isSealed(store.m.get('ai.online')!)).toBe(true);
  });

  it('舊版直接存在 SecureStore 的機密（PR #54）第一次讀取時搬過來', async () => {
    const store = memKv();
    const legacy = new Map([['life.keys', '{"tdx":1}']]);
    const kv = makeSecretKv({ store: async () => store, cipher: async () => nobleCipher(key(), 'kid', rnd), legacy: { get: async (k) => legacy.get(k) ?? null, remove: async (k) => void legacy.delete(k) } });
    expect(await kv.get('life.keys')).toBe('{"tdx":1}');
    expect(legacy.size).toBe(0);
    expect(isSealed(store.m.get('life.keys')!)).toBe(true);
  });
});

describe('防呆：其他模組不得直接讀寫機密', () => {
  const src = path.join(__dirname, '../src');
  const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []));
  const SECRET_LITERAL = /persist\.(read|write)(<[^>]*>)?\(\s*(['"`])(household\.|device\.keys|device\.personalKey|ai\.online|life\.keys|gdrive\.auth|life\.entitlement)/;
  const SECRET_CONST = /persist\.(read|write)(<[^>]*>)?\(\s*(secretKey\(|LIFE_KEYS_KEY|ENTITLEMENT_KEY|DEVICE_KEYS|DEVICE_PERSONAL_KEY)/;
  const ALLOWED_RAW = new Set(['kv.ts', 'persist.ts', 'persist.native.ts', 'db.native.ts', 'opstore.ts', 'secure.ts', 'secure.native.ts', 'secureCore.ts', 'secrets.ts', 'vault.ts', 'vault.native.ts', 'vaultCore.ts']);

  it('沒有用 persist 存取機密鍵名', () => {
    const bad = files(src).filter((f) => { const s = fs.readFileSync(f, 'utf8'); return SECRET_LITERAL.test(s) || SECRET_CONST.test(s); });
    expect(bad.map((f) => path.relative(src, f))).toEqual([]);
  });

  it('只有資料層可以碰原始儲存（localStorage、webKv、plainKv、SecureStore）', () => {
    const bad = files(src).filter((f) => !ALLOWED_RAW.has(path.basename(f))).filter((f) => /\bwebKv\b|\bplainKv\b|expo-secure-store|\blocalStorage\b|\bsessionStorage\b/.test(fs.readFileSync(f, 'utf8')));
    expect(bad.map((f) => path.relative(src, f))).toEqual([]);
  });
});
