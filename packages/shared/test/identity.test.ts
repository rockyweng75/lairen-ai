import { describe, expect, it } from 'vitest';
import { webcrypto } from 'crypto';
import {
  derToCompact, generateDeviceKeyPair, generateKey, generateSoftwareIdentity, generatePairingToken, hardwareAgreeKeys, householdV3Ephemerals, identityMap, openHouseholdKey,
  pairingProof, personalP256Ephemerals, planHouseholdKeyRotation, planPersonalKeyGrants, planPersonalKeyRotation, possessionProof, precomputeP256, receiveHouseholdKeys,
  receivePersonalKey, receiveRotatedKeys, sealHouseholdKey, signIdentity, softwareSigner, verifyIdentity, verifyP256,
  type DeviceIdentity, type HouseholdKeyRing, type MemberDevices, type RotationPlan,
} from '../src';
import { p256 } from '@noble/curves/nist.js';
import { sha256 } from '@noble/hashes/sha2.js';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;

const H = 'household-59';
const ok = (r: RotationPlan | string): RotationPlan => {
  if (typeof r === 'string') throw new Error(r);
  return r;
};

/** 爸爸手機（最高等級：硬體身分，這裡用軟體金鑰模擬安全晶片）、媽媽手機（標準） */
async function family() {
  const dad = { id: 'dad-phone', member: 'dad', keys: generateDeviceKeyPair(), idk: generateSoftwareIdentity() };
  const mom = { id: 'mom-phone', member: 'mom', keys: generateDeviceKeyPair() };
  const members: MemberDevices[] = [
    { id: 'dad', devices: { [dad.id]: dad.keys.publicKey } },
    { id: 'mom', devices: { [mom.id]: mom.keys.publicKey } },
  ];
  // 模擬安全晶片：hw＝true
  const chip = { ...softwareSigner(dad.idk), hw: true };
  const identity = await signIdentity(H, chip, { member: 'dad', deviceId: dad.id, devicePub: dad.keys.publicKey, strongBox: true });
  return { dad, mom, members, chip, identity, ring: { epoch: 1, keys: { 1: generateKey() } } as HouseholdKeyRing };
}

describe('裝置身分金鑰（#59）', () => {
  it('自簽有效、綁定成員資料上的 X25519 公鑰', async () => {
    const f = await family();
    expect(verifyIdentity(H, f.identity, f.members)).toBe(true);
    // 別的家庭、竄改欄位、換過裝置金鑰都不算
    expect(verifyIdentity('other', f.identity, f.members)).toBe(false);
    expect(verifyIdentity(H, { ...f.identity, hw: false }, f.members)).toBe(false);
    expect(verifyIdentity(H, { ...f.identity, agree: generateSoftwareIdentity().agree }, f.members)).toBe(false);
    const changed = f.members.map((m) => (m.id === 'dad' ? { ...m, devices: { [f.dad.id]: generateDeviceKeyPair().publicKey } } : m));
    expect(verifyIdentity(H, f.identity, changed)).toBe(false);
    // 別人冒用（成員不對）
    expect(verifyIdentity(H, { ...f.identity, member: 'mom' }, f.members)).toBe(false);
  });

  it('identityMap 只留可用的身分，同一台以最新為準；hardwareAgreeKeys 只取硬體身分', async () => {
    const f = await family();
    const later = await signIdentity(H, f.chip, { member: 'dad', deviceId: f.dad.id, devicePub: f.dad.keys.publicKey }, new Date(Date.now() + 1000));
    const fake = { ...later, sig: f.identity.sig };
    const map = identityMap(H, [f.identity, later, fake], f.members);
    expect(map[f.dad.id].at).toBe(later.at);
    expect(hardwareAgreeKeys(map)).toEqual({ [f.dad.id]: f.dad.idk.agree });
    const soft = await signIdentity(H, softwareSigner(f.dad.idk), { member: 'dad', deviceId: f.dad.id, devicePub: f.dad.keys.publicKey });
    expect(hardwareAgreeKeys(identityMap(H, [soft], f.members))).toEqual({});
  });

  it('接受安全晶片的 DER 與 high-S 簽章', () => {
    const k = generateSoftwareIdentity();
    const msg = new TextEncoder().encode('hello');
    const sig = p256.Signature.fromBytes(p256.sign(sha256(msg), Buffer.from(k.signPriv, 'base64url'), { prehash: false }));
    const der = sig.toBytes('der');
    expect(verifyP256(k.sign, msg, derToCompact(der))).toBe(true);
    const high = new p256.Signature(sig.r, p256.Point.CURVE().n - sig.s).toBytes('compact');
    expect(verifyP256(k.sign, msg, high)).toBe(true);
    expect(verifyP256(k.sign, new TextEncoder().encode('hellO'), high)).toBe(false);
  });
});

