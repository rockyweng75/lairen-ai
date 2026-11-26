import { describe, expect, it } from 'vitest';
import { webcrypto } from 'crypto';
import {
  buildFeedItems, buildReplies, circleCodeType, circleDrivePublisher, decodeCircleInvite, decodeCircleReply, decodeInvite, encodeCircleInvite, encodeCircleReply, fetchCircleFeed,
  generateCircleKeyPair, generateKey, incomingRequests, mergeMembers, nextLoanStatus, openCircleRekey, openFeed, outgoingStatus, planCircleRekey, sealFeed,
  type CircleFeed, type CircleInvite, type CircleKeyRing, type CircleMemberInfo, type ListingRow, type LoanRow,
} from '../src';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;

const C = 'circle-1';
const member = (household: string, nick: string, pub = generateCircleKeyPair().publicKey): CircleMemberInfo => ({ household, nick, pub, joinedAt: '2026-11-26T00:00:00Z', channel: { kind: 'relay', url: 'http://relay', household, token: `read-${household}` } });
const feed = (household: string, over: Partial<CircleFeed> = {}): CircleFeed => ({ v: 1, circle: C, household, nick: household, version: 1, epoch: 1, items: [], requests: [], replies: [], members: [], ...over });

describe('#95 親友圈：發布內容加密', () => {
  it('圈金鑰加密、解得回來；錯圈、錯家、換外層版本、沒有金鑰都打不開', () => {
    const ring: CircleKeyRing = { epoch: 1, keys: { 1: generateKey() } };
    const env = sealFeed(ring, feed('wang', { items: [{ id: 'i1', name: '電鑽', mode: 'lend', status: 'available' }] }));
    expect(env.data).not.toContain('電鑽');
    expect(openFeed(ring, env, { circle: C, household: 'wang' }).items[0].name).toBe('電鑽');
    expect(() => openFeed(ring, env, { circle: 'other', household: 'wang' })).toThrow();
    expect(() => openFeed(ring, env, { circle: C, household: 'lee' })).toThrow();
    expect(() => openFeed(ring, { ...env, version: 2 }, { circle: C, household: 'wang' })).toThrow();
    expect(() => openFeed({ epoch: 1, keys: { 1: generateKey() } }, env, { circle: C, household: 'wang' })).toThrow();
  });

  it('只同步標記的物品：只含名稱、狀態、備註；未標記、別的圈、已刪除的不發布；借出中帶借用家庭與歸還日', () => {
    const listings: ListingRow[] = [
      { id: 'l1', itemId: 'drill', mode: 'lend', circles: [C], note: '週末可借' },
      { id: 'l2', itemId: 'tent', mode: 'lend', circles: ['other'] },
      { id: 'l3', itemId: 'gone', mode: 'lend', circles: [C], isDeleted: true },
      { id: 'l4', itemId: 'ladder', mode: 'lend', circles: [C] },
    ];
    const items = [
      { id: 'drill', name: '電鑽', price: 3000, locationId: 'garage', purchasedAt: '2025-01-01' },
      { id: 'tent', name: '帳篷' }, { id: 'gone', name: '舊鍋' }, { id: 'ladder', name: '梯子' }, { id: 'secret', name: '保險箱' },
    ];
    const loans: LoanRow[] = [{ id: 'r1', circle: C, itemId: 'ladder', borrower: 'lee', status: 'lent', dueDate: '2026-12-01' }];
    const out = buildFeedItems(C, listings, items, loans);
    expect(out).toEqual([
      { id: 'drill', name: '電鑽', mode: 'lend', status: 'available', note: '週末可借' },
      { id: 'ladder', name: '梯子', mode: 'lend', status: 'lent', borrower: 'lee', dueDate: '2026-12-01' },
    ]);
    const text = JSON.stringify(out);
    for (const x of ['3000', 'garage', '2025-01-01', '帳篷', '保險箱', '舊鍋']) expect(text).not.toContain(x);
  });
});

