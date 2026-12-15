import { derToCompact, generateDeviceKeyPair, generateSoftwareIdentity, identityMap, softwareSigner, verifyIdentity, type DeviceIdentity } from '@home/shared';
import { p256 } from '@noble/curves/nist.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { createHardwareIdentity, hardwareIdentityLost, loadIdentitySigner, readStoredIdentity, removeIdentity, setIdentityBackend, type IdentityBackend } from '../src/data/identity';
import { getSecurityState, isDowngrade, LEVEL_INFO, levelProblem, readSecret, setAppLock, setSecurityLevel, writeSecret } from '../src/data/secrets';
import { persist } from '../src/data/persist';
import { mutations } from '../src/data/mutations';

/** 安全晶片替身：軟體 P-256，介面與原生模組相同（簽章回傳 DER） */
function fakeChip(opts: { supported?: boolean; fail?: boolean } = {}) {
  const keys = new Map<string, ReturnType<typeof generateSoftwareIdentity>>();
  const calls: string[] = [];
  const chip: IdentityBackend & { keys: typeof keys; calls: string[] } = {
    keys, calls,
    support: () => (opts.supported === false ? { supported: false, strongBox: false, reason: '這支手機沒有硬體金鑰庫' } : { supported: true, strongBox: true, reason: null }),
    async generate(alias, challenge) {
      calls.push(`generate:${challenge.length}`);
      if (opts.fail) throw new Error('金鑰庫錯誤');
      const k = generateSoftwareIdentity();
      keys.set(alias, k);
      return { sign: k.sign, agree: k.agree, signChain: ['leaf', 'root'], agreeChain: ['leaf2', 'root'], strongBox: true };
    },
    has: (alias) => keys.has(alias),
    async sign(alias, data) {
      calls.push('sign');
      return p256.sign(sha256(data), Buffer.from(keys.get(alias)!.signPriv, 'base64url'), { prehash: false, format: 'der' });
    },
    async ecdh(alias, peer) {
      calls.push('ecdh');
      return softwareSigner(keys.get(alias)!).ecdh(peer);
    },
    remove: (alias) => { keys.delete(alias); },
  };
  return chip;
}

const H = 'h59';
const dev = generateDeviceKeyPair();
const ctx = { householdId: H, member: 'm1', deviceId: 'd1', devicePub: dev.publicKey };
const members = [{ id: 'm1', devices: { d1: dev.publicKey } }];

afterEach(async () => {
  await removeIdentity().catch(() => undefined);
  setIdentityBackend(null);
});

describe('安全晶片身分金鑰（#59，原生介面替身）', () => {
  it('產生後身分紀錄自簽有效、附憑證鏈；加密區只存別名與公鑰', async () => {
    const chip = fakeChip();
    setIdentityBackend(chip);
    const rec = await createHardwareIdentity(ctx);
    expect(rec).toMatchObject({ member: 'm1', deviceId: 'd1', hw: true, strongBox: true, attest: { sign: ['leaf', 'root'], agree: ['leaf2', 'root'] } });
    expect(verifyIdentity(H, rec, members)).toBe(true);
    const stored = await readStoredIdentity();
    expect(stored).toEqual({ v: 1, kind: 'hardware', alias: 'lairen.identity', sign: rec.sign, agree: rec.agree, strongBox: true });
    expect(JSON.stringify(stored)).not.toContain('Priv');
    // challenge＝SHA-256（32 bytes）
    expect(chip.calls[0]).toBe('generate:32');
    const signer = (await loadIdentitySigner())!;
    expect(signer.hw).toBe(true);
    const peer = generateSoftwareIdentity();
    expect(await signer.ecdh(Buffer.from(peer.agree, 'base64url'))).toEqual(await softwareSigner(peer).ecdh(Buffer.from(rec.agree, 'base64url')));
  });

  it('晶片內的金鑰不見了（重設手機）：偵測得到，簽章介面為 null', async () => {
    const chip = fakeChip();
    setIdentityBackend(chip);
    await createHardwareIdentity(ctx);
    chip.keys.clear();
    setIdentityBackend(chip);
    expect(await hardwareIdentityLost()).toBe(true);
    expect(await loadIdentitySigner()).toBeNull();
  });

  it('產生失敗：加密區與晶片都不留東西', async () => {
    setIdentityBackend(fakeChip({ fail: true }));
    await expect(createHardwareIdentity(ctx)).rejects.toThrow('金鑰庫錯誤');
    expect(await readStoredIdentity()).toBeNull();
    setIdentityBackend(null);
    await expect(createHardwareIdentity(ctx)).rejects.toThrow('安全晶片模組');
  });

  it('DER 轉 r‖s', () => {
    const k = generateSoftwareIdentity();
    const der = p256.sign(sha256(new Uint8Array([1])), Buffer.from(k.signPriv, 'base64url'), { prehash: false, format: 'der' });
    expect(derToCompact(der)).toHaveLength(64);
  });

  it('身分紀錄只能登記這台自己的；null 欄位讀回視為沒有', async () => {
    setIdentityBackend(fakeChip());
    const rec = await createHardwareIdentity(ctx);
    expect(mutations.deviceIdentity(rec, { memberId: 'm2', deviceId: 'd1' })).toMatch('只能登記');
    const m = mutations.deviceIdentity({ ...rec, strongBox: undefined, attest: undefined }, { memberId: 'm1', deviceId: 'd1' });
    if (typeof m === 'string') throw new Error(m);
    expect(m.ops[0]).toMatchObject({ entity: 'deviceIdentity', entityId: 'd1', fields: { strongBox: null, attest: null } });
    expect(JSON.stringify(m.ops)).not.toMatch(/Priv/);
    expect(Object.keys(identityMap(H, [rec], members))).toEqual(['d1']);
  });
});

