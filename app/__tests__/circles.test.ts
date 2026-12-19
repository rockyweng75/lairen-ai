import { webcrypto } from 'crypto';
import { applyOp, emptyMaterialized, HlcClock, incomingRequests, outgoingStatus, type Op, type LoanRow } from '@home/shared';
import { acceptReply, browseItems, buildFeed, createCircle, feedsOf, joinCircle, leaveCircle, makeInvite, publishCircle, pullCircle, rekeyCircle, type ChannelEnv, type CircleCache, type CircleState } from '../src/modules/inventory/circles';
import { mutations, type Mutation } from '../src/data/mutations';
import { liveRows, type SyncState } from '../src/data/sync';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, getRandomBytes: (k: number) => globalThis.crypto.getRandomValues(new Uint8Array(k)) };
});
jest.mock('../src/data/persist', () => ({ persist: { read: async () => null, write: async () => {} } }));
jest.mock('../src/data/secrets', () => ({ readSecret: async () => null, writeSecret: async () => {} }));

/** 模擬自架中繼的親友圈 namespace：寫入要家庭權杖、讀取要唯讀權杖 */
function fakeRelay() {
  const feeds = new Map<string, string>();
  const readers = new Map<string, Set<string>>();
  const owners = new Map<string, string>();
  const f = (async (url: string, init: RequestInit = {}) => {
    const m = url.match(/\/c\/([^/]+)\/([^/]+)\/(feed|reader)$/)!;
    const [, h, c, action] = m;
    const key = `${h}/${c}`;
    const token = String((init.headers as Record<string, string>)?.Authorization ?? '').replace('Bearer ', '');
    const full = owners.get(h) === token;
    const reader = readers.get(key)?.has(token) ?? false;
    const method = init.method ?? 'GET';
    if (!full && !reader) return new Response('{}', { status: 401 });
    if (method !== 'GET' && !full) return new Response('{}', { status: 403 });
    if (action === 'reader') { const b = JSON.parse(String(init.body)); readers.set(key, new Set([...(b.graceDays ? readers.get(key) ?? [] : []), b.token])); return new Response('{}', { status: 200 }); }
    if (method === 'GET') return feeds.has(key) ? new Response(feeds.get(key)!, { status: 200 }) : new Response('{}', { status: 404 });
    if (method === 'DELETE') { feeds.delete(key); return new Response('{}', { status: 200 }); }
    feeds.set(key, String(init.body));
    return new Response('{}', { status: 200 });
  }) as unknown as typeof fetch;
  return { f, feeds, owners, readers };
}

function household(name: string) {
  const m = emptyMaterialized();
  const ops: Op[] = [];
  let seq = 0;
  let t = Date.parse('2026-11-26T02:00:00Z');
  const clock = new HlcClock(name, undefined, () => (t += 10));
  return {
    m, ops,
    get s(): SyncState { return { entities: m.entities }; },
    run(mu: Mutation | string) {
      if (typeof mu === 'string') throw new Error(mu);
      mu.ops.forEach((o) => { const op = { ...o, id: `${name}-${++seq}`, device: `${name}-phone`, seq, hlc: clock.tick(), author: name } as Op; ops.push(op); applyOp(m, op); });
    },
  };
}
const random = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));

async function setup() {
  const relay = fakeRelay();
  relay.owners.set('wang-home', 'wang-token-xxxxxxxxxxxxxxxx');
  relay.owners.set('lee-home', 'lee-token-xxxxxxxxxxxxxxxx');
  const envW: ChannelEnv = { householdId: 'wang-home', sync: { kind: 'relay', url: 'http://relay', token: 'wang-token-xxxxxxxxxxxxxxxx' }, fetch: relay.f, random };
  const envL: ChannelEnv = { householdId: 'lee-home', sync: { kind: 'relay', url: 'http://relay', token: 'lee-token-xxxxxxxxxxxxxxxx' }, fetch: relay.f, random };
  const W = household('wang');
  const L = household('lee');
  W.run(mutations.createAsset({ name: '電鑽', tags: [], locationId: 'garage', serialNumber: 'SN-123', purchaseDate: '2025-01-01', warrantyUntil: null }));
  return { relay, envW, envL, W, L };
}

