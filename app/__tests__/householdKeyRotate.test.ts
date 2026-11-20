import { webcrypto } from 'crypto';
import {
  applyOp, emptyMaterialized, formatHlc, generateDeviceKeyPair, generateKey, HlcClock, materialize, openJson, planHouseholdKeyRotation, planPersonalKeyRotation, possessionProof, receiveHouseholdKeys, sealHouseholdKey, sealJson,
  type HouseholdKeyGrant, type Op, type PersonalKeyProof, type RotationPlan,
} from '@home/shared';
import { abandonRotation, applyReceived, finishRotation, householdGrants, opFilter, recipientLabels, removedHere, seenUpTo, trustState } from '../src/data/householdRotation';
import { mutations, type Mutation } from '../src/data/mutations';
import { getRow, liveRows, type SyncState } from '../src/data/sync';
import { normalizeSecret, type HouseholdSecret } from '../src/data/syncManager';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, getRandomBytes: (k: number) => globalThis.crypto.getRandomValues(new Uint8Array(k)) };
});
jest.mock('../src/data/gdriveAuth', () => ({ getDriveToken: async () => null }));
jest.mock('../src/data/persist', () => ({ persist: { read: async () => null, write: async () => {} } }));

const H = 'h52';
const relay = { kind: 'relay' as const, url: 'http://relay.local', token: 'old-token-xxxxxxxxxxxx' };

/** 一份變更紀錄，各裝置各自的流水號 */
function log() {
  const m = emptyMaterialized();
  const sent: Op[] = [];
  const seqs: Record<string, number> = {};
  let t = Date.parse('2026-11-19T02:00:00Z');
  const clock = new HlcClock('x', undefined, () => (t += 10));
  return {
    m, sent,
    get s(): SyncState { return { entities: m.entities }; },
    run(mu: Mutation | string, device: string, author: string) {
      if (typeof mu === 'string') throw new Error(mu);
      mu.ops.forEach((o, i) => { seqs[device] = (seqs[device] ?? 0) + 1; const op = { ...o, id: `${device}-${seqs[device]}-${i}`, device, seq: seqs[device], hlc: clock.tick(), author } as Op; sent.push(op); applyOp(m, op); });
    },
  };
}

/** 爸爸：手機、平板（都有個人帳金鑰 v1）；媽媽：手機；房客：手機 */
function home() {
  const l = log();
  const keys = { phone: generateDeviceKeyPair(), tablet: generateDeviceKeyPair(), mom: generateDeviceKeyPair(), guest: generateDeviceKeyPair() };
  const pk1 = generateKey();
  const k1 = generateKey();
  l.run(mutations.createHousehold({ name: '甜蜜的家', memberId: 'dad', displayName: '爸爸', modules: ['inventory'], spaces: [], items: [], devices: { 'dad-phone': keys.phone.publicKey } }), 'dad-phone', 'dad');
  l.run(mutations.publishDevice('dad', { 'dad-phone': keys.phone.publicKey, 'dad-tablet': keys.tablet.publicKey }), 'dad-tablet', 'dad');
  l.run(mutations.joinMember('mom', '媽媽', { 'mom-phone': keys.mom.publicKey }), 'mom-phone', 'mom');
  l.run(mutations.joinMember('guest', '房客', { 'guest-phone': keys.guest.publicKey }), 'guest-phone', 'guest');
  for (const [id, k] of [['dad-phone', keys.phone], ['dad-tablet', keys.tablet]] as const) {
    l.run(mutations.personalKeyProof({ member: 'dad', deviceId: id, publicKey: k.publicKey, version: 1, proof: possessionProof(pk1, { householdId: H, member: 'dad', deviceId: id, publicKey: k.publicKey, version: 1 }), name: '網頁版' }), id, 'dad');
  }
  return { l, keys, pk1, k1 };
}
type Home = ReturnType<typeof home>;
const me = (h: Home) => ({ member: 'dad', deviceId: 'dad-phone', privateKey: h.keys.phone.privateKey, publicKey: h.keys.phone.publicKey });
const ok = (r: RotationPlan | string) => {
  if (typeof r === 'string') throw new Error(r);
  return r;
};

