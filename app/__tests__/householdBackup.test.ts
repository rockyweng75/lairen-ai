import { webcrypto } from 'crypto';
import { decryptBackup, encryptBackup, generateDeviceKeyPair, generateKey } from '@home/shared';
import { buildBackup, restorePlan } from '../src/data/householdBackup';
import type { Profile } from '../src/data/localStore';
import { personalKeysToTry, personalRing, type HouseholdSecret } from '../src/data/syncManager';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000001' }));

const FAST = { name: 'scrypt' as const, N: 2 ** 10, r: 8, p: 1 };

describe('加密匯出家庭金鑰：換手機還原（#56）', () => {
  const own = generateKey();
  const old: Profile = { deviceId: 'old-phone', memberId: 'dad', householdId: 'h1', seq: 9, keys: generateDeviceKeyPair(), personalKey: own };
  const sec: HouseholdSecret = {
    key: 'K2', epoch: 2, keys: { 1: 'K1', 2: 'K2' }, sync: { kind: 'relay', url: 'http://nas:8787', token: 'token-abcdefghijklmnop' },
    personalKey: 'P2', personalKeys: { 1: 'P1', 2: 'P2' }, personalVersion: 2,
    pairing: [{ token: 'pair-secret', expiresAt: '2099-01-01T00:00:00Z' } as never], alt: ['ALT'],
    pendingRotation: { epoch: 3, rotation: 'r', key: 'K3', sync: null },
  };

  it('備份含家庭金鑰環、同步設定、個人帳金鑰環；不含裝置私鑰、配對碼、待完成的換金鑰', () => {
    const b = buildBackup(old, sec, '甜蜜的家', new Date('2026-11-24T00:00:00Z'));
    expect(b).toMatchObject({ householdId: 'h1', memberId: 'dad', name: '甜蜜的家', key: 'K2', epoch: 2, keys: { 1: 'K1', 2: 'K2' }, personal: { version: 2, keys: { 1: 'P1', 2: 'P2' } }, ownPersonalKey: own });
    const json = JSON.stringify(b);
    expect(json).not.toContain(old.keys!.privateKey);
    expect(json).not.toContain('pair-secret');
    expect(json).not.toContain('"K3"');
  });

  it('新手機還原後：沿用同一位成員、家庭金鑰環一致、解得開所有版本的個人帳', async () => {
    const code = await encryptBackup(buildBackup(old, sec, '甜蜜的家'), '我家的貓叫小黑 2026', { kdf: FAST });
    const plan = restorePlan(await decryptBackup(code, '我家的貓叫小黑 2026'));
    expect(plan.invite).toMatchObject({ householdId: 'h1', member: 'dad', key: 'K2', epoch: 2 });
    expect(plan.invite.pair).toBeUndefined();
    expect(plan.secret.keys).toEqual({ 1: 'K1', 2: 'K2' });
    expect(personalRing(plan.secret, plan.ownPersonalKey)).toEqual({ version: 2, keys: { 1: 'P1', 2: 'P2' } });
    expect(personalKeysToTry(plan.secret, plan.ownPersonalKey)).toEqual(personalKeysToTry(sec, own));
  });

  it('還沒換過個人帳金鑰的家庭：這台自己的金鑰就是版本 1', () => {
    const b = buildBackup(old, { key: 'K1', epoch: 1, keys: { 1: 'K1' }, sync: null }, '家');
    expect(b.personal).toEqual({ version: 1, keys: { 1: own } });
    expect(personalRing(restorePlan(b).secret, restorePlan(b).ownPersonalKey)).toEqual({ version: 1, keys: { 1: own } });
  });
});
