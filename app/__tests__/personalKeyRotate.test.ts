import { webcrypto } from 'crypto';
import {
  applyOp, emptyMaterialized, generateDeviceKeyPair, generateKey, HlcClock, openJson, planPersonalKeyRotation, possessionProof, receiveRotatedKeys, sealJson,
  type Op, type PersonalKeyGrant, type PersonalKeyProof,
} from '@home/shared';
import { isRevoked, myDevices } from '../src/data/devices';
import { entryViews } from '../src/modules/ledger/data';
import { mutations, type Mutation } from '../src/data/mutations';
import { getRow, liveRows, type SyncState } from '../src/data/sync';
import { normalizeSecret, personalKeysToTry, personalRing, withRing, type HouseholdSecret } from '../src/data/syncManager';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, getRandomBytes: (k: number) => globalThis.crypto.getRandomValues(new Uint8Array(k)) };
});
jest.mock('../src/data/gdriveAuth', () => ({ getDriveToken: async () => null }));
jest.mock('../src/data/persist', () => ({ persist: { read: async () => null, write: async () => {} } }));

const H = 'h1';
const NOW = Date.parse('2026-11-19T02:00:00Z');

function log() {
  const m = emptyMaterialized();
  const sent: Op[] = [];
  let seq = 0;
  let t = NOW;
  const clock = new HlcClock('x', undefined, () => (t += 10));
  return {
    get s(): SyncState { return { entities: m.entities }; },
    sent,
    run(mu: Mutation | string, device: string, author: string) {
      if (typeof mu === 'string') throw new Error(mu);
      mu.ops.forEach((o, i) => { const op = { ...o, id: `${device}-${seq}-${i}`, device, seq: ++seq, hlc: clock.tick(), author } as Op; sent.push(op); applyOp(m, op); });
    },
  };
}

/** 爸爸的手機、平板、筆電都已有個人帳金鑰 v1 並寫了持有證明；媽媽一般成員 */
function home() {
  const l = log();
  const phone = generateDeviceKeyPair();
  const tablet = generateDeviceKeyPair();
  const laptop = generateDeviceKeyPair();
  const mom = generateDeviceKeyPair();
  const k1 = generateKey();
  const hh = mutations.createHousehold({ name: '甜蜜的家', memberId: 'dad', displayName: '爸爸', modules: ['ledger'], spaces: [], items: [], devices: { 'dad-phone': phone.publicKey } });
  l.run(hh, 'dad-phone', 'dad');
  l.run(mutations.publishDevice('dad', { 'dad-phone': phone.publicKey, 'dad-tablet': tablet.publicKey, 'dad-laptop': laptop.publicKey }), 'dad-tablet', 'dad');
  l.run(mutations.joinMember('mom', '媽媽', { 'mom-phone': mom.publicKey }), 'mom-phone', 'mom');
  const proof = (id: string, pub: string, key = k1, version = 1): PersonalKeyProof => ({ member: 'dad', deviceId: id, publicKey: pub, version, proof: possessionProof(key, { householdId: H, member: 'dad', deviceId: id, publicKey: pub, version }), name: '網頁版' });
  for (const [id, k] of [['dad-phone', phone], ['dad-tablet', tablet], ['dad-laptop', laptop]] as const) l.run(mutations.personalKeyProof(proof(id, k.publicKey)), id, 'dad');
  const entry = mutations.addEntry({ type: 'Expense', amount: 150, date: '2026-11-17', category: 'dining', paymentMethod: 'Cash', note: '咖啡', source: 'Manual', sourceRefId: null }, 'dad', (f) => sealJson(k1, f));
  l.run(entry, 'dad-phone', 'dad');
  return { l, phone, tablet, laptop, mom, k1, proof };
}

/** 爸爸手機移除平板 */
function revokeTablet(h: ReturnType<typeof home>) {
  const devices = getRow<{ devices: Record<string, string> }>(h.l.s, 'member', 'dad')!.devices;
  const ring = { version: 1, keys: { 1: h.k1 } };
  const plan = planPersonalKeyRotation({ householdId: H, member: 'dad', myDeviceId: 'dad-phone', revoke: 'dad-tablet', ring, devices, proofs: liveRows<PersonalKeyProof & { id: string }>(h.l.s, 'personalKeyProof') });
  if (typeof plan === 'string') throw new Error(plan);
  h.l.run(mutations.revokeDevice(h.l.s, { memberId: 'dad', myDeviceId: 'dad-phone', deviceId: 'dad-tablet', version: plan.version, grants: plan.grants }), 'dad-phone', 'dad');
  return plan;
}