/** 爸爸手機移除平板並換家庭金鑰（同一個 Mutation） */
function revokeTablet(h: Home) {
  const s = h.l.s;
  const devices = getRow<{ devices: Record<string, string> }>(s, 'member', 'dad')!.devices;
  const personal = planPersonalKeyRotation({ householdId: H, member: 'dad', myDeviceId: 'dad-phone', revoke: 'dad-tablet', ring: { version: 1, keys: { 1: h.pk1 } }, devices, proofs: liveRows<PersonalKeyProof>(s, 'personalKeyProof') });
  if (typeof personal === 'string') throw new Error(personal);
  const plan = ok(planHouseholdKeyRotation({ householdId: H, me: me(h), epoch: 1, ...trustState(s), revoke: ['dad-tablet'], sync: relay }));
  const upToSeq = seenUpTo(h.l.sent, null, ['dad-tablet'])['dad-tablet'];
  const m = mutations.rotateHouseholdKey(s, { memberId: 'dad', myDeviceId: 'dad-phone', epoch: plan.epoch, rotation: plan.rotation, grants: plan.grants, revoke: { deviceId: 'dad-tablet', upToSeq, personalVersion: personal.version, personalGrants: personal.grants } });
  h.l.run(m, 'dad-phone', 'dad');
  return { plan, m: m as Mutation, upToSeq };
}

const receiveAs = (h: Home, device: string, keys: { privateKey: string; publicKey: string }, ring = { epoch: 1, keys: { 1: h.k1 } as Record<number, string> }) =>
  receiveHouseholdKeys({ householdId: H, deviceId: device, privateKey: keys.privateKey, publicKey: keys.publicKey, grants: householdGrants(h.l.s), ...trustState(h.l.s), ring });

