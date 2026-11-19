import { describe, expect, it } from 'vitest';
import { webcrypto } from 'crypto';
import {
  generateDeviceKeyPair, generateKey, openJson, planPersonalKeyRotation, possessionProof, receivePersonalKey, receiveRotatedKeys, sealForDevice, sealJson, verifyPossession,
  type PersonalKeyGrant, type PersonalKeyProof, type PersonalKeyRing,
} from '../src';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;

const H = 'household-1';
/** 爸爸的手機、平板、筆電（都有個人帳金鑰 v1）；媽媽的手機 */
function family() {
  const dev = (id: string) => ({ id, keys: generateDeviceKeyPair() });
  const phone = dev('dad-phone');
  const tablet = dev('dad-tablet');
  const laptop = dev('dad-laptop');
  const mom = dev('mom-phone');
  const k1 = generateKey();
  const ring: PersonalKeyRing = { version: 1, keys: { 1: k1 } };
  const proof = (d: typeof phone, key = k1, member = 'dad', version = 1): PersonalKeyProof => ({ member, deviceId: d.id, publicKey: d.keys.publicKey, version, proof: possessionProof(key, { householdId: H, member, deviceId: d.id, publicKey: d.keys.publicKey, version }) });
  const devices = { [phone.id]: phone.keys.publicKey, [tablet.id]: tablet.keys.publicKey, [laptop.id]: laptop.keys.publicKey };
  return { phone, tablet, laptop, mom, k1, ring, proof, devices };
}
const plan = (f: ReturnType<typeof family>, extra: Partial<Parameters<typeof planPersonalKeyRotation>[0]> = {}) =>
  planPersonalKeyRotation({ householdId: H, member: 'dad', myDeviceId: f.phone.id, revoke: f.tablet.id, ring: f.ring, devices: f.devices, proofs: [f.proof(f.phone), f.proof(f.tablet), f.proof(f.laptop)], ...extra });

