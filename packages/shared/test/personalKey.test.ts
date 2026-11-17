import { describe, expect, it } from 'vitest';
import { webcrypto } from 'crypto';
import {
  generateDeviceKeyPair, generateKey, generatePairingToken, openForDevice, openJson, pairingProof, planPersonalKeyGrants, receivePersonalKey, sealForDevice, sealJson,
  verifyClaim, PAIRING_TTL_MS, type DeviceClaim,
} from '../src';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;

const H = 'household-1';
const NOW = Date.parse('2026-11-17T02:00:00Z');

/** 爸爸的手機（有個人帳金鑰）、爸爸的平板（新裝置）、媽媽的手機 */
function family() {
  const dadPhone = { id: 'dad-phone', keys: generateDeviceKeyPair() };
  const dadTablet = { id: 'dad-tablet', keys: generateDeviceKeyPair() };
  const momPhone = { id: 'mom-phone', keys: generateDeviceKeyPair() };
  const personalKey = generateKey();
  const token = generatePairingToken(NOW);
  const claim = (dev: { id: string; keys: { publicKey: string } }, member: string, t = token.token): DeviceClaim => ({
    member, deviceId: dev.id, publicKey: dev.keys.publicKey, proof: pairingProof(t, { householdId: H, member, deviceId: dev.id, publicKey: dev.keys.publicKey }),
  });
  return { dadPhone, dadTablet, momPhone, personalKey, token, claim };
}

describe('sealed box', () => {
  it('只有收件裝置解得開，且綁定家庭、成員、收件裝置', () => {
    const a = generateDeviceKeyPair();
    const b = generateDeviceKeyPair();
    const ctx = { householdId: H, member: 'dad', recipient: 'a' };
    const sealed = sealForDevice(a.publicKey, 'secret-key', ctx);
    expect(openForDevice(a.privateKey, sealed, ctx)).toBe('secret-key');
    expect(() => openForDevice(b.privateKey, sealed, ctx)).toThrow();
    expect(() => openForDevice(a.privateKey, sealed, { ...ctx, member: 'mom' })).toThrow();
    expect(() => openForDevice(a.privateKey, sealed, { ...ctx, householdId: 'other' })).toThrow();
    expect(sealForDevice(a.publicKey, 'secret-key', ctx)).not.toBe(sealed); // 每次臨時金鑰不同
  });
});

describe('個人帳金鑰轉交', () => {
  it('同一成員兩台裝置都能解開個人帳；紀錄裡沒有金鑰明文', () => {
    const f = family();
    const entry = sealJson(f.personalKey, { amount: 520, note: '午餐' });
    const plan = planPersonalKeyGrants({ householdId: H, member: 'dad', myDeviceId: f.dadPhone.id, personalKey: f.personalKey, claims: [f.claim(f.dadTablet, 'dad')], grants: [], tokens: [f.token], now: NOW });
    expect(plan.grants).toHaveLength(1);
    expect(plan.used).toEqual([f.token.token]);
    const record = JSON.stringify(plan.grants);
    expect(record).not.toContain(f.personalKey);
    expect(record).not.toContain(f.token.token);
    const got = receivePersonalKey({ householdId: H, member: 'dad', deviceId: f.dadTablet.id, privateKey: f.dadTablet.keys.privateKey, grants: plan.grants });
    expect(got).toBe(f.personalKey);
    expect(openJson(got!, entry)).toEqual({ amount: 520, note: '午餐' });
  });

  it('其他成員解不開：拿不到封裝，也偷不到別人的封裝', () => {
    const f = family();
    const plan = planPersonalKeyGrants({ householdId: H, member: 'dad', myDeviceId: f.dadPhone.id, personalKey: f.personalKey, claims: [f.claim(f.dadTablet, 'dad')], grants: [], tokens: [f.token], now: NOW });
    expect(receivePersonalKey({ householdId: H, member: 'mom', deviceId: f.momPhone.id, privateKey: f.momPhone.keys.privateKey, grants: plan.grants })).toBeNull();
    // 媽媽把封裝改寫成給自己的裝置 id 也解不開
    const forged = plan.grants.map((g) => ({ ...g, recipient: f.momPhone.id }));
    expect(receivePersonalKey({ householdId: H, member: 'dad', deviceId: f.momPhone.id, privateKey: f.momPhone.keys.privateKey, grants: forged })).toBeNull();
  });

  it('沒有配對碼證明的新公鑰不封裝：家人把自己的公鑰登記到我名下也沒用', () => {
    const f = family();
    const fakeToken = generatePairingToken(NOW).token;
    const intruder = f.claim(f.momPhone, 'dad', fakeToken);
    const plan = planPersonalKeyGrants({ householdId: H, member: 'dad', myDeviceId: f.dadPhone.id, personalKey: f.personalKey, claims: [intruder], grants: [], tokens: [f.token], now: NOW });
    expect(plan.grants).toHaveLength(0);
    // 偷看到證明後換成自己的公鑰：證明綁公鑰，驗證不過
    const stolen = { ...f.claim(f.dadTablet, 'dad'), publicKey: f.momPhone.keys.publicKey };
    expect(verifyClaim(H, stolen, [f.token], NOW)).toBeNull();
  });

  it('配對碼過期、別的成員、自己這台、已封裝過的都略過；一個配對碼只用一次', () => {
    const f = family();
    const base = { householdId: H, member: 'dad', myDeviceId: f.dadPhone.id, personalKey: f.personalKey };
    expect(planPersonalKeyGrants({ ...base, claims: [f.claim(f.dadTablet, 'dad')], grants: [], tokens: [f.token], now: NOW + PAIRING_TTL_MS + 1 }).grants).toHaveLength(0);
    expect(planPersonalKeyGrants({ ...base, claims: [f.claim(f.momPhone, 'mom')], grants: [], tokens: [f.token], now: NOW }).grants).toHaveLength(0);
    expect(planPersonalKeyGrants({ ...base, claims: [f.claim(f.dadPhone, 'dad')], grants: [], tokens: [f.token], now: NOW }).grants).toHaveLength(0);
    const first = planPersonalKeyGrants({ ...base, claims: [f.claim(f.dadTablet, 'dad')], grants: [], tokens: [f.token], now: NOW });
    expect(planPersonalKeyGrants({ ...base, claims: [f.claim(f.dadTablet, 'dad')], grants: first.grants, tokens: [f.token], now: NOW }).grants).toHaveLength(0);
    const laptop = { id: 'dad-laptop', keys: generateDeviceKeyPair() };
    const two = planPersonalKeyGrants({ ...base, claims: [f.claim(f.dadTablet, 'dad'), f.claim(laptop, 'dad')], grants: [], tokens: [f.token], now: NOW });
    expect(two.grants.map((g) => g.recipient)).toEqual(['dad-tablet']);
  });
});