describe('家庭金鑰封裝 v2／v3 並存（#59）', () => {
  it('換金鑰：有硬體身分的裝置收到 v3，其他維持 v2；兩種都解得開', async () => {
    const f = await family();
    const ids = identityMap(H, [f.identity], f.members);
    const plan = ok(planHouseholdKeyRotation({ householdId: H, me: { member: 'mom', deviceId: f.mom.id, ...f.mom.keys }, epoch: 1, members: f.members, revokes: [], sync: null, agree: hardwareAgreeKeys(ids) }));
    const toDad = plan.grants.find((g) => g.recipient === f.dad.id)!;
    const toMom = plan.grants.find((g) => g.recipient === f.mom.id)!;
    expect(toDad.v).toBe(3);
    expect(toDad.recipientAgree).toBe(f.dad.idk.agree);
    expect(toMom.v).toBeUndefined();

    // 爸爸：沒有安全晶片的運算結果解不開 v3（只偷到 X25519 私鑰也沒用）
    const noChip = receiveHouseholdKeys({ householdId: H, deviceId: f.dad.id, ...f.dad.keys, grants: plan.grants, members: f.members, revokes: [], ring: f.ring, agree: f.dad.idk.agree });
    expect(noChip.adopted).toEqual([]);
    expect(() => openHouseholdKey(H, f.dad.keys.privateKey, toDad)).toThrow('安全晶片');

    const p = await precomputeP256(householdV3Ephemerals(plan.grants, f.dad.id), f.chip);
    const got = receiveHouseholdKeys({ householdId: H, deviceId: f.dad.id, ...f.dad.keys, grants: plan.grants, members: f.members, revokes: [], ring: f.ring, agree: f.dad.idk.agree, p256: p });
    expect(got.ring.keys[2]).toBe(plan.key);

    const momGot = receiveHouseholdKeys({ householdId: H, deviceId: f.mom.id, ...f.mom.keys, grants: plan.grants, members: f.members, revokes: [], ring: f.ring });
    expect(momGot.ring.keys[2]).toBe(plan.key);
  });

  it('既有 v2 封裝不改、照樣收得下（升級前寄的）', async () => {
    const f = await family();
    const v2 = sealHouseholdKey(H, { deviceId: f.mom.id, ...f.mom.keys }, { deviceId: f.dad.id, publicKey: f.dad.keys.publicKey }, { key: 'K2', epoch: 2, rotation: 'r', sync: null });
    expect(v2.v).toBeUndefined();
    const got = receiveHouseholdKeys({ householdId: H, deviceId: f.dad.id, ...f.dad.keys, grants: [v2], members: f.members, revokes: [], ring: f.ring, agree: f.dad.idk.agree, p256: {} });
    expect(got.ring.keys[2]).toBe('K2');
  });

  it('v3 收件金鑰換過（重新產生身分）或欄位被竄改都不收', async () => {
    const f = await family();
    const g = sealHouseholdKey(H, { deviceId: f.mom.id, ...f.mom.keys }, { deviceId: f.dad.id, publicKey: f.dad.keys.publicKey, agree: f.dad.idk.agree }, { key: 'K2', epoch: 2, rotation: 'r', sync: null });
    const p = await precomputeP256(householdV3Ephemerals([g], f.dad.id), f.chip);
    const other = generateSoftwareIdentity();
    const base = { householdId: H, deviceId: f.dad.id, ...f.dad.keys, members: f.members, revokes: [], ring: f.ring, p256: p };
    expect(receiveHouseholdKeys({ ...base, grants: [g], agree: other.agree }).adopted).toEqual([]);
    expect(receiveHouseholdKeys({ ...base, grants: [{ ...g, recipientAgree: other.agree }], agree: other.agree }).adopted).toEqual([]);
    expect(receiveHouseholdKeys({ ...base, grants: [{ ...g, rotation: 'x' }], agree: f.dad.idk.agree }).adopted).toEqual([]);
    expect(() => openHouseholdKey(H, f.dad.keys.privateKey, { ...g, v: 4 as unknown as 3 }, p)).toThrow('版本');
    expect(receiveHouseholdKeys({ ...base, grants: [g], agree: f.dad.idk.agree }).ring.keys[2]).toBe('K2');
  });

  it('exclude：未通過硬體證明的裝置不封裝（自己一定封裝）', async () => {
    const f = await family();
    const plan = ok(planHouseholdKeyRotation({ householdId: H, me: { member: 'mom', deviceId: f.mom.id, ...f.mom.keys }, epoch: 1, members: f.members, revokes: [], sync: null, exclude: [f.dad.id, f.mom.id] }));
    expect(plan.grants.map((g) => g.recipient)).toEqual([f.mom.id]);
  });
});

