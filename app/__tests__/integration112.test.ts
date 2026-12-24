import { webcrypto } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { addDays, applyOp, decryptBackup, emptyMaterialized, encryptBackup, generateDeviceKeyPair, HlcClock, todayTaipei, type CircleFeed, type NotifyView, type Op, type OnlineRequest } from '@home/shared';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, getRandomBytes: (k: number) => globalThis.crypto.getRandomValues(new Uint8Array(k)) };
});
const mockSecrets = new Map<string, unknown>();
const mockKv = new Map<string, unknown>();
jest.mock('../src/data/secrets', () => ({
  readSecret: async (k: string) => mockSecrets.get(k) ?? null,
  writeSecret: async (k: string, v: unknown) => { if (v == null) mockSecrets.delete(k); else mockSecrets.set(k, JSON.parse(JSON.stringify(v))); },
}));
jest.mock('../src/data/persist', () => ({
  persist: { read: async (k: string) => mockKv.get(k) ?? null, write: async (k: string, v: unknown) => { if (v == null) mockKv.delete(k); else mockKv.set(k, v); } },
}));

/* eslint-disable import/first */
import { loanSources, resetCirclesCache, type CircleCache, type CircleState } from '../src/modules/inventory/circles';
import { applyBackupExtras, BACKUP_QR_MAX, buildBackup, RESTORE_NOTICE_KEY, restorePlan } from '../src/data/householdBackup';
import type { Profile } from '../src/data/localStore';
import { areaAllowed } from '../src/data/modules';
import { areaLockKey, maskNotices, maskPush } from '../src/data/moduleLock';
import { mutations, type Mutation } from '../src/data/mutations';
import { candidates, myNotifications, rulesOf } from '../src/data/notifications';
import { forbiddenFrom, guardOnlineCall } from '../src/data/onlineScope';
import { understand } from '../src/data/assistant';
import type { SyncState } from '../src/data/sync';
import type { HouseholdSecret } from '../src/data/syncManager';
import { restoreNoticeText } from '../src/features/RestoreNotice';

const FAST = { name: 'scrypt' as const, N: 2 ** 10, r: 8, p: 1 };
const today = todayTaipei();

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  let t = Date.parse('2026-11-26T02:00:00Z');
  const clock = new HlcClock('w', undefined, () => (t += 10));
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run(mu: Mutation | string) {
      if (typeof mu === 'string') throw new Error(mu);
      mu.ops.forEach((o, i) => applyOp(m, { ...o, id: `w-${seq + 1}-${i}`, device: 'w', seq: ++seq, hlc: clock.tick(), author: 'dad' } as Op));
      return mu;
    },
  };
}

/** 王家：電鑽借給李家（明天到期）；向陳家借的帳篷已逾期；張家申請借梯子 */
function scenario() {
  const d = device();
  const asset = (name: string) => { const m = mutations.createAsset({ name, tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: null }); d.run(m); return m.itemId; };
  const drillId = asset('電鑽');
  const ladderId = asset('梯子');
  d.run(mutations.markForCircle(d.s, drillId, { mode: 'lend', circles: ['C1'] }));
  d.run(mutations.markForCircle(d.s, ladderId, { mode: 'lend', circles: ['C1'] }));
  d.run(mutations.circleLoan(d.s, { request: 'L1', circle: 'C1', itemId: drillId, borrower: 'lee-home', borrowerNick: '李家', action: 'lend', dueDate: addDays(today, 1) }));
  const circle: CircleState = {
    id: 'C1', name: '巷口鄰居', householdId: 'wang-home', myNick: '王家', ring: { epoch: 1, keys: { 1: 'CIRCLE-RING-KEY-SENTINEL' } }, keys: { privateKey: 'CIRCLE-PRIV-SENTINEL', publicKey: 'pub' },
    readToken: 'READ-TOKEN-SENTINEL-0001', members: [{ household: 'chen-home', nick: '陳家', channel: { kind: 'relay', url: 'http://relay', household: 'chen-home', token: 'CHEN-READ-TOKEN-SENTINEL' }, pub: 'p', joinedAt: '2026-11-26T00:00:00Z' }, { household: 'zhang-home', nick: '張家', channel: null, pub: 'p', joinedAt: '2026-11-26T00:00:00Z' }],
    removed: [], blocked: [], pending: [], requests: [{ id: 'R1', to: 'chen-home', item: 'tent', kind: 'borrow', status: 'requested', dueDate: addDays(today, 5), at: '2026-11-20T00:00:00Z' }],
    rekeys: [], version: 3, createdBy: 'wang-home', createdAt: '2026-11-20T00:00:00Z', joinedAt: '2026-11-20T00:00:00Z', errors: { 'chen-home': '讀取失敗' },
  };
  const feed = (household: string, nick: string, p: Partial<CircleFeed>): CircleFeed => ({ v: 1, circle: 'C1', household, nick, version: 1, epoch: 1, items: [], requests: [], replies: [], members: [], ...p });
  const cache: CircleCache = {
    C1: {
      'chen-home': { at: '2026-11-27T00:00:00Z', feed: feed('chen-home', '陳家', { items: [{ id: 'tent', name: '露營帳篷', mode: 'lend', status: 'lent', borrower: 'wang-home', note: '附營釘' }], replies: [{ request: 'R1', from: 'wang-home', item: 'tent', status: 'lent', dueDate: addDays(today, -2), at: '2026-11-21T00:00:00Z' }] }) },
      'zhang-home': { at: '2026-11-27T00:00:00Z', feed: feed('zhang-home', '張家', { requests: [{ id: 'Q1', to: 'wang-home', item: ladderId, kind: 'borrow', status: 'requested', dueDate: null, message: '週六去拿', at: '2026-11-27T00:00:00Z' }] }) },
    },
  };
  return { d, circle, cache, drillId, ladderId };
}

