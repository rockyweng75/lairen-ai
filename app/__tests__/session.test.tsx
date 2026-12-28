import { webcrypto } from 'crypto';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { formatHlc, type Op } from '@home/shared';
import { SessionProvider, useSession } from '../src/data/session';
import { mutations } from '../src/data/mutations';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, getRandomBytes: (k: number) => globalThis.crypto.getRandomValues(new Uint8Array(k)) };
});
const mockKv = new Map<string, unknown>();
const mockSecrets = new Map<string, unknown>();
const mockOps = new Map<string, Op[]>();
// jest.mock 會提升到 import 之前：Map 要等用到時才取
function mockStore(map: () => Map<string, unknown>) {
  return { read: async (k: string) => map().get(k) ?? null, write: async (k: string, v: unknown) => { if (v === null) map().delete(k); else map().set(k, v); } };
}
jest.mock('../src/data/persist', () => ({ persist: mockStore(() => mockKv) }));
jest.mock('../src/data/secure', () => ({ secure: mockStore(() => mockSecrets) }));
jest.mock('../src/data/opstore', () => ({
  opStore: {
    load: async (hid: string) => [...(mockOps.get(hid) ?? [])],
    append: async (hid: string, ops: Op[]) => { mockOps.set(hid, [...(mockOps.get(hid) ?? []), ...ops]); },
  },
}));
jest.mock('../src/data/secrets', () => ({
  readSecret: async (k: string) => mockSecrets.get(k) ?? null,
  writeSecret: async (k: string, v: unknown) => { if (v === null) mockSecrets.delete(k); else mockSecrets.set(k, v); },
  prepareSecurity: async () => {}, readLevel: async () => 'standard', readModuleLock: async () => null, setSecurityLevel: async () => {},
  clearHouseholdLocal: async (hid: string) => { mockSecrets.delete(`household.${hid}`); mockKv.delete(`snapshot.${hid}`); mockOps.delete(hid); },
}));
jest.mock('../src/data/gdriveAuth', () => ({ getDriveToken: async () => null }));
jest.mock('../src/data/photos', () => ({ forgetPhotos: async () => {} }));
jest.mock('../src/widgets/bridge', () => ({ refreshWidgets: () => {} }));

const wrapper = ({ children }: { children: ReactNode }) => <SessionProvider>{children}</SessionProvider>;
const open = async () => {
  const h = await renderHook(() => useSession(), { wrapper });
  await waitFor(() => expect(h.result.current.status).not.toBe('loading'));
  return h;
};
const create = async (h: Awaited<ReturnType<typeof open>>) => {
  await act(async () => { await h.result.current.createHousehold({ name: '甜蜜的家', displayName: '爸爸', modules: ['inventory'], spaces: [], items: [] }); });
  return h.result.current.household!.id;
};

describe('工作階段（SessionProvider）', () => {
  beforeEach(() => { mockKv.clear(); mockSecrets.clear(); mockOps.clear(); });

  it('建立家庭後可用；重新打開 App 由本機紀錄還原', async () => {
    const h = await open();
    expect(h.result.current.status).toBe('noHousehold');
    const hid = await create(h);
    expect(h.result.current.status).toBe('ready');
    expect(h.result.current.me?.displayName).toBe('爸爸');
    // 沒設定同步：不能邀請，也不會產生邀請碼
    expect(h.result.current.canInvite).toBe(false);
    expect(h.result.current.newInviteCode()).toBeNull();
    expect(await h.result.current.deviceInviteCode()).toBeNull();
    await h.unmount();
    const again = await open();
    expect(again.result.current.status).toBe('ready');
    expect(again.result.current.household).toMatchObject({ id: hid, name: '甜蜜的家' });
    await again.unmount();
  });

  it('寫入後資料與解密函式都換新的識別（畫面以它們為 memo 相依），內容仍解得開', async () => {
    const h = await open();
    await create(h);
    const before = h.result.current;
    const sealed = before.sealPrivate({ note: '只有我' });
    await act(async () => { before.mutate(mutations.joinMember('m2', '媽媽', {})); });
    const after = h.result.current;
    expect(after.sync).not.toBe(before.sync);
    for (const k of ['openPersonal', 'openPrivate', 'openDirect'] as const) expect(after[k]).not.toBe(before[k]);
    expect(after.openPrivate(sealed)).toEqual({ note: '只有我' });
    expect(after.openPrivate('不是密文')).toBeNull();
    await h.unmount();
  });

  it('沒設定同步時移除成員只寫紀錄、不換金鑰；最後一位管理員不能移除', async () => {
    const h = await open();
    const hid = await create(h);
    await act(async () => { h.result.current.mutate(mutations.joinMember('m2', '媽媽', {})); });
    const key = h.result.current.secret!.key;
    await expect(h.result.current.removeMember(h.result.current.me!.id)).rejects.toThrow();
    let r: Awaited<ReturnType<typeof h.result.current.removeMember>> | undefined;
    await act(async () => { r = await h.result.current.removeMember('m2'); });
    expect(r).toMatchObject({ rotated: false, householdRotated: false, pending: false });
    expect(h.result.current.sync.entities.member.m2.isDeleted).toBe(true);
    expect(h.result.current.secret).toMatchObject({ key, epoch: 1 });
    expect(mockSecrets.has(`household.${hid}`)).toBe(true);
    await h.unmount();
  });

  it('收到移除裝置的紀錄：它超過上限的紀錄要拿掉，重複收到不再計入', async () => {
    const h = await open();
    await create(h);
    const from = (seq: number, o: Partial<Op>): Op => ({ id: `x-${o.entity}-${seq}`, device: 'lost', seq, hlc: formatHlc({ ms: Date.now() + seq, counter: 0, device: 'lost' }), author: 'm2', kind: 'create', ...o } as Op);
    const item = (seq: number) => from(seq, { entity: 'item', entityId: `i${seq}`, fields: { name: `物品${seq}` } });
    await act(async () => { expect(await h.result.current.receiveOps([item(1), item(2)])).toBe(2); });
    expect(Object.keys(h.result.current.sync.entities.item ?? {}).sort()).toEqual(['i1', 'i2']);
    const revoke = { ...from(3, { entity: 'deviceRevoke', entityId: 'lost', fields: { deviceId: 'lost', member: 'm2', upToSeq: 1 } }), device: 'other', seq: 1 } as Op;
    await act(async () => { expect(await h.result.current.receiveOps([revoke, item(1)])).toBe(1); });
    expect(Object.keys(h.result.current.sync.entities.item ?? {})).toEqual(['i1']);
    await h.unmount();
  });

  it('離開家庭：機密與紀錄清掉、換新的成員身分', async () => {
    const h = await open();
    const hid = await create(h);
    await act(async () => { await h.result.current.leaveHousehold(); });
    expect(h.result.current.status).toBe('noHousehold');
    expect(h.result.current.household).toBeNull();
    expect(h.result.current.secret).toBeNull();
    expect(mockSecrets.has(`household.${hid}`)).toBe(false);
    expect(mockOps.has(hid)).toBe(false);
    await h.unmount();
  });
});
