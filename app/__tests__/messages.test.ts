import { applyOp, directRecipients, dmThread, emptyMaterialized, FAMILY_THREAD, generateDeviceKeyPair, HlcClock, openDirect, sealDirect, type Op } from '@home/shared';
import { dmPeerGone, memberNames, messageRows, threadMessages, threadsOf, unreadTotal } from '../src/data/messages';
import { mutations, type Mutation } from '../src/data/mutations';
import type { SyncState } from '../src/data/sync';

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  let t = 1_763_000_000_000;
  const clock = new HlcClock('d', undefined, () => (t += 10));
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run<T extends Mutation | string | null>(mu: T, author = 'mom'): Exclude<T, string | null> {
      if (typeof mu === 'string') throw new Error(mu);
      if (!mu) throw new Error('no mutation');
      (mu as Mutation).ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author } as Op));
      return mu as Exclude<T, string | null>;
    },
  };
}
const keys = { mom: generateDeviceKeyPair(), dad: generateDeviceKeyPair(), kid: generateDeviceKeyPair() };
function home() {
  const d = device();
  d.run({ label: '家', ops: (['mom', 'dad', 'kid'] as const).map((id) => ({ entity: 'member', entityId: id, kind: 'create', fields: { displayName: id, role: id === 'mom' ? 'Admin' : 'Member', devices: { [`${id}-phone`]: keys[id].publicKey } } })) } as Mutation);
  return d;
}
const me = (id: 'mom' | 'dad' | 'kid') => ({ member: id, deviceId: `${id}-phone` });

describe('家庭訊息（issue 104-A）', () => {
  it('全家訊息：寫入、未讀、已讀只往後推', () => {
    const d = home();
    d.run(mutations.sendMessage({ id: 'm1', thread: FAMILY_THREAD, text: '  晚上我去接小孩 ', link: null }, me('mom'), 1000));
    d.run(mutations.sendMessage({ id: 'm2', thread: FAMILY_THREAD, text: '', link: { kind: 'item', id: 'i1', label: '衛生紙' } }, me('dad'), 2000));
    expect(threadMessages(d.s, FAMILY_THREAD).map((m) => [m.id, m.text])).toEqual([['m1', '晚上我去接小孩'], ['m2', '']]);
    expect(unreadTotal(d.s, 'kid')).toBe(2);
    expect(unreadTotal(d.s, 'mom')).toBe(1);
    d.run(mutations.markThreadRead(d.s, FAMILY_THREAD, 'kid', 2000));
    expect(unreadTotal(d.s, 'kid')).toBe(0);
    expect(mutations.markThreadRead(d.s, FAMILY_THREAD, 'kid', 1500)).toBeNull();
    expect(mutations.sendMessage({ id: 'x', thread: FAMILY_THREAD, text: ' ', link: null }, me('mom'), 1)).toBe('請輸入訊息');
    expect(mutations.sendMessage({ id: 'x', thread: FAMILY_THREAD, text: 'hi', link: null }, null, 1)).toBe('請先加入家庭');
  });

  it('私訊：沒有封裝不送出；紀錄裡沒有明文；第三人看不到對話也解不開', () => {
    const d = home();
    const thread = dmThread('mom', 'dad');
    expect(mutations.sendMessage({ id: 'p1', thread, text: '生日禮物買好了', link: null }, me('mom'), 1000)).toBe('私訊沒有加密，沒有送出');
    expect(mutations.sendMessage({ id: 'p1', thread, text: 'hi', link: null }, me('kid'), 1000)).toBe('只能傳到自己的對話');
    const members = (['mom', 'dad', 'kid'] as const).map((id) => ({ id, devices: { [`${id}-phone`]: keys[id].publicKey } }));
    const payload = { id: 'p1', thread, text: '生日禮物買好了', link: null };
    const seals = sealDirect('h', { ...me('mom'), privateKey: keys.mom.privateKey, publicKey: keys.mom.publicKey }, directRecipients(members, [], ['mom', 'dad']), payload);
    d.run(mutations.sendMessage({ ...payload, seals, fromPub: keys.mom.publicKey }, me('mom'), 1000));
    const row = messageRows(d.s)[0];
    expect(row.text).toBeNull();
    expect(JSON.stringify(d.s.entities.message)).not.toContain('生日禮物');
    const head = { id: row.id, thread, from: row.from, fromDevice: row.fromDevice, fromPub: row.fromPub! };
    expect(openDirect('h', { deviceId: 'dad-phone', privateKey: keys.dad.privateKey }, head, row.seals).text).toBe('生日禮物買好了');
    expect(() => openDirect('h', { deviceId: 'kid-phone', privateKey: keys.kid.privateKey }, head, row.seals)).toThrow();
    expect(threadsOf(d.s, 'kid').map((x) => x.thread)).not.toContain(thread);
    expect(threadsOf(d.s, 'dad').find((x) => x.thread === thread)?.unread).toBe(1);
    expect(unreadTotal(d.s, 'kid')).toBe(0);
  });

  it('收回：只能收回自己的，可復原', () => {
    const d = home();
    d.run(mutations.sendMessage({ id: 'm1', thread: FAMILY_THREAD, text: '打錯了', link: null }, me('mom'), 1000));
    const row = messageRows(d.s)[0];
    expect(mutations.retractMessage(row, 'dad')).toBe('只能收回自己的訊息');
    const r = d.run(mutations.retractMessage(row, 'mom'));
    expect(messageRows(d.s)).toHaveLength(0);
    d.run(r.undo);
    expect(messageRows(d.s)).toHaveLength(1);
  });

  it('私訊對象被移出：名字加註「已移出」、不能再傳；全家對話不受影響', () => {
    const d = home();
    const dm = dmThread('mom', 'kid');
    expect(dmPeerGone(d.s, dm, 'mom')).toBe(false);
    d.run({ label: '移除', ops: [{ entity: 'member', entityId: 'kid', kind: 'delete', fields: {} }] } as Mutation);
    expect(dmPeerGone(d.s, dm, 'mom')).toBe(true);
    expect(dmPeerGone(d.s, FAMILY_THREAD, 'mom')).toBe(false);
    expect(dmPeerGone(d.s, dmThread('mom', 'dad'), 'mom')).toBe(false);
    expect(memberNames(d.s).get('kid')).toBe('kid（已移出）');
    expect(memberNames(d.s).get('dad')).toBe('dad');
  });
});
