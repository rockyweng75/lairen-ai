import { describe, expect, it } from 'vitest';
import { webcrypto } from 'crypto';
import {
  generateDeviceKeyPair, generateKey, openJson, planHouseholdKeyRotation, receiveHouseholdKeys, revokedOpFilter, sealHouseholdKey, sealJson, trustedSender, wrapGrant,
  type HouseholdKeyGrant, type HouseholdKeyRing, type MemberDevices, type RevokeMark, type RotationPlan,
} from '../src';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;

const H = 'household-52';
const relay = { kind: 'relay' as const, url: 'http://relay.local', token: 'old-token-xxxxxxxxxxxx' };

/** 爸爸：手機、平板；媽媽：手機；房客：手機。家庭金鑰 v1 */
function family() {
  const dev = (id: string, member: string) => ({ id, member, keys: generateDeviceKeyPair() });
  const phone = dev('dad-phone', 'dad');
  const tablet = dev('dad-tablet', 'dad');
  const mom = dev('mom-phone', 'mom');
  const guest = dev('guest-phone', 'guest');
  const k1 = generateKey();
  const members: MemberDevices[] = [
    { id: 'dad', devices: { [phone.id]: phone.keys.publicKey, [tablet.id]: tablet.keys.publicKey } },
    { id: 'mom', devices: { [mom.id]: mom.keys.publicKey } },
    { id: 'guest', devices: { [guest.id]: guest.keys.publicKey } },
  ];
  const ring: HouseholdKeyRing = { epoch: 1, keys: { 1: k1 } };
  return { phone, tablet, mom, guest, k1, members, ring };
}
type F = ReturnType<typeof family>;
type Dev = F['phone'];
const me = (d: Dev) => ({ member: d.member, deviceId: d.id, privateKey: d.keys.privateKey, publicKey: d.keys.publicKey });
const ok = (r: RotationPlan | string): RotationPlan => {
  if (typeof r === 'string') throw new Error(r);
  return r;
};
/** 移除平板後的資料：成員資料拿掉平板、寫移除紀錄（從 v2 起排除） */
const afterRevoke = (f: F, epoch = 2): { members: MemberDevices[]; revokes: RevokeMark[] } => ({
  members: f.members.map((m) => (m.id === 'dad' ? { ...m, devices: { [f.phone.id]: f.phone.keys.publicKey } } : m)),
  revokes: [{ deviceId: f.tablet.id, member: 'dad', publicKey: f.tablet.keys.publicKey, epoch, upToSeq: 10 }],
});
const receive = (f: F, d: Dev, grants: HouseholdKeyGrant[], state: { members: MemberDevices[]; revokes: RevokeMark[] }, ring = f.ring, winners?: Record<number, string>) =>
  receiveHouseholdKeys({ householdId: H, deviceId: d.id, privateKey: d.keys.privateKey, publicKey: d.keys.publicKey, grants, members: state.members, revokes: state.revokes, ring, winners });