describe('#95 親友圈（App 端）', () => {
  it('建立 → 邀請 → 加入（回覆碼）→ 標記物品發布 → 對方瀏覽 → 申請 → 同意 → 借出 → 歸還', async () => {
    const { relay, envW, envL, W, L } = await setup();
    const drillId = liveRows<{ id: string; name: string }>(W.s, 'item')[0].id;
    let w: CircleState = await createCircle({ name: '巷口鄰居', nick: '王家' }, envW);
    const inv = makeInvite(w, envW);
    w = inv.st;
    let { st: l, reply } = await joinCircle(inv.code, '李家', envL, []);
    expect(l.members.map((m) => m.household)).toEqual(['wang-home']);
    const accepted = acceptReply(w, reply);
    if (typeof accepted === 'string') throw new Error(accepted);
    w = accepted;
    expect(w.members.map((m) => m.nick)).toEqual(['李家']);
    expect(acceptReply(w, reply)).toBe('回覆碼已用過或邀請已失效');

    // 王家標記電鑽可借（自家紀錄只有標記）
    W.run(mutations.markForCircle(W.s, drillId, { mode: 'lend', circles: [w.id], note: '週末可借' }));
    w = await publishCircle(w, W.s, envW);
    l = await publishCircle(l, L.s, envL);
    let lc: CircleCache = {};
    ({ st: l, cache: lc } = await pullCircle(l, lc, envL));
    expect(browseItems(l, lc)).toEqual([{ household: 'wang-home', nick: '王家', item: { id: drillId, name: '電鑽', mode: 'lend', status: 'available', note: '週末可借' } }]);
    // 中繼上只有密文；發布內容不含位置、序號、購買日
    expect([...relay.feeds.values()].join()).not.toContain('電鑽');
    const published = JSON.stringify(buildFeed(w, W.s, 1));
    for (const x of ['garage', 'SN-123', '2025-01-01']) expect(published).not.toContain(x);

    // 李家申請（寫在自己的發布內容）；自家變更紀錄沒有王家的資料
    l = { ...l, requests: [{ id: 'req-1', to: 'wang-home', item: drillId, kind: 'borrow', status: 'requested', dueDate: '2026-12-05', at: 't' }] };
    l = await publishCircle(l, L.s, envL);
    expect(L.ops).toHaveLength(0);
    expect(JSON.stringify(L.m.entities)).not.toContain('電鑽');

    // 王家讀到申請 → 同意 → 借出
    let wc: CircleCache = {};
    ({ st: w, cache: wc } = await pullCircle(w, wc, envW));
    const loans = () => liveRows<LoanRow>(W.s, 'circleLoan');
    let inc = incomingRequests('wang-home', feedsOf(w, wc), loans(), w.id);
    expect(inc).toMatchObject([{ id: 'req-1', nick: '李家', status: 'requested', dueDate: '2026-12-05' }]);
    W.run(mutations.circleLoan(W.s, { request: 'req-1', circle: w.id, itemId: drillId, borrower: 'lee-home', borrowerNick: '李家', action: 'approve' }));
    W.run(mutations.circleLoan(W.s, { request: 'req-1', circle: w.id, itemId: drillId, borrower: 'lee-home', borrowerNick: '李家', action: 'lend', dueDate: '2026-12-05' }));
    expect(loans()[0]).toMatchObject({ status: 'lent', borrowerNick: '李家', dueDate: '2026-12-05' });
    expect(buildFeed(w, W.s, 1).items[0]).toMatchObject({ status: 'lent', borrower: 'lee-home' });
    w = await publishCircle(w, W.s, envW);
    ({ st: l, cache: lc } = await pullCircle(l, lc, envL));
    expect(outgoingStatus(l.requests[0], lc[l.id]['wang-home'].feed)).toBe('lent');
    expect(browseItems(l, lc)[0].item.status).toBe('lent');

    // 歸還
    W.run(mutations.circleLoan(W.s, { request: 'req-1', circle: w.id, itemId: drillId, borrower: 'lee-home', borrowerNick: '李家', action: 'return' }));
    w = await publishCircle(w, W.s, envW);
    ({ st: l, cache: lc } = await pullCircle(l, lc, envL));
    expect(outgoingStatus(l.requests[0], lc[l.id]['wang-home'].feed)).toBe('returned');
    expect(browseItems(l, lc)[0].item.status).toBe('available');
    inc = incomingRequests('wang-home', feedsOf(w, wc), loans(), w.id);
    expect(inc[0].status).toBe('returned');
  });

  it('物主端規則：沒有標記不能借出、同一物品不能同時借給兩家、借出中不能停止分享', async () => {
    const { W } = await setup();
    const id = liveRows<{ id: string }>(W.s, 'item')[0].id;
    expect(mutations.circleLoan(W.s, { request: 'r', circle: 'c', itemId: id, borrower: 'x', borrowerNick: 'X', action: 'lend' })).toBe('這個物品沒有分享到親友圈');
    W.run(mutations.markForCircle(W.s, id, { mode: 'lend', circles: ['c'] }));
    expect(mutations.markForCircle(W.s, id, { mode: 'give', circles: ['c'] })).toBe('這個分享方式還沒開放');
    W.run(mutations.circleLoan(W.s, { request: 'r1', circle: 'c', itemId: id, borrower: 'x', borrowerNick: 'X', action: 'lend' }));
    expect(mutations.circleLoan(W.s, { request: 'r2', circle: 'c', itemId: id, borrower: 'y', borrowerNick: 'Y', action: 'lend' })).toBe('「電鑽」已經借出中');
    expect(mutations.circleLoan(W.s, { request: 'r1', circle: 'c', itemId: id, borrower: 'x', borrowerNick: 'X', action: 'approve' })).toBe('這個申請目前不能這樣處理');
    expect(mutations.unmarkCircle(W.s, id)).toBe('這個物品還借出中，歸還後才能停止分享');
  });

  it('成員轉發：第三家由邀請者轉發，其他家庭自動讀到', async () => {
    const { relay, envW, envL, W, L } = await setup();
    relay.owners.set('chen-home', 'chen-token-xxxxxxxxxxxxxxxx');
    const envC: ChannelEnv = { householdId: 'chen-home', sync: { kind: 'relay', url: 'http://relay', token: 'chen-token-xxxxxxxxxxxxxxxx' }, fetch: relay.f, random };
    let w = await createCircle({ name: '圈', nick: '王家' }, envW);
    const i1 = makeInvite(w, envW); w = i1.st;
    const j1 = await joinCircle(i1.code, '李家', envL, []);
    w = acceptReply(w, j1.reply) as CircleState;
    const i2 = makeInvite(w, envW); w = i2.st;
    const j2 = await joinCircle(i2.code, '陳家', envC, []);
    expect(j2.st.members.map((m) => m.household).sort()).toEqual(['lee-home', 'wang-home']);
    w = acceptReply(w, j2.reply) as CircleState;
    await publishCircle(w, W.s, envW);
    await publishCircle(j2.st, { entities: {} }, envC);
    const r = await pullCircle(j1.st, {}, envL);
    expect(r.st.members.map((m) => m.household).sort()).toEqual(['chen-home', 'wang-home']);
    expect(Object.keys(r.cache[w.id]).sort()).toEqual(['chen-home', 'wang-home']);
    void L;
  });

  it('移出：換圈金鑰與唯讀權杖，被移出的家庭讀不到新內容；留下的家庭收到新金鑰', async () => {
    const { relay, envW, envL, W } = await setup();
    relay.owners.set('chen-home', 'chen-token-xxxxxxxxxxxxxxxx');
    const envC: ChannelEnv = { householdId: 'chen-home', sync: { kind: 'relay', url: 'http://relay', token: 'chen-token-xxxxxxxxxxxxxxxx' }, fetch: relay.f, random };
    let w = await createCircle({ name: '圈', nick: '王家' }, envW);
    const i1 = makeInvite(w, envW); w = i1.st;
    const j1 = await joinCircle(i1.code, '李家', envL, []);
    w = acceptReply(w, j1.reply) as CircleState;
    const i2 = makeInvite(w, envW); w = i2.st;
    const j2 = await joinCircle(i2.code, '陳家', envC, []);
    w = acceptReply(w, j2.reply) as CircleState;
    const id = liveRows<{ id: string }>(W.s, 'item')[0].id;
    W.run(mutations.markForCircle(W.s, id, { mode: 'lend', circles: [w.id] }));
    w = await rekeyCircle(w, ['chen-home'], envW);
    expect(w.ring.epoch).toBe(2);
    w = await publishCircle(w, W.s, envW);
    const lee = await pullCircle(j1.st, {}, envL);
    expect(lee.st.ring.epoch).toBe(2);
    expect(lee.st.removed).toContain('chen-home');
    expect(lee.rotateReader).toBe(true);
    expect(browseItems(lee.st, lee.cache)).toHaveLength(1);
    const chen = await pullCircle(j2.st, {}, envC);
    expect(chen.st.ring.epoch).toBe(1);
    expect(chen.cache[w.id]['wang-home']).toBeUndefined();
    expect(chen.st.errors?.['wang-home']).toBeTruthy();
  });

  it('退出：發布「已退出」，建圈家庭看到後要換金鑰並移除', async () => {
    const { envW, envL, W, L } = await setup();
    let w = await createCircle({ name: '圈', nick: '王家' }, envW);
    const i1 = makeInvite(w, envW); w = i1.st;
    const j1 = await joinCircle(i1.code, '李家', envL, []);
    w = acceptReply(w, j1.reply) as CircleState;
    await publishCircle(w, W.s, envW);
    await leaveCircle(j1.st, L.s, envL);
    const r = await pullCircle(w, {}, envW);
    // 李家撤銷了唯讀權杖：王家讀不到（或讀到「已退出」）都會把李家移除或標錯誤
    expect(r.needRekey.length + Object.keys(r.st.errors ?? {}).length).toBeGreaterThan(0);
  });

  it('兩個家庭用不同管道互相讀取：王家中繼、陳家 Google 雲端硬碟（模擬）', async () => {
    const { relay, envW, W } = await setup();
    const drive = new Map<string, string>();
    let n = 0;
    const both = (async (url: string, init: RequestInit = {}) => {
      if (url.startsWith('http://relay')) return relay.f(url, init);
      const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
      if (url.includes('/upload/drive/v3/files?uploadType=multipart')) { const id = `file-${++n}`; drive.set(id, new TextDecoder().decode(init.body as Uint8Array).split('\r\n\r\n')[2].split('\r\n--')[0]); return ok({ id }); }
      if (url.includes('/permissions')) return ok({});
      const up = url.match(/upload\/drive\/v3\/files\/([^?]+)\?uploadType=media/);
      if (up) { drive.set(up[1], new TextDecoder().decode(init.body as Uint8Array)); return ok({ id: up[1] }); }
      const get = url.match(/drive\/v3\/files\/([^?]+)\?alt=media/);
      if (get) return drive.has(get[1]) ? new Response(drive.get(get[1])!, { status: 200 }) : new Response('', { status: 404 });
      return new Response('', { status: 404 });
    }) as unknown as typeof fetch;
    const envWb = { ...envW, fetch: both };
    const envC: ChannelEnv = { householdId: 'chen-home', sync: { kind: 'gdrive', folderId: 'chen-folder' }, fetch: both, random, driveToken: async () => 'drive-token' };
    const C = household('chen');
    C.run(mutations.createAsset({ name: '烤肉架', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: null }));
    let w = await createCircle({ name: '圈', nick: '王家' }, envWb);
    const inv = makeInvite(w, envWb); w = inv.st;
    let { st: c, reply } = await joinCircle(inv.code, '陳家', envC, []);
    expect(c.driveFileId).toBeTruthy();
    w = acceptReply(w, reply) as CircleState;
    expect(w.members[0].channel).toEqual({ kind: 'gdrive', fileId: c.driveFileId });
    const wItem = liveRows<{ id: string }>(W.s, 'item')[0].id;
    const cItem = liveRows<{ id: string }>(C.s, 'item')[0].id;
    W.run(mutations.markForCircle(W.s, wItem, { mode: 'lend', circles: [w.id] }));
    C.run(mutations.markForCircle(C.s, cItem, { mode: 'lend', circles: [c.id] }));
    w = await publishCircle(w, W.s, envWb);
    c = await publishCircle(c, C.s, envC);
    const fromW = await pullCircle(w, {}, envWb);
    const fromC = await pullCircle(c, {}, envC);
    expect(browseItems(fromW.st, fromW.cache).map((x) => x.item.name)).toEqual(['烤肉架']);
    expect(browseItems(fromC.st, fromC.cache).map((x) => x.item.name)).toEqual(['電鑽']);
    expect([...drive.values()].join()).not.toContain('烤肉架');
  });
});