describe('切換到「最高」（#59）', () => {
  const hooks = (published: DeviceIdentity[], removed: string[]) => ({
    publish: async () => { published.push(await createHardwareIdentity(ctx)); },
    unpublish: async () => { await removeIdentity(); removed.push('d1'); },
  });

  it('先產生並發布身分金鑰，再把資料加密金鑰綁生物辨識、App 鎖改成開 App 時；降級時刪除身分', async () => {
    setIdentityBackend(fakeChip());
    await persist.write('snapshot.h59', { v: '衛生紙' });
    await writeSecret('household.h59', { key: 'KEY-59' });
    const published: DeviceIdentity[] = [];
    const removed: string[] = [];
    await setSecurityLevel('highest', { sync: 'relay', identity: hooks(published, removed) });
    expect(published).toHaveLength(1);
    expect(await getSecurityState()).toMatchObject({ level: 'highest', dataMode: 'encrypted', done: true, pendingLevel: null, appLock: { mode: 'app' }, identityKind: 'hardware', identityLost: false });
    await expect(setAppLock(null)).rejects.toThrow('最高');
    expect(await readSecret('household.h59')).toEqual({ key: 'KEY-59' });
    // 最高 → 加強：保存位置相同，只改等級；身分金鑰刪除
    await setSecurityLevel('enhanced', { sync: 'relay', identity: hooks(published, removed) });
    expect(await getSecurityState()).toMatchObject({ level: 'enhanced', identityKind: null });
    expect(removed).toEqual(['d1']);
    // 加強 → 最高 → 標準
    await setSecurityLevel('highest', { sync: 'relay', identity: hooks(published, removed) });
    expect((await getSecurityState()).level).toBe('highest');
    await setSecurityLevel('standard', { sync: 'relay', identity: hooks(published, removed) });
    expect(await getSecurityState()).toMatchObject({ level: 'standard', identityKind: null });
    expect(await persist.read('snapshot.h59')).toEqual({ v: '衛生紙' });
    await setAppLock(null);
  });

  it('安全晶片產生失敗：等級與資料都不變', async () => {
    setIdentityBackend(fakeChip({ fail: true }));
    await expect(setSecurityLevel('highest', { sync: 'relay', identity: hooks([], []) })).rejects.toThrow('金鑰庫錯誤');
    expect(await getSecurityState()).toMatchObject({ level: 'standard', identityKind: null });
  });

  it('不能選的情況：沒有硬體金鑰庫、網頁版、還沒加入家庭', async () => {
    setIdentityBackend(fakeChip({ supported: false }));
    await expect(setSecurityLevel('highest', { sync: null, identity: hooks([], []) })).rejects.toThrow('硬體金鑰庫');
    setIdentityBackend(fakeChip());
    await expect(setSecurityLevel('highest', { sync: null })).rejects.toThrow('加入家庭');
    expect(levelProblem('highest', { platform: 'web', sync: null, identity: { supported: true, strongBox: false, reason: null } })).toMatch('網頁版');
    expect(levelProblem('highest', { platform: 'native', sync: null, biometric: false, identity: { supported: true, strongBox: false, reason: null } })).toMatch('指紋');
  });

  it('往下切需要先驗證；每個等級都寫出不可復原的情況', () => {
    expect(isDowngrade('highest', 'enhanced')).toBe(true);
    expect(isDowngrade('standard', 'basic')).toBe(true);
    expect(isDowngrade('standard', 'highest')).toBe(false);
    for (const info of Object.values(LEVEL_INFO)) {
      expect(info.available).toBe(true);
      expect(info.irreversible.length).toBeGreaterThan(5);
    }
  });
});