describe('#112 親友圈歸入倉管模組（上鎖與停用）', () => {
  it('/circles 屬於倉管：倉管上鎖要驗證、倉管停用時不能進', () => {
    expect(areaLockKey('circles')).toBe('inventory');
    const s = { entities: { module: { inventory: { id: 'inventory', key: 'inventory', isEnabled: false }, ledger: { id: 'ledger', key: 'ledger', isEnabled: true } } } } as unknown as SyncState;
    expect(areaAllowed(s, 'circles')).toBe(false);
    expect(areaAllowed(s, 'household')).toBe(true);
  });
  it('借用通知在倉管上鎖時不列內容、推播改通用文字', () => {
    const { d, circle, cache } = scenario();
    const list = myNotifications(d.s, { id: 'dad', role: 'Admin' }, today, new Date().toISOString(), loanSources(d.s, [circle], cache)).filter((n) => n.category === 'Loan') as NotifyView[];
    expect(list.length).toBe(3);
    const masked = maskNotices(list, new Set(['inventory']));
    expect(masked.shown).toEqual([]);
    expect(masked.locked[0].text).toBe('居家倉管有 3 筆待處理');
    const p = maskPush({ id: 'x', at: 0, title: list[0].title, body: list[0].body, keys: [list[0].key] }, () => 'inventory', new Set(['inventory']));
    expect(p.title).toBe('居家倉管有新的提醒');
    expect(JSON.stringify(p)).not.toMatch(/電鑽|李家|張家|帳篷/);
  });
  it('親友圈畫面的邀請碼與回覆碼都用敏感畫面保護（FLAG_SECURE＋解鎖）', () => {
    for (const f of ['index.tsx', '[id].tsx']) {
      const src = readFileSync(join(__dirname, '../src/modules/inventory/screens/circles', f), 'utf8');
      expect(src).toContain('useSensitiveScreen(');
      const lines = src.split('\n');
      const qr = lines.map((l, i) => [l, i] as const).filter(([l]) => l.includes('<QrCode'));
      expect(qr.length).toBeGreaterThan(0);
      // 每個 QR Code 前 3 行內都有「還沒解鎖就顯示 SensitiveGate」
      for (const [, i] of qr) expect(lines.slice(Math.max(0, i - 3), i).join('\n')).toMatch(/sensitive\.locked \? <SensitiveGate/);
    }
  });
});

