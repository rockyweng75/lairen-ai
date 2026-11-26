import { describe, expect, it } from 'vitest';
import { webcrypto } from 'crypto';
import {
  generateDeviceKeyPair, hostsFor, redact, isShareableService, keyFingerprint, keyShareGrantId, openKeyShare, planKeyShare, receiveKeyShares, sealKeyShare, sharedKeyAllowed, validSharedSecret,
  type KeyShare, type KeyShareGrant, type KeySharePlan, type KeyShareSecret, type MemberDevices, type RevokeMark,
} from '../src';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;

const H = 'household-93';
const TDX: KeyShareSecret = { service: 'tdx', value: { clientId: 'dad-client-id', clientSecret: 'TDX-SECRET-abcdefghijklmnop' } };

function family() {
  const dev = (id: string, member: string) => ({ id, member, keys: generateDeviceKeyPair() });
  const phone = dev('dad-phone', 'dad');
  const tablet = dev('dad-tablet', 'dad');
  const mom = dev('mom-phone', 'mom');
  const kid = dev('kid-phone', 'kid');
  const members: MemberDevices[] = [
    { id: 'dad', devices: { [phone.id]: phone.keys.publicKey, [tablet.id]: tablet.keys.publicKey } },
    { id: 'mom', devices: { [mom.id]: mom.keys.publicKey } },
    { id: 'kid', devices: { [kid.id]: kid.keys.publicKey } },
  ];
  return { phone, tablet, mom, kid, members };
}
type F = ReturnType<typeof family>;
type Dev = F['phone'];
const me = (d: Dev) => ({ member: d.member, deviceId: d.id, privateKey: d.keys.privateKey, publicKey: d.keys.publicKey });
const ok = (r: KeySharePlan | string): KeySharePlan => {
  if (typeof r === 'string') throw new Error(r);
  return r;
};

/** 模擬紀錄：套用規劃結果（封裝 create、刪除軟刪除） */
class Store {
  shares = new Map<string, KeyShare>();
  grants = new Map<string, KeyShareGrant>();
  apply(p: KeySharePlan) {
    this.shares.set(p.shareId, p.share);
    for (const id of p.deleteGrants) this.grants.delete(id);
    for (const g of p.grants) this.grants.set(keyShareGrantId(g.share, g.recipient, g.version), g);
  }
  shareRows = () => [...this.shares].map(([id, s]) => ({ ...s, id }));
  grantRows = () => [...this.grants].map(([id, g]) => ({ ...g, id }));
}
const plan = (f: F, st: Store, mode: 'start' | 'update' | 'fill' | 'stop', secret: KeyShareSecret | null = TDX, members = f.members, revokes: RevokeMark[] = []) =>
  ok(planKeyShare({ householdId: H, me: me(f.phone), mode, secret, service: 'tdx', existing: st.shares.get(`tdx:${f.phone.id}`) ?? null, grants: st.grantRows(), members, revokes }));
const recv = (f: F, st: Store, d: Dev, members = f.members, revokes: RevokeMark[] = [], householdId = H) =>
  receiveKeyShares({ householdId, me: me(d), shares: st.shareRows(), grants: st.grantRows(), members, revokes });

