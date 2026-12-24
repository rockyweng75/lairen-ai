import { webcrypto } from 'crypto';
import { applyOp, emptyMaterialized, generateDeviceKeyPair, HlcClock, type Op, type OnlineConfig } from '@home/shared';
import { mutations, type Mutation } from '../src/data/mutations';
import { mergeLifeKeys, reconcileKeyShares, removalKeyShareHint, toggleKeyShare, usableShares, type KeyShareLocal, type OwnSecrets } from '../src/data/keyShare';
import type { SyncState } from '../src/data/sync';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, getRandomBytes: (k: number) => globalThis.crypto.getRandomValues(new Uint8Array(k)) };
});
jest.mock('../src/data/gdriveAuth', () => ({ getDriveToken: async () => null }));
jest.mock('../src/data/persist', () => ({ persist: { read: async () => null, write: async () => {} } }));
jest.mock('../src/data/secrets', () => ({ readSecret: async () => null, writeSecret: async () => {} }));

const H = 'h93';
const SECRET = 'TDX-CLIENT-SECRET-0123456789abcdef';

function log() {
  const m = emptyMaterialized();
  const sent: Op[] = [];
  const seqs: Record<string, number> = {};
  let t = Date.parse('2026-11-26T02:00:00Z');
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

function home() {
  const l = log();
  const keys = { dad: generateDeviceKeyPair(), mom: generateDeviceKeyPair(), kid: generateDeviceKeyPair() };
  l.run(mutations.createHousehold({ name: '甜蜜的家', memberId: 'dad', displayName: '爸爸', modules: ['inventory'], spaces: [], items: [], devices: { 'dad-phone': keys.dad.publicKey } }), 'dad-phone', 'dad');
  l.run(mutations.joinMember('mom', '媽媽', { 'mom-phone': keys.mom.publicKey }), 'mom-phone', 'mom');
  return { l, keys };
}
type Home = ReturnType<typeof home>;
const meOf = (h: Home, who: 'dad' | 'mom' | 'kid') => ({ member: who, deviceId: `${who}-phone`, privateKey: h.keys[who].privateKey, publicKey: h.keys[who].publicKey });
const local = (): KeyShareLocal => ({ householdId: H, in: [], waiting: [], optOut: false, out: {}, salt: 'salt' });
const dadOwn = (secret = SECRET): OwnSecrets => ({ life: { tdx: { clientId: 'dad-id', clientSecret: secret } }, ai: null, unlockCode: null });
const none: OwnSecrets = { life: {}, ai: null, unlockCode: null };

/** 爸爸開啟分享 TDX，回傳爸爸的本機狀態 */
function share(h: Home): KeyShareLocal {
  const r = toggleKeyShare({ householdId: H, s: h.l.s, me: meOf(h, 'dad'), local: local(), own: dadOwn(), service: 'tdx', on: true });
  if (typeof r === 'string') throw new Error(r);
  h.l.run(mutations.keyShare(r.plan!), 'dad-phone', 'dad');
  return r.local;
}

describe('#93 金鑰分享給家人（App 端）', () => {
  it('爸爸分享 TDX → 媽媽同步後收到；紀錄裡沒有金鑰明文', () => {
    const h = home();
    share(h);
    const mom = reconcileKeyShares({ householdId: H, s: h.l.s, me: meOf(h, 'mom'), local: local(), own: none });
    expect(mom.local.in).toHaveLength(1);
    expect(mom.local.in[0]).toMatchObject({ service: 'tdx', owner: 'dad' });
    expect(JSON.stringify(h.l.sent)).not.toContain(SECRET);
    expect(JSON.stringify(h.l.sent)).not.toContain('dad-id');
    // 分享紀錄、封裝與刪除同一個 operationId
    const ops = h.l.sent.filter((o) => o.entity === 'keyShare' || o.entity === 'keyShareGrant');
    expect(new Set(ops.map((o) => o.fields?.operationId)).size).toBe(1);
  });

  it('使用順序：自己的金鑰 ＞ 家人分享的；關閉「使用家人分享的金鑰」就不用', () => {
    const h = home();
    share(h);
    const mom = reconcileKeyShares({ householdId: H, s: h.l.s, me: meOf(h, 'mom'), local: local(), own: none }).local;
    const shared = usableShares(mom, H);
    expect(mergeLifeKeys({}, shared)).toEqual({ keys: { tdx: { clientId: 'dad-id', clientSecret: SECRET } }, sharedBy: { tdx: 'dad' } });
    expect(mergeLifeKeys({ tdx: { clientId: 'mom', clientSecret: 'mine' } }, shared)).toEqual({ keys: { tdx: { clientId: 'mom', clientSecret: 'mine' } }, sharedBy: {} });
    expect(usableShares({ ...mom, optOut: true }, H)).toEqual([]);
    expect(usableShares(mom, 'other-household')).toEqual([]);
  });

  it('停止分享：媽媽同步後刪除本機副本', () => {
    const h = home();
    let dad = share(h);
    let mom = reconcileKeyShares({ householdId: H, s: h.l.s, me: meOf(h, 'mom'), local: local(), own: none }).local;
    expect(mom.in).toHaveLength(1);
    const r = toggleKeyShare({ householdId: H, s: h.l.s, me: meOf(h, 'dad'), local: dad, own: dadOwn(), service: 'tdx', on: false });
    if (typeof r === 'string') throw new Error(r);
    h.l.run(mutations.keyShare(r.plan!), 'dad-phone', 'dad');
    dad = r.local;
    expect(dad.out).toEqual({});
    mom = reconcileKeyShares({ householdId: H, s: h.l.s, me: meOf(h, 'mom'), local: mom, own: none }).local;
    expect(mom.in).toEqual([]);
  });

  it('爸爸清除自己的金鑰 → 自動停止分享；換金鑰 → 新版本，媽媽拿到新金鑰', () => {
    const h = home();
    const dad = share(h);
    const up = reconcileKeyShares({ householdId: H, s: h.l.s, me: meOf(h, 'dad'), local: dad, own: dadOwn('NEW-SECRET-zzzzzzzzzzzzzzzz') });
    expect(up.plans).toHaveLength(1);
    expect(up.plans[0].share.version).toBe(2);
    h.l.run(mutations.keyShare(up.plans[0]), 'dad-phone', 'dad');
    const mom = reconcileKeyShares({ householdId: H, s: h.l.s, me: meOf(h, 'mom'), local: local(), own: none }).local;
    expect((mom.in[0].secret as { clientSecret: string }).clientSecret).toBe('NEW-SECRET-zzzzzzzzzzzzzzzz');
    // 沒變化時不寫紀錄
    expect(reconcileKeyShares({ householdId: H, s: h.l.s, me: meOf(h, 'dad'), local: up.local, own: dadOwn('NEW-SECRET-zzzzzzzzzzzzzzzz') }).plans).toEqual([]);
    const stop = reconcileKeyShares({ householdId: H, s: h.l.s, me: meOf(h, 'dad'), local: up.local, own: none });
    expect(stop.plans[0].share.active).toBe(false);
    expect(stop.local.out).toEqual({});
  });

  it('新裝置先等待，爸爸的裝置在線同步時補封', () => {
    const h = home();
    const dad = share(h);
    h.l.run(mutations.joinMember('kid', '小明', { 'kid-phone': h.keys.kid.publicKey }), 'kid-phone', 'kid');
    const kid0 = reconcileKeyShares({ householdId: H, s: h.l.s, me: meOf(h, 'kid'), local: local(), own: none }).local;
    expect(kid0.in).toEqual([]);
    expect(kid0.waiting).toEqual([{ shareId: 'tdx:dad-phone', service: 'tdx', owner: 'dad' }]);
    const fill = reconcileKeyShares({ householdId: H, s: h.l.s, me: meOf(h, 'dad'), local: dad, own: dadOwn() });
    expect(fill.plans[0].grants.map((g) => g.recipient)).toEqual(['kid-phone']);
    h.l.run(mutations.keyShare(fill.plans[0]), 'dad-phone', 'dad');
    const kid = reconcileKeyShares({ householdId: H, s: h.l.s, me: meOf(h, 'kid'), local: kid0, own: none }).local;
    expect(kid.in).toHaveLength(1);
    expect(kid.waiting).toEqual([]);
  });

  it('移除成員後：被移除的裝置刪除副本、收不到更新；爸爸的裝置刪掉它的封裝；畫面有換金鑰提醒', () => {
    const h = home();
    const dad = share(h);
    const mom0 = reconcileKeyShares({ householdId: H, s: h.l.s, me: meOf(h, 'mom'), local: local(), own: none }).local;
    expect(mom0.in).toHaveLength(1);
    h.l.run(mutations.removeMember(h.l.s, 'mom'), 'dad-phone', 'dad');
    const mom = reconcileKeyShares({ householdId: H, s: h.l.s, me: meOf(h, 'mom'), local: mom0, own: none }).local;
    expect(mom.in).toEqual([]);
    const fill = reconcileKeyShares({ householdId: H, s: h.l.s, me: meOf(h, 'dad'), local: dad, own: dadOwn() });
    expect(fill.plans[0].deleteGrants).toEqual(['tdx:dad-phone:mom-phone:v1']);
    h.l.run(mutations.keyShare(fill.plans[0]), 'dad-phone', 'dad');
    const up = reconcileKeyShares({ householdId: H, s: h.l.s, me: meOf(h, 'dad'), local: fill.local, own: dadOwn('ROTATED-SECRET-yyyyyyyyyyyy') });
    expect(up.plans[0].grants).toEqual([]);
    expect(removalKeyShareHint(h.l.s)).toContain('TDX 運輸資料');
  });

  it('分享線上模型金鑰：綁定主機必須與服務一致', () => {
    const h = home();
    const ai: OnlineConfig & { boundHost: string } = { provider: 'claude', apiKey: 'sk-ant-api-xxxxxxxxxxxxxxxx', model: 'claude-x', baseUrl: '', boundHost: 'https://api.anthropic.com' };
    const r = toggleKeyShare({ householdId: H, s: h.l.s, me: meOf(h, 'dad'), local: local(), own: { life: {}, ai, unlockCode: null }, service: 'ai', on: true });
    if (typeof r === 'string') throw new Error(r);
    h.l.run(mutations.keyShare(r.plan!), 'dad-phone', 'dad');
    const mom = reconcileKeyShares({ householdId: H, s: h.l.s, me: meOf(h, 'mom'), local: local(), own: none }).local;
    expect(mom.in[0]).toMatchObject({ service: 'ai', hosts: ['https://api.anthropic.com'] });
    const bad = toggleKeyShare({ householdId: H, s: h.l.s, me: meOf(h, 'dad'), local: local(), own: { life: {}, ai: { ...ai, boundHost: 'https://evil.example.com' }, unlockCode: null }, service: 'ai', on: true });
    expect(typeof bad).toBe('string');
  });

  it('沒有金鑰不能開始分享；不可分享的種類被 mutations 擋下', () => {
    const h = home();
    expect(toggleKeyShare({ householdId: H, s: h.l.s, me: meOf(h, 'dad'), local: local(), own: none, service: 'tdx', on: true })).toBe('這台還沒有設定這把金鑰');
    const fake = { shareId: 'household:dad-phone', share: { service: 'household', owner: 'dad', ownerDevice: 'dad-phone', ownerPub: 'x', version: 1, hosts: [], active: true }, grants: [], deleteGrants: [], isNew: true, changed: true };
    expect(mutations.keyShare(fake as never)).toBe('這種金鑰不能分享');
  });
});