describe('#95 借用狀態機（以物主端為準）', () => {
  it('申請 → 同意 → 借出 → 歸還；不合法的轉換回 null', () => {
    expect(nextLoanStatus('requested', 'approve')).toBe('approved');
    expect(nextLoanStatus('approved', 'lend')).toBe('lent');
    expect(nextLoanStatus('lent', 'return')).toBe('returned');
    expect(nextLoanStatus('requested', 'decline')).toBe('declined');
    expect(nextLoanStatus('approved', 'cancel')).toBe('cancelled');
    expect(nextLoanStatus('lent', 'cancel')).toBeNull();
    expect(nextLoanStatus('returned', 'lend')).toBeNull();
    expect(nextLoanStatus('declined', 'approve')).toBeNull();
  });

  it('物主看到申請（申請寫在申請者的發布內容）；申請者看到物主的回覆', () => {
    const req = { id: 'r1', to: 'wang', item: 'drill', kind: 'borrow' as const, status: 'requested' as const, at: 't' };
    const lee = feed('lee', { nick: '李家', requests: [req, { ...req, id: 'r2', to: 'chen' }] });
    expect(incomingRequests('wang', [lee], [], C)).toEqual([{ ...req, from: 'lee', nick: '李家', status: 'requested' }]);
    const loans: LoanRow[] = [{ id: 'r1', circle: C, itemId: 'drill', borrower: 'lee', status: 'approved', at: 't' }];
    expect(incomingRequests('wang', [lee], loans, C)[0].status).toBe('approved');
    // 申請者取消、還沒借出：已取消；借出後取消不算
    const cancelled = feed('lee', { requests: [{ ...req, status: 'cancelled' }] });
    expect(incomingRequests('wang', [cancelled], loans, C)[0].status).toBe('cancelled');
    expect(incomingRequests('wang', [cancelled], [{ ...loans[0], status: 'lent' }], C)[0].status).toBe('lent');
    // 申請者端
    const wang = feed('wang', { replies: buildReplies(C, [{ ...loans[0], status: 'lent', dueDate: '2026-12-01' }]) });
    expect(outgoingStatus(req, null)).toBe('requested');
    expect(outgoingStatus(req, wang)).toBe('lent');
    expect(outgoingStatus({ ...req, status: 'cancelled' }, feed('wang'))).toBe('cancelled');
  });

  it('回覆只給這個圈', () => {
    expect(buildReplies(C, [{ id: 'r', circle: 'other', itemId: 'x', borrower: 'lee', status: 'lent' }])).toEqual([]);
  });
});

describe('#95 加入時交換：邀請碼、回覆碼、成員轉發', () => {
  const key = generateKey();
  const inv = (over: Partial<CircleInvite> = {}): CircleInvite => ({ v: 1, type: 'circle', circle: C, name: '巷口鄰居', key, epoch: 1, from: member('wang', '王家'), members: [], exp: new Date(Date.now() + 10 * 60000).toISOString(), nonce: 'n1', ...over });

  it('邀請碼沿用 homeinv1 前綴、新類型；家人邀請解析時不會誤認；過期與期限竄改拒絕', () => {
    const code = encodeCircleInvite(inv());
    expect(code.startsWith('homeinv1:')).toBe(true);
    expect(circleCodeType(code)).toBe('circle');
    expect(decodeInvite(code)).toBeNull();
    expect((decodeCircleInvite(code) as CircleInvite).name).toBe('巷口鄰居');
    expect(decodeCircleInvite(encodeCircleInvite(inv({ exp: new Date(Date.now() - 1000).toISOString() })))).toBe('邀請已過期，請對方重新出示');
    expect(decodeCircleInvite(encodeCircleInvite(inv({ exp: new Date(Date.now() + 86400000).toISOString() })))).toBe('邀請已過期，請對方重新出示');
    expect(decodeCircleInvite('homeinv1:abc')).toBe('這不是親友圈邀請');
  });

  it('回覆碼以圈金鑰加密；只接受自己發出、還沒用過的 nonce', () => {
    const me = member('lee', '李家');
    const code = encodeCircleReply(C, 'n1', key, me);
    expect(code).not.toContain('read-lee');
    expect(circleCodeType(code)).toBe('circleReply');
    expect(decodeCircleReply(code, C, key, ['n1'])).toEqual({ member: me, nonce: 'n1' });
    expect(decodeCircleReply(code, C, key, [])).toBe('回覆碼已用過或邀請已失效');
    expect(decodeCircleReply(code, 'other', key, ['n1'])).toBe('這不是這個親友圈的回覆碼');
    expect(decodeCircleReply(code, C, generateKey(), ['n1'])).toBe('回覆碼解不開');
  });

  it('成員轉發：邀請者轉發的新成員併入名單；已退出、被移出的排除；同一家取較新的資訊', () => {
    const a = member('wang', '王家');
    const b = member('lee', '李家');
    const c = member('chen', '陳家');
    const newer = { ...b, nick: '李家（新）', joinedAt: '2026-11-27T00:00:00Z' };
    expect(mergeMembers([a, b], [c, newer], ['chen']).map((m) => m.nick)).toEqual(['王家', '李家（新）']);
  });
});