describe('移除裝置並換家庭金鑰（變更紀錄，#52）', () => {
  it('同一個 Mutation、同一個 operationId：移除紀錄、成員資料、個人帳封裝、家庭金鑰封裝、輪換摘要；沒有金鑰與權杖明文', () => {
    const h = home();
    const { plan, m, upToSeq } = revokeTablet(h);
    expect(upToSeq).toBe(2);
    expect(m.ops.map((o) => `${o.kind}:${o.entity}`)).toEqual(['create:deviceRevoke', 'patch:member', 'create:householdKeyGrant', 'create:householdKeyGrant', 'create:householdKeyGrant', 'create:householdRotation']);
    const opIds = new Set(m.ops.filter((o) => o.kind === 'create').map((o) => o.fields!.operationId));
    expect([...opIds]).toEqual([`rotate:${plan.rotation}`]);
    expect(getRow(h.l.s, 'deviceRevoke', 'dad-tablet')).toMatchObject({ epoch: 2, upToSeq: 2, publicKey: h.keys.tablet.publicKey, by: 'dad-phone' });
    expect(householdGrants(h.l.s).map((g) => g.recipient).sort()).toEqual(['dad-phone', 'guest-phone', 'mom-phone']);
    expect(getRow(h.l.s, 'householdRotation', plan.rotation)).toMatchObject({ epoch: 2, revoked: ['dad-tablet'] });
    const blob = JSON.stringify(h.l.sent);
    expect(blob).not.toContain(plan.key);
    expect(blob).not.toContain((plan.sync as { token: string }).token);
    expect(blob).not.toContain(relay.token);
    expect(recipientLabels(h.l.s, plan.recipients).sort()).toEqual(['媽媽・裝置 GUES', '媽媽・裝置 MOM-'].map((x) => x.replace('媽媽・裝置 GUES', '房客・裝置 GUES')).sort());
  });

  it('媽媽與房客收到新金鑰與新權杖；被移除的平板收不到、停止同步；舊資料仍可讀', () => {
    const h = home();
    const oldItem = sealJson(h.k1, { name: '舊物品' });
    const { plan } = revokeTablet(h);
    const mom = receiveAs(h, 'mom-phone', h.keys.mom);
    expect(mom.ring.keys).toEqual({ 1: h.k1, 2: plan.key });
    expect(mom.sync).toEqual(plan.sync);
    expect(openJson<{ name: string }>(mom.ring.keys[1], oldItem).name).toBe('舊物品');
    const tablet = receiveAs(h, 'dad-tablet', h.keys.tablet);
    expect(tablet.adopted).toEqual([]);
    expect(removedHere(h.l.s, 'dad', 'dad-tablet')).toBe(true);
    expect(removedHere(h.l.s, 'dad', 'dad-phone')).toBe(false);
    expect(() => openJson(h.k1, sealJson(plan.key, { name: '新物品' }))).toThrow();
  });

  it('被移除的平板在移除後寫的紀錄（含偽造的新金鑰封裝）一律不收；移除前的照收', () => {
    const h = home();
    const { upToSeq, plan } = revokeTablet(h);
    // 平板沒收到新權杖，但若仍有雲端硬碟寫入權限：寫一筆物品與一筆假的封裝給媽媽
    const fake = sealHouseholdKey(H, { deviceId: 'dad-tablet', ...h.keys.tablet }, { deviceId: 'mom-phone', publicKey: h.keys.mom.publicKey }, { key: generateKey(), epoch: 3, rotation: 'evil', sync: { kind: 'relay', url: 'http://evil', token: 'evil-token-xxxxxxxxxx' } });
    const tabletOps: Op[] = [
      { id: 't-new-1', device: 'dad-tablet', seq: upToSeq + 1, hlc: formatHlc({ ms: Date.parse('2026-11-20T00:00:00Z'), counter: 0, device: 'dad-tablet' }), author: 'dad', entity: 'item', entityId: 'evil-item', kind: 'create', fields: { name: '被移除後寫的' } },
      { id: 't-new-2', device: 'dad-tablet', seq: upToSeq + 2, hlc: formatHlc({ ms: Date.parse('2026-11-20T00:00:00Z'), counter: 1, device: 'dad-tablet' }), author: 'dad', entity: 'householdKeyGrant', entityId: `3:mom-phone:evil`, kind: 'create', fields: { ...fake } },
    ];
    const accept = opFilter(h.l.s, tabletOps);
    expect(tabletOps.filter(accept)).toEqual([]);
    expect(h.l.sent.filter((o) => o.device === 'dad-tablet').every(accept)).toBe(true);
    // 收到順序不同（先收到平板的、才收到移除紀錄）：重算後結果一致
    const all = [...h.l.sent, ...tabletOps];
    const rebuilt = materialize(all.filter(opFilter({ entities: emptyMaterialized().entities }, all)));
    expect(rebuilt.entities.item?.['evil-item']).toBeUndefined();
    // 就算寫進來了，寄件裝置被移除也不收
    const s2 = materialize(all).entities;
    const got = receiveHouseholdKeys({ householdId: H, deviceId: 'mom-phone', ...h.keys.mom, grants: liveRows<HouseholdKeyGrant>({ entities: s2 }, 'householdKeyGrant'), ...trustState({ entities: s2 }), ring: { epoch: 2, keys: { 1: h.k1, 2: plan.key }, rotations: { 2: plan.rotation } } });
    expect(got.adopted).toEqual([]);
  });

  it('移除成員：刪除成員、他的每台裝置寫移除紀錄，封裝不給他', () => {
    const h = home();
    const s = h.l.s;
    const plan = ok(planHouseholdKeyRotation({ householdId: H, me: me(h), epoch: 1, ...trustState(s), removeMember: 'guest', sync: relay }));
    const m = mutations.rotateHouseholdKey(s, { memberId: 'dad', myDeviceId: 'dad-phone', epoch: plan.epoch, rotation: plan.rotation, grants: plan.grants, removeMember: { memberId: 'guest', upToSeq: { 'guest-phone': 1 } } });
    h.l.run(m, 'dad-phone', 'dad');
    expect(getRow(h.l.s, 'member', 'guest')).toBeUndefined();
    expect(getRow(h.l.s, 'deviceRevoke', 'guest-phone')).toMatchObject({ member: 'guest', epoch: 2, upToSeq: 1 });
    expect(removedHere(h.l.s, 'guest', 'guest-phone')).toBe(true);
    expect(householdGrants(h.l.s).some((g) => g.recipient === 'guest-phone')).toBe(false);
  });

  it('驗證：不能移除自己、封裝不能給被移除的裝置、版本與寄件裝置要一致', () => {
    const h = home();
    const s = h.l.s;
    const plan = ok(planHouseholdKeyRotation({ householdId: H, me: me(h), epoch: 1, ...trustState(s), revoke: ['dad-tablet'], sync: relay }));
    const base = { memberId: 'dad', myDeviceId: 'dad-phone', epoch: 2, rotation: plan.rotation };
    const toTablet = sealHouseholdKey(H, { deviceId: 'dad-phone', ...h.keys.phone }, { deviceId: 'dad-tablet', publicKey: h.keys.tablet.publicKey }, { key: plan.key, epoch: 2, rotation: plan.rotation, sync: null });
    const revoke = { deviceId: 'dad-tablet', upToSeq: 2, personalVersion: 2, personalGrants: [] };
    expect(mutations.rotateHouseholdKey(s, { ...base, grants: [toTablet], revoke })).toBe('金鑰封裝不正確');
    expect(mutations.rotateHouseholdKey(s, { ...base, grants: plan.grants.map((g) => ({ ...g, epoch: 3 })), revoke })).toBe('金鑰封裝不正確');
    expect(mutations.rotateHouseholdKey(s, { ...base, grants: plan.grants, removeMember: { memberId: 'dad', upToSeq: {} } })).toBe('不能移除自己');
    expect(mutations.rotateHouseholdKey(s, { ...base, grants: plan.grants, revoke: { ...revoke, deviceId: 'dad-phone' } })).toBe('不能移除目前這台裝置');
    expect(mutations.rotateHouseholdKey(s, { ...base, grants: plan.grants, revoke: { ...revoke, deviceId: 'mom-phone' } })).toBe('只能移除自己的裝置');
    expect(mutations.rotateHouseholdKey(s, { ...base, epoch: 1, grants: [] })).toBe('金鑰版本不正確');
  });

  it('只換金鑰（同時輪換後再換一次）：已移除的裝置都不封裝', () => {
    const h = home();
    revokeTablet(h);
    const s = h.l.s;
    const again = ok(planHouseholdKeyRotation({ householdId: H, me: me(h), epoch: 2, ...trustState(s), sync: relay }));
    expect(again.recipients.map((r) => r.deviceId).sort()).toEqual(['guest-phone', 'mom-phone']);
    const m = mutations.rotateHouseholdKey(s, { memberId: 'dad', myDeviceId: 'dad-phone', epoch: again.epoch, rotation: again.rotation, grants: again.grants });
    expect(typeof m).not.toBe('string');
    expect((m as Mutation).label).toBe('更換家庭金鑰');
  });
});