describe('個人帳金鑰封裝 p256（#59）', () => {
  it('配對轉交：新裝置有硬體身分時用 p256，要安全晶片才解得開', async () => {
    const old = generateDeviceKeyPair();
    const fresh = generateDeviceKeyPair();
    const idk = generateSoftwareIdentity();
    const chip = softwareSigner(idk);
    const t = generatePairingToken(Date.now());
    const claim = { member: 'dad', deviceId: 'tablet', publicKey: fresh.publicKey, proof: pairingProof(t.token, { householdId: H, member: 'dad', deviceId: 'tablet', publicKey: fresh.publicKey }) };
    const r = planPersonalKeyGrants({ householdId: H, member: 'dad', myDeviceId: 'phone', personalKey: 'PK', claims: [claim], grants: [], tokens: [t], now: Date.now(), agree: { tablet: idk.agree } });
    expect(r.grants[0].alg).toBe('p256');
    const base = { householdId: H, member: 'dad', deviceId: 'tablet', privateKey: fresh.privateKey, grants: r.grants };
    expect(receivePersonalKey({ ...base, agree: idk.agree })).toBeNull();
    const p = await precomputeP256(personalP256Ephemerals(r.grants, 'tablet'), chip);
    expect(receivePersonalKey({ ...base, agree: idk.agree, p256: p })).toBe('PK');
    expect(receivePersonalKey({ ...base, agree: generateSoftwareIdentity().agree, p256: p })).toBeNull();
    void old;
  });

  it('輪換：硬體身分裝置收 p256、其他收 X25519，都驗證前一版', async () => {
    const phone = generateDeviceKeyPair();
    const tablet = generateDeviceKeyPair();
    const watch = generateDeviceKeyPair();
    const idk = generateSoftwareIdentity();
    const ring = { version: 1, keys: { 1: 'PK1' } };
    const proof = (id: string, pub: string) => ({ member: 'dad', deviceId: id, publicKey: pub, version: 1, proof: possessionProof('PK1', { householdId: H, member: 'dad', deviceId: id, publicKey: pub, version: 1 }) });
    const devices = { phone: phone.publicKey, tablet: tablet.publicKey, watch: watch.publicKey, old: generateDeviceKeyPair().publicKey };
    const plan = planPersonalKeyRotation({ householdId: H, member: 'dad', myDeviceId: 'phone', revoke: 'old', ring, devices, proofs: [proof('tablet', tablet.publicKey), proof('watch', watch.publicKey)], agree: { tablet: idk.agree } });
    if (typeof plan === 'string') throw new Error(plan);
    expect(plan.grants.find((g) => g.recipient === 'tablet')!.alg).toBe('p256');
    expect(plan.grants.find((g) => g.recipient === 'watch')!.alg).toBeUndefined();
    const p = await precomputeP256(personalP256Ephemerals(plan.grants, 'tablet'), softwareSigner(idk));
    expect(receiveRotatedKeys({ householdId: H, member: 'dad', deviceId: 'tablet', privateKey: tablet.privateKey, grants: plan.grants, ring, agree: idk.agree, p256: p }).keys[2]).toBe(plan.key);
    expect(receiveRotatedKeys({ householdId: H, member: 'dad', deviceId: 'tablet', privateKey: tablet.privateKey, grants: plan.grants, ring, agree: idk.agree }).keys[2]).toBeUndefined();
    expect(receiveRotatedKeys({ householdId: H, member: 'dad', deviceId: 'watch', privateKey: watch.privateKey, grants: plan.grants, ring }).keys[2]).toBe(plan.key);
  });
});

export type { DeviceIdentity };