describe('移除裝置時輪換個人帳金鑰（變更紀錄）', () => {
  it('移除後：新個人帳只有剩下的裝置解得開、舊帳目仍可讀、平板與媽媽解不開；紀錄裡沒有金鑰明文', () => {
    const h = home();
    const plan = revokeTablet(h);
    const grants = liveRows<PersonalKeyGrant & { id: string }>(h.l.s, 'personalKeyGrant');
    expect(grants.map((g) => g.id)).toEqual(['dad:dad-laptop:v2']);
    // 新帳目用 v2
    h.l.run(mutations.addEntry({ type: 'Expense', amount: 400, date: '2026-11-19', category: 'dining', paymentMethod: 'Cash', note: '新書', source: 'Manual', sourceRefId: null }, 'dad', (f) => sealJson(plan.key, f)), 'dad-phone', 'dad');
    const reader = (keys: string[]) => (sealed: string) => { for (const k of keys) { try { return openJson(k, sealed); } catch { /* 下一把 */ } } return null; };
    const laptopRing = receiveRotatedKeys({ householdId: H, member: 'dad', deviceId: 'dad-laptop', privateKey: h.laptop.privateKey, grants, ring: { version: 1, keys: { 1: h.k1 } } });
    const notes = (open: (s: string) => unknown) => entryViews(h.l.s, 'dad', open as never).map((e) => e.note).sort();
    expect(notes(reader(Object.values(laptopRing.keys)))).toEqual(['咖啡', '新書']);
    // 平板只有 v1：舊的看得到、新的看不到
    const tabletRing = receiveRotatedKeys({ householdId: H, member: 'dad', deviceId: 'dad-tablet', privateKey: h.tablet.privateKey, grants, ring: { version: 1, keys: { 1: h.k1 } } });
    expect(tabletRing.version).toBe(1);
    expect(notes(reader([h.k1]))).toEqual(['咖啡']);
    // 媽媽：看不到爸爸的個人帳
    expect(entryViews(h.l.s, 'mom', reader([generateKey()]) as never).filter((e) => e.ownerUserId === 'dad' && e.note)).toEqual([]);
    const blob = JSON.stringify(h.l.sent);
    expect(blob).not.toContain(plan.key);
    expect(blob).not.toContain(h.k1);
    expect(blob).not.toContain('新書');
  });

  it('移除紀錄：平板從成員資料拿掉、標示已移除、不在我的裝置清單', () => {
    const h = home();
    revokeTablet(h);
    expect(Object.keys(getRow<{ devices: Record<string, string> }>(h.l.s, 'member', 'dad')!.devices).sort()).toEqual(['dad-laptop', 'dad-phone']);
    expect(isRevoked(h.l.s, 'dad-tablet')).toBe(true);
    expect(isRevoked(h.l.s, 'dad-phone')).toBe(false);
    const list = myDevices(h.l.s, 'dad', 'dad-phone', { 'dad-laptop': '2026-11-19T03:00:00.000Z' });
    expect(list.map((d) => [d.name, d.current, d.lastSyncAt])).toEqual([['網頁版・DAD-', true, null], ['網頁版・DAD-', false, '2026-11-19T03:00:00.000Z']]);
    expect(list.map((d) => d.deviceId)).toEqual(['dad-phone', 'dad-laptop']);
  });

  it('非本人不能移除：媽媽不能移除爸爸的平板；不能移除目前這台；封裝不能給被移除的裝置', () => {
    const h = home();
    expect(mutations.revokeDevice(h.l.s, { memberId: 'mom', myDeviceId: 'mom-phone', deviceId: 'dad-tablet', version: 2, grants: [] })).toBe('只能移除自己的裝置');
    expect(mutations.revokeDevice(h.l.s, { memberId: 'dad', myDeviceId: 'dad-phone', deviceId: 'dad-phone', version: 2, grants: [] })).toBe('不能移除目前這台裝置');
    const g: PersonalKeyGrant = { member: 'dad', recipient: 'dad-tablet', publicKey: h.tablet.publicKey, sealed: 'x', version: 2 };
    expect(mutations.revokeDevice(h.l.s, { memberId: 'dad', myDeviceId: 'dad-phone', deviceId: 'dad-tablet', version: 2, grants: [g] })).toBe('金鑰封裝不正確');
  });

  it('家人裝置看不到任何人的個人帳金鑰：媽媽把自己的手機登記到爸爸名下也拿不到新金鑰', () => {
    const h = home();
    const devices = getRow<{ devices: Record<string, string> }>(h.l.s, 'member', 'dad')!.devices;
    h.l.run(mutations.publishDevice('dad', { ...devices, 'mom-phone': h.mom.publicKey }), 'mom-phone', 'mom');
    h.l.run(mutations.personalKeyProof(h.proof('mom-phone', h.mom.publicKey, generateKey())), 'mom-phone', 'mom');
    const plan = revokeTablet(h);
    expect(plan.grants.map((g) => g.recipient)).toEqual(['dad-laptop']);
    expect(plan.missing).toEqual(['mom-phone']);
  });
});

describe('裝置上的金鑰環', () => {
  const sec: HouseholdSecret = { key: 'hk', epoch: 1, keys: { 1: 'hk' }, sync: null };
  it('舊資料視為版本 1；輪換後存各版本，personalKey＝目前版本；解密由新到舊、最後是這台自己的', () => {
    expect(personalRing(sec, 'own')).toEqual({ version: 1, keys: { 1: 'own' } });
    expect(personalRing({ ...sec, personalKey: 'got' }, 'own')).toEqual({ version: 1, keys: { 1: 'got' } });
    const next = withRing({ ...sec, personalKey: 'got' }, { version: 2, keys: { 1: 'got', 2: 'new' } });
    expect(next).toMatchObject({ personalKey: 'new', personalVersion: 2 });
    expect(personalKeysToTry(next, 'own')).toEqual(['new', 'got', 'own']);
    expect(normalizeSecret(next)).toMatchObject({ personalKeys: { 1: 'got', 2: 'new' }, personalVersion: 2, personalKey: 'new' });
  });
});