describe('#95 退出或移出：換圈金鑰', () => {
  it('新圈金鑰逐家封裝給留下的家庭；被移出的家庭解不開，也解不開新內容', () => {
    const kw = generateCircleKeyPair(); const kl = generateCircleKeyPair(); const kc = generateCircleKeyPair();
    const wang = { ...member('wang', '王家', kw.publicKey) };
    const lee = member('lee', '李家', kl.publicKey);
    const chen = member('chen', '陳家', kc.publicKey);
    const k1 = generateKey();
    const { key: k2, rekey } = planCircleRekey({ circle: C, me: { household: 'wang', ...kw }, epoch: 1, members: [wang, lee, chen], remove: ['chen'] });
    expect(rekey.epoch).toBe(2);
    expect(rekey.grants.map((g) => g.household).sort()).toEqual(['lee', 'wang']);
    expect(JSON.stringify(rekey)).not.toContain(k2);
    expect(openCircleRekey({ circle: C, me: { household: 'lee', privateKey: kl.privateKey }, rekey, members: [wang, lee, chen] })).toBe(k2);
    expect(openCircleRekey({ circle: C, me: { household: 'wang', privateKey: kw.privateKey }, rekey, members: [wang, lee, chen] })).toBe(k2);
    expect(openCircleRekey({ circle: C, me: { household: 'chen', privateKey: kc.privateKey }, rekey, members: [wang, lee, chen] })).toBeNull();
    // 冒名：寄件公鑰和成員資料不一致不收
    expect(openCircleRekey({ circle: C, me: { household: 'lee', privateKey: kl.privateKey }, rekey: { ...rekey, fromPub: kc.publicKey }, members: [wang, lee, chen] })).toBeNull();
    // 換金鑰後的內容：陳家只有舊金鑰，打不開
    const env = sealFeed({ epoch: 2, keys: { 1: k1, 2: k2 } }, feed('wang', { epoch: 2, items: [{ id: 'x', name: '新物品', mode: 'lend', status: 'available' }] }), [rekey]);
    expect(() => openFeed({ epoch: 1, keys: { 1: k1 } }, env, { circle: C, household: 'wang' })).toThrow();
    expect(openFeed({ epoch: 2, keys: { 1: k1, 2: k2 } }, env, { circle: C, household: 'wang' }).items[0].name).toBe('新物品');
  });
});

describe('#95 雲端硬碟管道（模擬）', () => {
  it('第一次建立檔案並以連結分享為檢視者，之後同一個 id 更新；讀取用檔案 id', async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    const store = new Map<string, string>();
    const f = (async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      calls.push({ url, method, body: typeof init.body === 'string' ? init.body : undefined });
      const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
      if (url.includes('/upload/drive/v3/files?uploadType=multipart')) { store.set('file-1', new TextDecoder().decode(init.body as Uint8Array).split('\r\n\r\n')[2].split('\r\n--')[0]); return ok({ id: 'file-1' }); }
      if (url.includes('/permissions')) return ok({ id: 'perm' });
      if (url.includes('/upload/drive/v3/files/file-1?uploadType=media')) { store.set('file-1', new TextDecoder().decode(init.body as Uint8Array)); return ok({ id: 'file-1' }); }
      if (url.includes('/drive/v3/files/file-1?alt=media')) return store.has('file-1') ? new Response(store.get('file-1')!, { status: 200 }) : new Response('', { status: 404 });
      return new Response('', { status: 404 });
    }) as typeof fetch;
    const ring: CircleKeyRing = { epoch: 1, keys: { 1: generateKey() } };
    const pub = circleDrivePublisher({ folderId: 'folder', getToken: async () => 'tok' }, f);
    const id = await pub.publish(C, sealFeed(ring, feed('chen', { items: [{ id: 'i', name: '烤肉架', mode: 'lend', status: 'available' }] })));
    expect(id).toBe('file-1');
    expect(calls.find((c) => c.url.includes('/permissions'))?.body).toBe(JSON.stringify({ role: 'reader', type: 'anyone' }));
    expect(await pub.publish(C, sealFeed(ring, feed('chen', { version: 2 })), id)).toBe('file-1');
    const env = await fetchCircleFeed(C, { kind: 'gdrive', fileId: 'file-1' }, f);
    expect(openFeed(ring, env!, { circle: C, household: 'chen' }).version).toBe(2);
    expect(store.get('file-1')).not.toContain('烤肉架');
  });
});