describe('移除裝置時換家庭金鑰與同步權杖（#52）', () => {
  it('新金鑰只封裝給剩下的有效裝置；被移除的平板沒有封裝；紀錄裡沒有金鑰與權杖明文', () => {
    const f = family();
    const r = ok(planHouseholdKeyRotation({ householdId: H, me: me(f.phone), epoch: 1, members: f.members, revokes: [], revoke: [f.tablet.id], sync: relay }));
    expect(r.epoch).toBe(2);
    expect(r.recipients.map((x) => x.deviceId).sort()).toEqual([f.guest.id, f.mom.id]);
    expect(r.grants.every((g) => g.from === f.phone.id && g.epoch === 2 && g.rotation === r.rotation)).toBe(true);
    expect(r.grants.map((g) => g.recipient).sort()).toEqual([f.guest.id, f.mom.id, f.phone.id].sort()); // 含自己（重開時取回）
    expect(r.sync).toMatchObject({ kind: 'relay', url: relay.url });
    expect(r.sync && r.sync.kind === 'relay' && r.sync.token).not.toBe(relay.token);
    const text = JSON.stringify(r.grants);
    expect(text).not.toContain(r.key);
    expect(text).not.toContain((r.sync as { token: string }).token);
    expect(text).not.toContain(f.k1);
  });

  it('移除成員：他的裝置全部排除；沒有公鑰的成員列為需要重新配對；不能移除目前這台或自己', () => {
    const f = family();
    const members = [...f.members, { id: 'grandma', devices: {} }];
    const r = ok(planHouseholdKeyRotation({ householdId: H, me: me(f.phone), epoch: 1, members, revokes: [], removeMember: 'guest', sync: relay }));
    expect(r.recipients.map((x) => x.deviceId).sort()).toEqual([f.tablet.id, f.mom.id]);
    expect(r.missingMembers).toEqual(['grandma']);
    expect(planHouseholdKeyRotation({ householdId: H, me: me(f.phone), epoch: 1, members, revokes: [], revoke: [f.phone.id], sync: relay })).toBe('不能移除目前這台裝置');
    expect(planHouseholdKeyRotation({ householdId: H, me: me(f.phone), epoch: 1, members, revokes: [], removeMember: 'dad', sync: relay })).toBe('不能移除自己');
    expect(planHouseholdKeyRotation({ householdId: H, me: me(f.phone), epoch: 1, members, revokes: [{ deviceId: f.phone.id }], sync: relay })).toBe('這台裝置已被移除');
  });

  it('剩下的裝置收到新金鑰與新權杖；被移除的平板解不開新紀錄；舊紀錄仍可讀', () => {
    const f = family();
    const oldRecord = sealJson(f.k1, { name: '換金鑰前的物品' });
    const r = ok(planHouseholdKeyRotation({ householdId: H, me: me(f.phone), epoch: 1, members: f.members, revokes: [], revoke: [f.tablet.id], sync: relay }));
    const state = afterRevoke(f);
    const got = receive(f, f.mom, r.grants, state);
    expect(got.ring.epoch).toBe(2);
    expect(got.ring.keys[2]).toBe(r.key);
    expect(got.sync).toEqual(r.sync);
    expect(got.adopted).toEqual([{ epoch: 2, rotation: r.rotation, from: f.phone.id }]);
    const newRecord = sealJson(r.key, { name: '換金鑰後的物品' });
    expect(openJson<{ name: string }>(got.ring.keys[2], newRecord).name).toBe('換金鑰後的物品');
    expect(openJson<{ name: string }>(got.ring.keys[1], oldRecord).name).toBe('換金鑰前的物品');
    // 平板：沒有給它的封裝，拿別人的也解不開
    const tab = receive(f, f.tablet, r.grants, state);
    expect(tab.ring).toBe(f.ring);
    const stolen = r.grants.map((g) => ({ ...g, recipient: f.tablet.id }));
    expect(receive(f, f.tablet, stolen, state).ring).toBe(f.ring);
    expect(() => openJson(f.k1, newRecord)).toThrow();
  });

  it('偽造的封裝一律不收：被移除裝置寄的、冒用別台 id、沒有私鑰、竄改欄位、別的家庭', () => {
    const f = family();
    const state = afterRevoke(f);
    const fake = { key: generateKey(), epoch: 2, rotation: 'zzz', sync: { kind: 'relay' as const, url: 'http://evil', token: 'evil-token-xxxxxxxxxxx' } };
    // 1. 被移除的平板自己寄（它知道舊家庭金鑰、能寫紀錄）
    const byTablet = sealHouseholdKey(H, { deviceId: f.tablet.id, privateKey: f.tablet.keys.privateKey, publicKey: f.tablet.keys.publicKey }, { deviceId: f.mom.id, publicKey: f.mom.keys.publicKey }, fake);
    expect(receive(f, f.mom, [byTablet], state).ring).toBe(f.ring);
    // 2. 冒用爸爸手機的 id，但用自己的金鑰對
    const attacker = generateDeviceKeyPair();
    const spoofId = sealHouseholdKey(H, { deviceId: f.phone.id, ...attacker }, { deviceId: f.mom.id, publicKey: f.mom.keys.publicKey }, fake);
    expect(receive(f, f.mom, [spoofId], state).ring).toBe(f.ring);
    // 3. 寫上爸爸手機的公鑰，但沒有它的私鑰
    const noPriv = { ...spoofId, fromPub: f.phone.keys.publicKey };
    expect(receive(f, f.mom, [noPriv], state).ring).toBe(f.ring);
    // 4. 真的封裝，但竄改版本、輪換 id 或收件人
    const real = ok(planHouseholdKeyRotation({ householdId: H, me: me(f.phone), epoch: 1, members: f.members, revokes: [], revoke: [f.tablet.id], sync: relay })).grants.find((g) => g.recipient === f.mom.id)!;
    for (const bad of [{ ...real, epoch: 3 }, { ...real, rotation: 'aaa' }, { ...real, recipient: f.guest.id, recipientPub: f.guest.keys.publicKey }]) {
      expect(receive(f, f.mom, [bad], state).adopted).toEqual([]);
    }
    // 5. 別的家庭的封裝
    const other = sealHouseholdKey('household-other', me(f.phone), { deviceId: f.mom.id, publicKey: f.mom.keys.publicKey }, fake);
    expect(receive(f, f.mom, [other], state).ring).toBe(f.ring);
    // 6. 被移除成員的裝置寄的
    const removed = { members: f.members.map((m) => (m.id === 'guest' ? { ...m, isDeleted: true } : m)), revokes: [{ deviceId: f.guest.id, epoch: 2 }] };
    const byGuest = sealHouseholdKey(H, { deviceId: f.guest.id, ...f.guest.keys }, { deviceId: f.mom.id, publicKey: f.mom.keys.publicKey }, fake);
    expect(receive(f, f.mom, [byGuest], removed).ring).toBe(f.ring);
  });

  it('舊格式 keyring：寄件公鑰不是有效裝置就不收', () => {
    const f = family();
    const state = afterRevoke(f);
    const k = generateKey();
    const legacyBy = (d: { privateKey: string; publicKey: string }) => ({ epoch: 2, recipient: f.mom.id, from: d.publicKey, wrapped: wrapGrant(d.privateKey, f.mom.keys.publicKey, { epoch: 2, key: k, sync: null }) });
    const base = { householdId: H, deviceId: f.mom.id, privateKey: f.mom.keys.privateKey, publicKey: f.mom.keys.publicKey, grants: [], ...state, ring: f.ring };
    expect(receiveHouseholdKeys({ ...base, legacy: [legacyBy(f.tablet.keys)] }).ring).toBe(f.ring);
    expect(receiveHouseholdKeys({ ...base, legacy: [legacyBy(generateDeviceKeyPair())] }).ring).toBe(f.ring);
    expect(receiveHouseholdKeys({ ...base, legacy: [legacyBy(f.phone.keys)] }).ring.keys[2]).toBe(k);
  });

  it('連續輪換：離線很久的裝置依序收下 v2、v3；v2 的寄件裝置之後才被移除仍有效', () => {
    const f = family();
    // v2：爸爸手機移除平板
    const r2 = ok(planHouseholdKeyRotation({ householdId: H, me: me(f.phone), epoch: 1, members: f.members, revokes: [], revoke: [f.tablet.id], sync: relay }));
    const s2 = afterRevoke(f);
    // v3：媽媽移除爸爸手機（例如手機遺失）
    const r3 = ok(planHouseholdKeyRotation({ householdId: H, me: me(f.mom), epoch: 2, members: s2.members, revokes: s2.revokes, revoke: [f.phone.id], sync: r2.sync }));
    expect(r3.recipients.map((x) => x.deviceId)).toEqual([f.guest.id]);
    const s3 = {
      members: s2.members.map((m) => (m.id === 'dad' ? { ...m, devices: {} } : m)),
      revokes: [...s2.revokes, { deviceId: f.phone.id, member: 'dad', publicKey: f.phone.keys.publicKey, epoch: 3 }],
    };
    const got = receive(f, f.guest, [...r3.grants, ...r2.grants], s3);
    expect(got.ring.epoch).toBe(3);
    expect(got.ring.keys).toEqual({ 1: f.k1, 2: r2.key, 3: r3.key });
    expect(got.sync).toEqual(r3.sync);
    // 爸爸手機在 v3 被移除後寄的 v4 不收
    const evil = sealHouseholdKey(H, me(f.phone), { deviceId: f.guest.id, publicKey: f.guest.keys.publicKey }, { key: generateKey(), epoch: 4, rotation: 'x', sync: null });
    expect(receive(f, f.guest, [evil], s3, got.ring).ring).toBe(got.ring);
    expect(trustedSender(s3.members, s3.revokes, f.phone.id, f.phone.keys.publicKey, 2)).toBe(true);
    expect(trustedSender(s3.members, s3.revokes, f.phone.id, f.phone.keys.publicKey, 3)).toBe(false);
  });

  it('兩台同時輪換（雲端硬碟）：rotation 較小的勝，輸的金鑰留作解密；輸的那台也改用勝者', () => {
    const f = family();
    const drive = { kind: 'gdrive' as const, folderId: 'folder-1' };
    const a = ok(planHouseholdKeyRotation({ householdId: H, me: me(f.phone), epoch: 1, members: f.members, revokes: [], revoke: [f.tablet.id], sync: drive }));
    const b = ok(planHouseholdKeyRotation({ householdId: H, me: me(f.mom), epoch: 1, members: f.members, revokes: [], removeMember: 'guest', sync: drive }));
    const [win, lose] = a.rotation < b.rotation ? [a, b] : [b, a];
    const state = { members: f.members.map((m) => (m.id === 'guest' ? { ...m, isDeleted: true } : m)), revokes: [{ deviceId: f.tablet.id, epoch: 2 }, { deviceId: f.guest.id, epoch: 2 }] };
    // 收件人＝爸爸手機或媽媽（彼此都收到對方的）
    const loserDev = lose === a ? f.phone : f.mom;
    const loserRing: HouseholdKeyRing = { epoch: 2, keys: { 1: f.k1, 2: lose.key }, rotations: { 2: lose.rotation } };
    const got = receive(f, loserDev, [...a.grants, ...b.grants], state, loserRing);
    expect(got.ring.keys[2]).toBe(win.key);
    expect(got.ring.rotations?.[2]).toBe(win.rotation);
    expect(got.ring.alt).toEqual([lose.key]);
    // 再收一次沒有變化
    expect(receive(f, loserDev, [...a.grants, ...b.grants], state, got.ring).ring).toBe(got.ring);
    // 勝的那台：保留自己的，對方的金鑰放進 alt
    const winnerDev = win === a ? f.phone : f.mom;
    const winRing: HouseholdKeyRing = { epoch: 2, keys: { 1: f.k1, 2: win.key }, rotations: { 2: win.rotation } };
    const w = receive(f, winnerDev, [...a.grants, ...b.grants], state, winRing);
    expect(w.adopted).toEqual([]);
    expect(w.ring.keys[2]).toBe(win.key);
    expect(w.ring.alt).toEqual([lose.key]);
  });

  it('兩台同時輪換（中繼）：以中繼採用的那次為準，即使 rotation 比較大', () => {
    const f = family();
    const a = ok(planHouseholdKeyRotation({ householdId: H, me: me(f.phone), epoch: 1, members: f.members, revokes: [], revoke: [f.tablet.id], sync: relay }));
    const b = ok(planHouseholdKeyRotation({ householdId: H, me: me(f.mom), epoch: 1, members: f.members, revokes: [], revoke: [f.tablet.id], sync: relay }));
    const state = afterRevoke(f);
    const relayPick = a.rotation > b.rotation ? a : b; // 故意選 rotation 較大的
    const got = receive(f, f.guest, [...a.grants, ...b.grants], state, f.ring, { 2: relayPick.rotation });
    expect(got.ring.keys[2]).toBe(relayPick.key);
    expect(got.sync).toEqual(relayPick.sync);
    // 中繼採用的那次還沒收到：不採用輸的那次
    const other = relayPick === a ? b : a;
    const wait = receive(f, f.guest, other.grants, state, f.ring, { 2: relayPick.rotation });
    expect(wait.ring.epoch).toBe(1);
    expect(wait.adopted).toEqual([]);
  });

  it('被移除裝置的紀錄：流水號超過移除當時的一律忽略；沒有上限的舊資料照收', () => {
    const accept = revokedOpFilter([{ deviceId: 'dad-tablet', upToSeq: 10 }, { deviceId: 'old-device' }]);
    expect(accept({ device: 'dad-tablet', seq: 10 })).toBe(true);
    expect(accept({ device: 'dad-tablet', seq: 11 })).toBe(false);
    expect(accept({ device: 'mom-phone', seq: 999 })).toBe(true);
    expect(accept({ device: 'old-device', seq: 999 })).toBe(true);
  });
});