describe('裝置上的家庭金鑰（household.<id>）', () => {
  const sec: HouseholdSecret = { key: 'k1', epoch: 1, keys: { 1: 'k1' }, sync: relay };
  const pending = { epoch: 2, rotation: 'r2', key: 'k2', sync: { ...relay, token: 'new-token-xxxxxxxxxxxx' } };
  it('待完成的換金鑰保存在裝置；完成後切換新金鑰與新權杖；被搶先就放棄', () => {
    const withPending = normalizeSecret({ ...sec, pendingRotation: pending })!;
    expect(withPending.pendingRotation).toEqual(pending);
    expect(withPending.key).toBe('k1');
    const done = finishRotation(withPending);
    expect(done).toMatchObject({ key: 'k2', epoch: 2, keys: { 1: 'k1', 2: 'k2' }, rotations: { 2: 'r2' }, sync: pending.sync });
    expect(done.pendingRotation).toBeUndefined();
    expect(abandonRotation(withPending)).toEqual(sec);
  });

  it('收到別台同版本的新金鑰：改用它、放棄自己的待完成換金鑰、輸的金鑰留作解密', () => {
    const got = { ring: { epoch: 2, keys: { 1: 'k1', 2: 'kOther' }, rotations: { 2: 'rOther' }, alt: ['k2'] }, sync: { ...relay, token: 'other-token-xxxxxxxxxx' }, adopted: [{ epoch: 2, rotation: 'rOther', from: 'mom-phone' }] };
    const next = applyReceived({ ...sec, pendingRotation: pending }, got);
    expect(next).toMatchObject({ key: 'kOther', epoch: 2, alt: ['k2'], sync: got.sync });
    expect(next.pendingRotation).toBeUndefined();
    expect(normalizeSecret(next)).toMatchObject({ alt: ['k2'], rotations: { 2: 'rOther' } });
  });
});