describe('#112 借用到期提醒與今天頁待處理', () => {
  it('借出（自家紀錄）、借入（物主回覆）、別家的申請都會產生通知', () => {
    const { d, circle, cache } = scenario();
    const src = loanSources(d.s, [circle], cache);
    expect(src.lent).toEqual([expect.objectContaining({ id: 'L1', itemName: '電鑽', nick: '李家', dueDate: addDays(today, 1) })]);
    expect(src.borrowed).toEqual([expect.objectContaining({ id: 'R1', itemName: '露營帳篷', nick: '陳家', dueDate: addDays(today, -2) })]);
    expect(src.requests).toEqual([expect.objectContaining({ id: 'Q1', itemName: '梯子', nick: '張家', message: '週六去拿' })]);
    const titles = candidates(d.s, rulesOf(d.s), today, undefined, undefined, src).filter((n) => n.category === 'Loan').map((n) => n.title);
    expect(titles).toEqual(['李家借的「電鑽」明天到期', '向陳家借的「露營帳篷」已逾期 2 天', '張家想借「梯子」']);
  });
  it('借出中的物品被刪除：照樣提醒（東西還在對方那裡），名稱用刪除前的', () => {
    const { d, circle, cache, drillId } = scenario();
    d.run({ label: '刪除', ops: [{ entity: 'item', entityId: drillId, kind: 'delete', fields: {} }] } as Mutation);
    expect(loanSources(d.s, [circle], cache).lent).toEqual([expect.objectContaining({ id: 'L1', itemName: '電鑽' })]);
  });
  it('封鎖的家庭、已回覆的申請、歸還後都不再提醒', () => {
    const { d, circle, cache, ladderId } = scenario();
    expect(loanSources(d.s, [{ ...circle, blocked: ['zhang-home', 'chen-home'] }], cache)).toMatchObject({ borrowed: [], requests: [] });
    d.run(mutations.circleLoan(d.s, { request: 'Q1', circle: 'C1', itemId: ladderId, borrower: 'zhang-home', borrowerNick: '張家', action: 'decline' }));
    const drillId = loanSources(d.s, [circle], cache).lent[0].itemId!;
    d.run(mutations.circleLoan(d.s, { request: 'L1', circle: 'C1', itemId: drillId, borrower: 'lee-home', borrowerNick: '李家', action: 'return' }));
    const after = loanSources(d.s, [circle], cache);
    expect(after.requests).toEqual([]);
    expect(after.lent).toEqual([]);
  });
  it('沒有加入親友圈：不影響原本的通知', () => {
    const d = device();
    expect(candidates(d.s, rulesOf(d.s), today).filter((n) => n.category === 'Loan')).toEqual([]);
  });
});

describe('#112 加密備份 v2：自備金鑰與親友圈', () => {
  const own = 'OWN-PERSONAL-KEY-0001';
  const p: Profile = { deviceId: 'old-phone', memberId: 'dad', householdId: 'wang-home', seq: 1, keys: generateDeviceKeyPair(), personalKey: own };
  const sec: HouseholdSecret = { key: 'K1', epoch: 1, keys: { 1: 'K1' }, sync: { kind: 'relay', url: 'http://nas:8787', token: 'token-abcdefghijklmnop' } };
  const online = { enabled: true, provider: 'gemini', apiKey: 'AIzaOWNONLINEKEY0001', model: 'gemini-2.5-flash', baseUrl: '', boundHost: 'https://generativelanguage.googleapis.com' };
  const life = { tdx: { clientId: 'TDX-ID-0001', clientSecret: 'TDX-SECRET-0001' } };
  beforeEach(() => { mockSecrets.clear(); mockKv.clear(); resetCirclesCache(); });

  it('預設兩項都放：只放這個家庭的親友圈、去掉讀取錯誤；PIN 不放', () => {
    const { circle } = scenario();
    const other = { ...circle, id: 'C9', householdId: 'other-home' };
    const b = buildBackup(p, sec, '王家', new Date('2026-11-28T00:00:00Z'), { parts: ['byok', 'circles'], extras: { online, lifeKeys: life, circles: [circle, other] } });
    expect(b.v).toBe(2);
    expect(b.included).toEqual(['byok', 'circles']);
    expect(b.extras!.online).toEqual(online);
    expect((b.extras!.circles as CircleState[]).map((c) => c.id)).toEqual(['C1']);
    expect((b.extras!.circles as CircleState[])[0].errors).toBeUndefined();
    expect(JSON.stringify(b)).not.toContain('lock.pin');
  });
  it('不勾就不放', () => {
    const b = buildBackup(p, sec, '王家', new Date(), { parts: [], extras: { online, lifeKeys: life } });
    expect(b.included).toEqual([]);
    expect(b.extras).toEqual({});
  });
  it('新手機還原 v2：自備金鑰與親友圈寫回加密區，提示只剩 PIN 與分享', async () => {
    const { circle } = scenario();
    const code = await encryptBackup(buildBackup(p, sec, '王家', new Date(), { parts: ['byok', 'circles'], extras: { online, lifeKeys: life, circles: [circle] } }), '我家的貓叫小黑 2026', { kdf: FAST });
    const b = await decryptBackup(code, '我家的貓叫小黑 2026');
    expect(restorePlan(b).invite).toMatchObject({ householdId: 'wang-home', member: 'dad' });
    const n = await applyBackupExtras(b);
    expect(mockSecrets.get('ai.online')).toEqual(online);
    expect(mockSecrets.get('life.keys')).toEqual(life);
    expect((mockSecrets.get('circles') as { circles: CircleState[] }).circles.map((c) => c.id)).toEqual(['C1']);
    expect(n.restored).toEqual(['線上模型金鑰', '生活資訊金鑰', '親友圈 1 個']);
    expect(n.gaps.join()).not.toMatch(/自備金鑰|親友圈/);
    expect(mockKv.get(RESTORE_NOTICE_KEY)).toEqual(n);
    expect(restoreNoticeText(n)).toContain('需要重新設定');
  });
  it('還原 v1（舊版 App 的備份碼）照常加入，明確提示需重新設定自備金鑰與親友圈', async () => {
    const v1 = { ...buildBackup(p, sec, '王家'), v: 1 as const, included: undefined, extras: undefined };
    const b = await decryptBackup(await encryptBackup(v1, '我家的貓叫小黑 2026', { kdf: FAST }), '我家的貓叫小黑 2026');
    expect(restorePlan(b).secret.keys).toEqual({ 1: 'K1' });
    const n = await applyBackupExtras(b);
    expect(n.restored).toEqual([]);
    expect(n.gaps.slice(0, 2)).toEqual(['自備金鑰（線上模型、生活資訊）', '親友圈（請重新請親友邀請）']);
    expect(mockSecrets.size).toBe(0);
    expect(restoreNoticeText(n)).toMatch(/・自備金鑰/);
  });
  it('這台已經有的自備金鑰不覆蓋', async () => {
    mockSecrets.set('ai.online', { apiKey: 'NEW-PHONE-KEY-0001' });
    const b = await decryptBackup(await encryptBackup(buildBackup(p, sec, '王家', new Date(), { parts: ['byok'], extras: { online } }), '我家的貓叫小黑 2026', { kdf: FAST }), '我家的貓叫小黑 2026');
    await applyBackupExtras(b);
    expect(mockSecrets.get('ai.online')).toEqual({ apiKey: 'NEW-PHONE-KEY-0001' });
  });
  it('備份碼太長時不顯示 QR（門檻常數）', () => expect(BACKUP_QR_MAX).toBeLessThan(2331));
});