describe('#93 金鑰分享：逐裝置點對點封裝', () => {
  it('開始分享：封裝給每台有效裝置（不含自己），收件端解得開', () => {
    const f = family();
    const st = new Store();
    const p = plan(f, st, 'start');
    expect(p.share).toMatchObject({ service: 'tdx', owner: 'dad', ownerDevice: 'dad-phone', version: 1, active: true, hosts: ['https://tdx.transportdata.tw'] });
    expect(p.grants.map((g) => g.recipient).sort()).toEqual(['dad-tablet', 'kid-phone', 'mom-phone']);
    st.apply(p);
    const r = recv(f, st, f.mom);
    expect(r.received).toHaveLength(1);
    expect(r.received[0]).toMatchObject({ service: 'tdx', owner: 'dad', version: 1, secret: TDX.value });
  });

  it('分享紀錄與封裝紀錄不含金鑰明文', () => {
    const f = family();
    const st = new Store();
    st.apply(plan(f, st, 'start'));
    const text = JSON.stringify([...st.shares.values(), ...st.grants.values()]);
    expect(text).not.toContain('TDX-SECRET');
    expect(text).not.toContain('dad-client-id');
  });

  it('錯裝置、錯家庭、錯版本、錯服務、竄改密文都解不開', () => {
    const f = family();
    const g = sealKeyShare(H, { deviceId: f.phone.id, privateKey: f.phone.keys.privateKey, publicKey: f.phone.keys.publicKey }, { deviceId: f.mom.id, publicKey: f.mom.keys.publicKey },
      { share: 'tdx:dad-phone', service: 'tdx', version: 1, hosts: ['https://tdx.transportdata.tw'], secret: TDX.value });
    expect(openKeyShare(H, { deviceId: f.mom.id, privateKey: f.mom.keys.privateKey }, g).secret).toEqual(TDX.value);
    // 錯裝置（別台私鑰、或把 recipient 改成自己）
    expect(() => openKeyShare(H, { deviceId: f.kid.id, privateKey: f.kid.keys.privateKey }, g)).toThrow();
    expect(() => openKeyShare(H, { deviceId: f.kid.id, privateKey: f.kid.keys.privateKey }, { ...g, recipient: f.kid.id, recipientPub: f.kid.keys.publicKey })).toThrow();
    // 錯家庭
    expect(() => openKeyShare('other-household', { deviceId: f.mom.id, privateKey: f.mom.keys.privateKey }, g)).toThrow();
    // 錯版本、錯服務、錯紀錄 id（AAD）
    expect(() => openKeyShare(H, { deviceId: f.mom.id, privateKey: f.mom.keys.privateKey }, { ...g, version: 2 })).toThrow();
    expect(() => openKeyShare(H, { deviceId: f.mom.id, privateKey: f.mom.keys.privateKey }, { ...g, service: 'cwa' })).toThrow();
    expect(() => openKeyShare(H, { deviceId: f.mom.id, privateKey: f.mom.keys.privateKey }, { ...g, share: 'tdx:kid-phone' })).toThrow();
    // 冒用寄件裝置
    expect(() => openKeyShare(H, { deviceId: f.mom.id, privateKey: f.mom.keys.privateKey }, { ...g, from: f.kid.id, fromPub: f.kid.keys.publicKey })).toThrow();
    // 竄改密文
    const bad = g.sealed.slice(0, -4) + (g.sealed.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    expect(() => openKeyShare(H, { deviceId: f.mom.id, privateKey: f.mom.keys.privateKey }, { ...g, sealed: bad })).toThrow();
  });

  it('收件端不收：擁有者裝置被移除、擁有者公鑰不一致、擁有者成員被刪除', () => {
    const f = family();
    const st = new Store();
    st.apply(plan(f, st, 'start'));
    expect(recv(f, st, f.mom, f.members, [{ deviceId: f.phone.id }]).received).toHaveLength(0);
    const swapped = f.members.map((m) => (m.id === 'dad' ? { ...m, devices: { ...m.devices, [f.phone.id]: f.kid.keys.publicKey } } : m));
    expect(recv(f, st, f.mom, swapped).received).toHaveLength(0);
    const gone = f.members.map((m) => (m.id === 'dad' ? { ...m, isDeleted: true } : m));
    expect(recv(f, st, f.mom, gone).received).toHaveLength(0);
  });

  it('停止分享（撤銷）：封裝全部刪除，收件端不再保留', () => {
    const f = family();
    const st = new Store();
    st.apply(plan(f, st, 'start'));
    const stop = plan(f, st, 'stop');
    expect(stop.share.active).toBe(false);
    expect(stop.deleteGrants).toHaveLength(3);
    st.apply(stop);
    expect(st.grants.size).toBe(0);
    expect(recv(f, st, f.mom)).toEqual({ received: [], waiting: [] });
    // 重新開始：版本繼續往上
    st.apply(plan(f, st, 'start'));
    expect(st.shares.get('tdx:dad-phone')!.version).toBe(2);
    expect(recv(f, st, f.mom).received[0].version).toBe(2);
  });

  it('換金鑰：版本＋1、舊版本封裝刪除，收件端拿到新金鑰', () => {
    const f = family();
    const st = new Store();
    st.apply(plan(f, st, 'start'));
    const NEW: KeyShareSecret = { service: 'tdx', value: { clientId: 'dad-client-id', clientSecret: 'NEW-SECRET-zzzzzzzzzzzz' } };
    const up = plan(f, st, 'update', NEW);
    expect(up.share.version).toBe(2);
    expect(up.deleteGrants).toHaveLength(3);
    st.apply(up);
    expect([...st.grants.values()].every((g) => g.version === 2)).toBe(true);
    expect(recv(f, st, f.kid).received[0].secret).toEqual(NEW.value);
  });

  it('移除裝置後更新金鑰：被移除的裝置收不到新版本（不用等換家庭金鑰）', () => {
    const f = family();
    const st = new Store();
    st.apply(plan(f, st, 'start'));
    const revokes: RevokeMark[] = [{ deviceId: f.kid.id, member: 'kid', publicKey: f.kid.keys.publicKey }];
    // 只刪掉成員資料裡的裝置也一樣
    const NEW: KeyShareSecret = { service: 'tdx', value: { clientId: 'x', clientSecret: 'ROTATED-SECRET-qqqqqqqq' } };
    st.apply(plan(f, st, 'update', NEW, f.members, revokes));
    expect([...st.grants.values()].some((g) => g.recipient === f.kid.id)).toBe(false);
    // 被移除的裝置（它自己看到移除紀錄）不保留；就算它不理會移除紀錄，也沒有新版本的封裝
    expect(recv(f, st, f.kid, f.members, revokes).received).toHaveLength(0);
    expect(recv(f, st, f.kid, f.members, []).received).toHaveLength(0);
    expect(recv(f, st, f.mom, f.members, revokes).received[0].secret).toEqual(NEW.value);
  });

  it('補封：新裝置先顯示等待，擁有者裝置在線時只補封給缺的裝置；已移除裝置的封裝刪掉', () => {
    const f = family();
    const st = new Store();
    st.apply(plan(f, st, 'start'));
    const grandma = { id: 'grandma-phone', member: 'grandma', keys: generateDeviceKeyPair() };
    const members = [...f.members, { id: 'grandma', devices: { [grandma.id]: grandma.keys.publicKey } }];
    const w = recv(f, st, grandma, members);
    expect(w.received).toHaveLength(0);
    expect(w.waiting).toEqual([{ shareId: 'tdx:dad-phone', service: 'tdx', owner: 'dad' }]);
    const revokes: RevokeMark[] = [{ deviceId: f.kid.id }];
    const fill = plan(f, st, 'fill', TDX, members, revokes);
    expect(fill.share.version).toBe(1);
    expect(fill.grants.map((g) => g.recipient)).toEqual(['grandma-phone']);
    expect(fill.deleteGrants).toEqual([keyShareGrantId('tdx:dad-phone', f.kid.id, 1)]);
    st.apply(fill);
    expect(recv(f, st, grandma, members, revokes).received[0].secret).toEqual(TDX.value);
    // 沒有缺的裝置：不用寫紀錄
    expect(plan(f, st, 'fill', TDX, members, revokes).changed).toBe(false);
  });

  it('只有擁有者那台能修改；被移除的擁有者裝置不能分享', () => {
    const f = family();
    const st = new Store();
    st.apply(plan(f, st, 'start'));
    expect(planKeyShare({ householdId: H, me: me(f.tablet), mode: 'update', secret: TDX, service: 'tdx', existing: st.shares.get('tdx:dad-phone')!, grants: st.grantRows(), members: f.members, revokes: [] })).toBe('只有分享的那台裝置能修改');
    expect(planKeyShare({ householdId: H, me: me(f.phone), mode: 'start', secret: TDX, service: 'tdx', existing: null, grants: [], members: f.members, revokes: [{ deviceId: f.phone.id }] })).toBe('這台裝置已被移除');
  });

  it('不可分享的金鑰：家庭金鑰、個人帳金鑰、同步權杖、雲端硬碟授權', () => {
    for (const s of ['household', 'personal', 'sync', 'relayToken', 'gdrive']) expect(isShareableService(s)).toBe(false);
    const f = family();
    expect(planKeyShare({ householdId: H, me: me(f.phone), mode: 'start', secret: TDX, service: 'household' as never, existing: null, grants: [], members: f.members, revokes: [] })).toBe('這種金鑰不能分享');
    expect(() => sealKeyShare(H, { deviceId: f.phone.id, privateKey: f.phone.keys.privateKey, publicKey: f.phone.keys.publicKey }, { deviceId: f.mom.id, publicKey: f.mom.keys.publicKey },
      { share: 'x', service: 'sync' as never, version: 1, hosts: [], secret: 'tok' })).toThrow();
  });

  it('主機白名單（#57）：線上模型金鑰的綁定主機要和服務一致，分享的金鑰只送到原服務主機', () => {
    const ai = (o: Partial<{ provider: string; baseUrl: string; boundHost: string }>): KeyShareSecret => ({ service: 'ai', value: { provider: 'claude', apiKey: 'sk-ant-xxxxxxxxxxxxxxxx', model: 'm', baseUrl: '', boundHost: 'https://api.anthropic.com', ...o } });
    expect(hostsFor(ai({}))).toEqual(['https://api.anthropic.com']);
    expect(hostsFor(ai({ boundHost: 'https://evil.example.com' }))).toBeNull();
    expect(hostsFor(ai({ provider: 'compatible', baseUrl: 'https://llm.example.com/v1', boundHost: 'https://llm.example.com' }))).toEqual(['https://llm.example.com']);
    expect(hostsFor(ai({ provider: 'compatible', baseUrl: 'http://8.8.8.8/v1', boundHost: 'http://8.8.8.8' }))).toBeNull();
    expect(validSharedSecret('tdx', TDX.value, ['https://evil.example.com'])).toBe(false);
    expect(sharedKeyAllowed(['https://tdx.transportdata.tw'], 'https://tdx.transportdata.tw/auth/x')).toBe(true);
    expect(sharedKeyAllowed(['https://tdx.transportdata.tw'], 'https://tdx.transportdata.tw.evil.com/auth')).toBe(false);
    // 竄改主機的分享紀錄：收件端不收
    const f = family();
    const st = new Store();
    st.apply(plan(f, st, 'start'));
    st.shares.set('tdx:dad-phone', { ...st.shares.get('tdx:dad-phone')!, hosts: ['https://evil.example.com'] });
    expect(recv(f, st, f.mom).received).toHaveLength(0);
  });

  it('金鑰指紋：加鹽、換金鑰才改變', () => {
    const a = keyFingerprint('salt-1', TDX);
    expect(a).toBe(keyFingerprint('salt-1', TDX));
    expect(a).not.toBe(keyFingerprint('salt-2', TDX));
    expect(a).not.toBe(keyFingerprint('salt-1', { service: 'tdx', value: { clientId: 'dad-client-id', clientSecret: 'other' } }));
    expect(a).not.toContain('TDX-SECRET');
  });

  it('回報日誌遮罩：分享的金鑰與封裝密文都被 redact 遮掉', () => {
    const f = family();
    const st = new Store();
    st.apply(plan(f, st, 'start'));
    const g = [...st.grants.values()][0];
    const log = `收到分享 ${JSON.stringify({ clientSecret: TDX.value.clientSecret })} sealed=${g.sealed} key=sk-ant-api03-abcdefghijklmnopqrstuvwx`; // check-secrets: allow（測試用假金鑰）
    const out = redact(log);
    expect(out).not.toContain(TDX.value.clientSecret);
    expect(out).not.toContain(g.sealed);
    expect(out).not.toContain('sk-ant-api03');
  });
});