describe('移除裝置時輪換個人帳金鑰', () => {
  it('新版金鑰只封裝給本人其餘的裝置（不含被移除的），紀錄裡沒有金鑰明文', () => {
    const f = family();
    const r = plan(f);
    if (typeof r === 'string') throw new Error(r);
    expect(r.version).toBe(2);
    expect(r.grants.map((g) => [g.recipient, g.version])).toEqual([[f.laptop.id, 2]]);
    expect(r.missing).toEqual([]);
    expect(JSON.stringify(r.grants)).not.toContain(r.key);
    expect(JSON.stringify(r.grants)).not.toContain(f.k1);
  });

  it('移除後新個人帳只有剩下的裝置解得開；舊帳目仍可讀；被移除的平板與媽媽解不開', () => {
    const f = family();
    const r = plan(f);
    if (typeof r === 'string') throw new Error(r);
    const oldEntry = sealJson(f.k1, { note: '咖啡' });
    const newEntry = sealJson(r.key, { note: '書' });
    const recv = (d: typeof f.phone, member = 'dad') => receiveRotatedKeys({ householdId: H, member, deviceId: d.id, privateKey: d.keys.privateKey, grants: r.grants, ring: f.ring });
    const laptop = recv(f.laptop);
    expect(laptop.version).toBe(2);
    expect(openJson(laptop.keys[2], newEntry)).toEqual({ note: '書' });
    expect(openJson(laptop.keys[1], oldEntry)).toEqual({ note: '咖啡' });
    // 平板：沒有給它的封裝；就算拿別人的封裝也解不開
    expect(recv(f.tablet)).toBe(f.ring);
    expect(receiveRotatedKeys({ householdId: H, member: 'dad', deviceId: f.laptop.id, privateKey: f.tablet.keys.privateKey, grants: r.grants, ring: f.ring })).toBe(f.ring);
    expect(() => openJson(f.k1, newEntry)).toThrow();
    // 媽媽：沒有前一版金鑰，也不是收件人
    expect(receiveRotatedKeys({ householdId: H, member: 'mom', deviceId: f.mom.id, privateKey: f.mom.keys.privateKey, grants: r.grants, ring: { version: 0, keys: {} } }).keys).toEqual({});
  });

  it('非本人不能移除：不在自己的裝置清單、或是目前這台', () => {
    const f = family();
    expect(plan(f, { revoke: f.mom.id })).toBe('只能移除自己的裝置');
    expect(plan(f, { revoke: f.phone.id })).toBe('不能移除目前這台裝置');
    expect(plan(f, { ring: { version: 1, keys: {} } })).toBe('這台裝置沒有個人帳金鑰');
  });

  it('家人登記到我名下的裝置沒有持有證明，拿不到新金鑰（列為需要重新配對）', () => {
    const f = family();
    const devices = { ...f.devices, [f.mom.id]: f.mom.keys.publicKey };
    const fakeProof = f.proof(f.mom, generateKey()); // 媽媽不知道爸爸的金鑰，只能亂寫
    const r = plan(f, { devices, proofs: [f.proof(f.phone), f.proof(f.laptop), fakeProof] });
    if (typeof r === 'string') throw new Error(r);
    expect(r.grants.map((g) => g.recipient)).toEqual([f.laptop.id]);
    expect(r.missing).toEqual([f.mom.id]);
    // 公鑰被換掉的證明也不算
    const swapped = { ...f.proof(f.laptop), publicKey: f.mom.keys.publicKey };
    expect(verifyPossession(H, f.ring, swapped)).toBe(false);
  });

  it('家人塞假的新版金鑰給我的裝置：沒有前一版金鑰的 auth，不接受', () => {
    const f = family();
    const evil = generateKey();
    const forged: PersonalKeyGrant = { member: 'dad', recipient: f.laptop.id, publicKey: f.laptop.keys.publicKey, version: 2, sealed: sealForDevice(f.laptop.keys.publicKey, JSON.stringify({ key: evil, version: 2, auth: 'x' }), { householdId: H, member: 'dad', recipient: `${f.laptop.id}#v2` }) };
    expect(receiveRotatedKeys({ householdId: H, member: 'dad', deviceId: f.laptop.id, privateKey: f.laptop.keys.privateKey, grants: [forged], ring: f.ring })).toBe(f.ring);
  });

  it('連續輪換：離線的裝置依版本依序收下 v2、v3', () => {
    const f = family();
    const r2 = plan(f);
    if (typeof r2 === 'string') throw new Error(r2);
    const ring2: PersonalKeyRing = { version: 2, keys: { 1: f.k1, 2: r2.key } };
    const desktop = { id: 'dad-desktop', keys: generateDeviceKeyPair() };
    // 筆電已收到 v2 並寫了 v2 證明；手機再移除桌機（v3）
    const r3 = planPersonalKeyRotation({ householdId: H, member: 'dad', myDeviceId: f.phone.id, revoke: desktop.id, ring: ring2, devices: { [f.phone.id]: f.phone.keys.publicKey, [f.laptop.id]: f.laptop.keys.publicKey, [desktop.id]: desktop.keys.publicKey }, proofs: [f.proof(f.laptop, r2.key, 'dad', 2)] });
    if (typeof r3 === 'string') throw new Error(r3);
    const ring = receiveRotatedKeys({ householdId: H, member: 'dad', deviceId: f.laptop.id, privateKey: f.laptop.keys.privateKey, grants: [...r3.grants, ...r2.grants], ring: f.ring });
    expect(ring.version).toBe(3);
    expect(Object.keys(ring.keys)).toEqual(['1', '2', '3']);
  });

  it('版本化封裝不會被當成 #26 的配對轉交收下', () => {
    const f = family();
    const r = plan(f);
    if (typeof r === 'string') throw new Error(r);
    expect(receivePersonalKey({ householdId: H, member: 'dad', deviceId: f.laptop.id, privateKey: f.laptop.keys.privateKey, grants: r.grants })).toBeNull();
  });
});