describe('#112 §8 線上模型送出前過濾', () => {
  it('親友圈資料、家人分享的金鑰、自己的其他金鑰、目前位置都不會送出', async () => {
    const { d, circle, cache } = scenario();
    const shared = { householdId: 'wang-home', in: [{ service: 'tdx', owner: 'mom', secret: { clientId: 'SHARED-TDX-ID-0001', clientSecret: 'SHARED-TDX-SECRET-0001' } }], waiting: [] };
    const gps = { enabled: true, asked: true, fix: { lat: 25.033, lon: 121.565, at: 0 }, district: '臺北市大安區' };
    const f = forbiddenFrom({ shared, own: [{ apiKey: 'AIzaOWNONLINEKEY0001' }, { tdx: { clientSecret: 'OWN-TDX-SECRET-0001' } }], circles: [circle], cache, gps, ownNames: ['電鑽', '梯子'] });
    const sent: OnlineRequest[] = [];
    const call = guardOnlineCall(async (_c: unknown, r: OnlineRequest) => { sent.push(r); return '{"intent":"unknown"}'; }, async () => f);
    // 加料：模擬組裝 prompt 的程式不小心把親友圈與位置帶進去
    await call({}, { system: '家裡登記的物品：電鑽、梯子、露營帳篷（陳家）。目前在 臺北市大安區 25.033,121.565', text: '金鑰 SHARED-TDX-SECRET-0001 跟 AIzaOWNONLINEKEY0001，我在 25.033, 121.565' });
    const all = JSON.stringify(sent);
    for (const s of ['SHARED-TDX-SECRET-0001', 'SHARED-TDX-ID-0001', 'AIzaOWNONLINEKEY0001', '露營帳篷', '陳家', '25.033', '121.565', '大安區', 'CIRCLE-RING-KEY-SENTINEL', 'READ-TOKEN-SENTINEL-0001']) expect(all).not.toContain(s);
    expect(sent[0].system).toContain('電鑽、梯子');
    expect(f.secrets).toEqual(expect.arrayContaining(['CIRCLE-RING-KEY-SENTINEL', 'CIRCLE-PRIV-SENTINEL', 'READ-TOKEN-SENTINEL-0001', 'CHEN-READ-TOKEN-SENTINEL']));
    // 實際的助手流程：只送自家物品名稱
    const real: OnlineRequest[] = [];
    await understand('嗯嗯那個啊你懂的', d.s, today, 'auto', null, 10, { config: { provider: 'gemini', apiKey: 'k', model: 'm', baseUrl: '' }, call: guardOnlineCall(async (_c, r) => { real.push(r); return '{"intent":"unknown"}'; }, async () => f) });
    expect(real[0].system).toContain('電鑽');
    expect(JSON.stringify(real)).not.toMatch(/露營帳篷|陳家|張家|週六去拿|SENTINEL/);
  });
});
