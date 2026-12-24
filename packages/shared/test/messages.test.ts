import { describe, expect, it } from 'vitest';
import { webcrypto } from 'crypto';
import {
  canSeeThread, directRecipients, dmMembers, dmPeer, dmThread, FAMILY_THREAD, generateDeviceKeyPair, messagePushes, openDirect, sealDirect, seenBy, threadList, trustedMessageSender, unreadIn, validateMessage,
  type MemberDevices, type MessageLike, type MessageReadLike,
} from '../src';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;
const H = 'household-104';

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
type Dev = ReturnType<typeof family>['phone'];
const key = (d: Dev) => ({ deviceId: d.id, privateKey: d.keys.privateKey });

describe('家庭私訊封裝（issue 104-A）', () => {
  it('只有對話雙方（含本人其他裝置）解得開；第三人、錯家庭、竄改都解不開', () => {
    const f = family();
    const thread = dmThread('mom', 'dad');
    expect(thread).toBe('dm:dad:mom');
    const recips = directRecipients(f.members, [], dmMembers(thread)!);
    expect(recips.map((r) => r.deviceId).sort()).toEqual(['dad-phone', 'dad-tablet', 'mom-phone']);
    const payload = { id: 'm1', thread, text: '晚上我去接小孩', link: null };
    const seals = sealDirect(H, { member: 'mom', deviceId: f.mom.id, privateKey: f.mom.keys.privateKey, publicKey: f.mom.keys.publicKey }, recips, payload);
    const head = { id: 'm1', thread, from: 'mom', fromDevice: f.mom.id, fromPub: f.mom.keys.publicKey };
    expect(openDirect(H, key(f.phone), head, seals)).toEqual(payload);
    expect(openDirect(H, key(f.tablet), head, seals).text).toBe('晚上我去接小孩');
    expect(openDirect(H, key(f.mom), head, seals).text).toBe('晚上我去接小孩');
    expect(() => openDirect(H, key(f.kid), head, seals)).toThrow('不是給這台');
    expect(() => openDirect('other', key(f.phone), head, seals)).toThrow();
    expect(() => openDirect(H, key(f.phone), { ...head, thread: FAMILY_THREAD }, seals)).toThrow();
    expect(() => openDirect(H, key(f.phone), { ...head, fromPub: f.kid.keys.publicKey }, seals)).toThrow();
    // 封裝內容裡沒有明文
    expect(JSON.stringify(seals)).not.toContain('接小孩');
  });
  it('收件裝置排除已移除的裝置與已刪除的成員；寄件裝置要在成員資料裡', () => {
    const f = family();
    expect(directRecipients(f.members, [{ deviceId: 'dad-tablet' }], ['dad', 'mom']).map((r) => r.deviceId)).not.toContain('dad-tablet');
    expect(directRecipients([{ ...f.members[0], isDeleted: true }, f.members[1]], [], ['dad', 'mom']).map((r) => r.member)).toEqual(['mom']);
    const head = { from: 'mom', fromDevice: f.mom.id, fromPub: f.mom.keys.publicKey };
    expect(trustedMessageSender(f.members, [], head)).toBe(true);
    expect(trustedMessageSender(f.members, [{ deviceId: f.mom.id }], head)).toBe(false);
    expect(trustedMessageSender(f.members, [], { ...head, fromPub: f.kid.keys.publicKey })).toBe(false);
  });
});

describe('家庭訊息：對話、未讀、已讀', () => {
  const msg = (id: string, thread: string, from: string, sentAt: number, text = 'hi'): MessageLike => ({ id, thread, from, fromDevice: `${from}-phone`, text, sentAt });
  const dm = dmThread('dad', 'mom');
  const list = [msg('1', FAMILY_THREAD, 'dad', 100), msg('2', FAMILY_THREAD, 'mom', 200), msg('3', dm, 'mom', 300, ''), msg('4', dmThread('kid', 'mom'), 'kid', 400)];
  const reads: MessageReadLike[] = [{ thread: FAMILY_THREAD, member: 'dad', readAt: 150 }, { thread: FAMILY_THREAD, member: 'kid', readAt: 250 }];
  it('看得到的對話、對方', () => {
    expect(canSeeThread(dm, 'kid')).toBe(false);
    expect(canSeeThread(FAMILY_THREAD, 'kid')).toBe(true);
    expect(dmPeer(dm, 'dad')).toBe('mom');
  });
  it('未讀只算別人傳的、晚於讀到時間', () => {
    expect(unreadIn(list, reads, FAMILY_THREAD, 'dad')).toBe(1);
    expect(unreadIn(list, reads, FAMILY_THREAD, 'mom')).toBe(1);
    expect(unreadIn(list, reads, dm, 'dad')).toBe(1);
  });
  it('已讀的成員（不含寄件人、看不到的人）', () => {
    expect(seenBy(list[0], reads, ['dad', 'mom', 'kid'])).toEqual(['kid']);
    expect(seenBy(list[2], [{ thread: dm, member: 'kid', readAt: 999 }], ['dad', 'mom', 'kid'])).toEqual([]);
  });
  it('對話清單：全家第一、私訊依最後訊息，沒聊過的家人也列出；別人的私訊不列', () => {
    const t = threadList(list, reads, 'dad', ['dad', 'mom', 'kid']);
    expect(t.map((x) => x.thread)).toEqual([FAMILY_THREAD, dm, dmThread('dad', 'kid')]);
    expect(t[1].unread).toBe(1);
  });
  it('驗證', () => {
    expect(validateMessage('  ', null)).toBe('請輸入訊息');
    expect(validateMessage('', { kind: 'item', id: 'i', label: '衛生紙' })).toBeNull();
    expect(validateMessage('x'.repeat(501), null)).toContain('500');
  });
  it('推播：別人傳、未讀、沒送過；私訊不顯示內容', () => {
    const now = 1000;
    const p = messagePushes(list, reads, 'dad', now, new Set(['msg:2x']), (id) => ({ dad: '爸爸', mom: '媽媽', kid: '哥哥' })[id] ?? '家人');
    expect(p.map((x) => x.id)).toEqual(['msg:2', 'msg:3']);
    expect(p[0]).toMatchObject({ title: '家庭訊息・媽媽', body: 'hi' });
    expect(p[1]).toMatchObject({ title: '媽媽傳了私訊', body: '打開 App 查看' });
    expect(messagePushes(list, reads, 'dad', now, new Set(['msg:2', 'msg:3']), () => '')).toEqual([]);
    expect(messagePushes(list, reads, 'dad', 3 * 86400000, new Set(), () => '')).toEqual([]);
  });
  it('推播開關（只存在裝置）：關掉全家或私訊只擋那一種，沒設定＝開', () => {
    const ids = (prefs: { family?: boolean; direct?: boolean }) => messagePushes(list, reads, 'dad', 1000, new Set(), () => '', prefs).map((x) => x.id);
    expect(ids({})).toEqual(['msg:2', 'msg:3']);
    expect(ids({ family: false })).toEqual(['msg:3']);
    expect(ids({ direct: false })).toEqual(['msg:2']);
    expect(ids({ family: false, direct: false })).toEqual([]);
  });
});
