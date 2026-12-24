import { applyOp, emptyMaterialized, HlcClock, type Op } from '@home/shared';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

/* eslint-disable import/first */
import { contactForbidden, contactViews, emergencyContacts, filterContacts, linkedContacts, memberContactId, searchContacts } from '../src/data/contacts';
import { mutations, type Mutation } from '../src/data/mutations';
import type { SyncState } from '../src/data/sync';
import { respond } from '../src/data/assistant';
import { searchAll } from '../src/data/lairen';
import { areaLockKey, intentModule, lockableModules, type LockKey } from '../src/data/moduleLock';
import { forbiddenFrom } from '../src/data/onlineScope';
import { ruleParse, scrubOnlineRequest } from '@home/shared';

/** 假的個人金鑰：只有同一位成員解得開（實際用 sealJson／個人帳金鑰） */
const sealFor = (who: string) => (v: unknown) => `sealed:${who}:${Buffer.from(JSON.stringify(v)).toString('base64')}`;
const openFor = (who: string) => <T,>(s: string): T | null => (s.startsWith(`sealed:${who}:`) ? JSON.parse(Buffer.from(s.split(':')[2], 'base64').toString()) as T : null);

/** 一家兩台裝置：所有變更紀錄都同步到對方（模擬中繼） */
function family() {
  const m = emptyMaterialized();
  const ops: Op[] = [];
  let seq = 0;
  let t = Date.parse('2026-12-01T02:00:00Z');
  const clock = new HlcClock('x', undefined, () => (t += 10));
  const s = (): SyncState => ({ entities: m.entities });
  const run = (who: string, mu: Mutation | string) => {
    if (typeof mu === 'string') throw new Error(mu);
    mu.ops.forEach((o) => { const op = { ...o, id: `op-${++seq}`, device: `${who}-phone`, seq, hlc: clock.tick(), author: who } as Op; ops.push(op); applyOp(m, op); });
  };
  run('mom', { label: 'init', ops: [
    { entity: 'member', entityId: 'mom', kind: 'create', fields: { displayName: '媽媽', role: 'Admin' } },
    { entity: 'member', entityId: 'dad', kind: 'create', fields: { displayName: '爸爸', role: 'Member' } },
  ] });
  return { s, run, ops };
}

describe('#106 家庭通訊錄', () => {
  it('新增一般聯絡人：家人裝置看得到，動作連結正確', () => {
    const f = family();
    const m = mutations.saveContact(f.s(), null, { name: '陳師傅', category: 'repair', phones: [{ number: '0912-345-678' }], line: 'chen_fix88' }, 'mom', sealFor('mom'));
    f.run('mom', m);
    const dad = contactViews(f.s(), 'dad', openFor('dad'));
    const chen = dad.find((c) => c.name === '陳師傅')!;
    expect(chen).toMatchObject({ private: false, category: 'repair' });
    expect(filterContacts(dad, 'repair').map((c) => c.name)).toEqual(['陳師傅']);
    expect(searchContacts(dad, '0912345678').map((c) => c.name)).toEqual(['陳師傅']);
    expect(searchContacts(dad, '345-678').length).toBe(1);
  });

  it('私人聯絡人：變更紀錄只有密文，家人裝置看不到', () => {
    const f = family();
    f.run('mom', mutations.saveContact(f.s(), null, { name: '閨蜜小美', category: 'other', phones: [{ number: '0987654321' }], private: true }, 'mom', sealFor('mom')));
    const op = f.ops[f.ops.length - 1];
    expect(Object.keys(op.fields!).sort()).toEqual(['ownerUserId', 'sealed']);
    expect(JSON.stringify(op)).not.toContain('小美');
    expect(JSON.stringify(op)).not.toContain('0987654321');
    expect(contactViews(f.s(), 'dad', openFor('dad')).some((c) => c.name === '閨蜜小美')).toBe(false);
    expect(contactViews(f.s(), 'mom', openFor('mom')).find((c) => c.name === '閨蜜小美')?.private).toBe(true);
    // 家人不能改、刪別人的私人聯絡人
    const id = f.ops[f.ops.length - 1].entityId;
    expect(mutations.deleteContact(f.s(), id, 'dad')).toBe('這是別人的私人聯絡人');
    expect(mutations.saveContact(f.s(), id, { name: 'x' }, 'dad', sealFor('dad'))).toBe('這是別人的私人聯絡人');
  });

  it('一般改成私人：舊的明文欄位清空', () => {
    const f = family();
    const m = mutations.saveContact(f.s(), null, { name: '王醫師', category: 'medical', phones: [{ number: '02-2345-6789' }] }, 'mom', sealFor('mom'));
    f.run('mom', m);
    const id = (m as Mutation).ids!.id;
    f.run('mom', mutations.saveContact(f.s(), id, { name: '王醫師', category: 'medical', phones: [{ number: '02-2345-6789' }], private: true }, 'mom', sealFor('mom')));
    const row = f.s().entities.contact[id] as Record<string, unknown>;
    expect(row.name).toBeNull();
    expect(row.phones).toBeNull();
    expect(contactViews(f.s(), 'dad', openFor('dad')).some((c) => c.name === '王醫師')).toBe(false);
  });

  it('家庭成員自動出現；聯絡方式預設不分享，本人打開分享家人才看得到', () => {
    const f = family();
    const before = contactViews(f.s(), 'dad', openFor('dad'));
    expect(before.filter((c) => c.memberId).map((c) => c.name)).toEqual(['媽媽', '爸爸']);
    expect(before.find((c) => c.memberId === 'mom')!.phones).toEqual([]);
    // 預設不分享：存成本人的密文
    f.run('mom', mutations.saveMemberContact(f.s(), 'mom', 'mom', { phones: [{ number: '0911111111' }], line: 'mom_line' }, false, sealFor('mom')));
    expect(JSON.stringify(f.ops[f.ops.length - 1])).not.toContain('0911111111');
    expect(contactViews(f.s(), 'dad', openFor('dad')).find((c) => c.memberId === 'mom')!.phones).toEqual([]);
    expect(contactViews(f.s(), 'mom', openFor('mom')).find((c) => c.memberId === 'mom')).toMatchObject({ mine: true, shared: false, line: 'mom_line' });
    // 分享
    f.run('mom', mutations.saveMemberContact(f.s(), 'mom', 'mom', { phones: [{ number: '0911111111' }], line: 'mom_line' }, true, sealFor('mom')));
    expect(contactViews(f.s(), 'dad', openFor('dad')).find((c) => c.memberId === 'mom')).toMatchObject({ shared: true, phones: [{ number: '0911111111' }] });
    // 取消分享：明文清掉
    f.run('mom', mutations.saveMemberContact(f.s(), 'mom', 'mom', { phones: [{ number: '0911111111' }] }, false, sealFor('mom')));
    expect((f.s().entities.contact[memberContactId('mom')] as Record<string, unknown>).phones).toBeNull();
    expect(contactViews(f.s(), 'dad', openFor('dad')).find((c) => c.memberId === 'mom')!.phones).toEqual([]);
    // 別人不能改我的卡；成員卡不能刪
    expect(mutations.saveMemberContact(f.s(), 'mom', 'dad', {}, true, null)).toBe('只有本人可以修改自己的聯絡方式');
    expect(mutations.deleteContact(f.s(), memberContactId('mom'), 'mom')).toBe('家人的資料卡不能刪除');
  });

  it('不是本人建立的成員卡不採用', () => {
    const f = family();
    f.run('dad', { label: 'x', ops: [{ entity: 'contact', entityId: memberContactId('mom'), kind: 'create', fields: { memberId: 'mom', shared: true, ownerUserId: null, phones: [{ number: '0900000000' }] } }] });
    expect(contactViews(f.s(), 'dad', openFor('dad')).find((c) => c.memberId === 'mom')!.phones).toEqual([]);
  });

  it('驗證、緊急聯絡人、連結、軟刪除與復原', () => {
    const f = family();
    expect(mutations.saveContact(f.s(), null, { name: '社區', phones: [{ number: '123' }] }, 'mom', null)).toContain('看不懂電話');
    expect(mutations.saveContact(f.s(), null, { name: 'x', private: true }, null, null)).toContain('個人金鑰');
    const m = mutations.saveContact(f.s(), null, { name: '管委會', category: 'property', phones: [{ number: '02-2700-1234' }], emergency: true, links: [{ type: 'item', id: 'aircon' }, { type: 'vehicle', id: 'car1' }] }, 'mom', null) as Mutation;
    f.run('mom', m);
    const list = contactViews(f.s(), 'dad', openFor('dad'));
    expect(emergencyContacts(list).map((c) => c.name)).toEqual(['管委會']);
    expect(linkedContacts(list, 'item', 'aircon').map((c) => c.name)).toEqual(['管委會']);
    expect(linkedContacts(list, 'plan', 'aircon')).toEqual([]);
    f.run('mom', mutations.deleteContact(f.s(), m.ids!.id, 'mom'));
    expect(contactViews(f.s(), 'dad', openFor('dad')).some((c) => c.name === '管委會')).toBe(false);
    f.run('mom', mutations.restoreContact(m.ids!.id));
    expect(contactViews(f.s(), 'dad', openFor('dad')).some((c) => c.name === '管委會')).toBe(true);
  });

  it('線上模型過濾清單：名稱與電話各種寫法、帳號', () => {
    const f = family();
    f.run('mom', mutations.saveContact(f.s(), null, { name: '陳師傅', phones: [{ number: '0912-345-678' }], line: '@aircon' }, 'mom', null));
    const r = contactForbidden(contactViews(f.s(), 'mom', openFor('mom')));
    expect(r.contacts).toEqual(['陳師傅']);
    expect(r.contactInfo).toEqual(expect.arrayContaining(['0912-345-678', '0912345678', '+886912345678', '886912345678', '@aircon', 'aircon']));
  });

  it('助手「打給陳師傅」「傳 LINE 給媽媽」接上真的聯絡人（不自動撥出）', () => {
    const f = family();
    f.run('mom', mutations.saveContact(f.s(), null, { name: '陳師傅', category: 'repair', phones: [{ number: '0912-345-678' }] }, 'mom', null));
    f.run('mom', mutations.saveMemberContact(f.s(), 'mom', 'mom', { phones: [{ number: '0911111111' }], line: 'mom_line' }, true, null));
    const list = contactViews(f.s(), 'dad', openFor('dad'));
    const today = '2026-12-01';
    const r1 = respond(f.s(), ruleParse('打給陳師傅', { today }), today, { contacts: list });
    expect(r1.contact).toMatchObject({ name: '陳師傅', primary: 'call' });
    expect(r1.contact!.actions[0].url).toBe('tel:+886912345678');
    expect(r1.text).toContain('不會直接撥出');
    const r2 = respond(f.s(), ruleParse('傳 LINE 給媽媽', { today }), today, { contacts: list });
    expect(r2.contact?.primary).toBe('line');
    expect(r2.contact?.actions.find((a) => a.kind === 'line')?.url).toBe('https://line.me/ti/p/~mom_line');
    const r3 = respond(f.s(), ruleParse('傳 LINE 給陳師傅', { today }), today, { contacts: list });
    expect(r3.contact?.primary).toBeNull();
    expect(r3.text).toContain('沒有填 LINE');
    const r4 = respond(f.s(), ruleParse('打給爸爸', { today }), today, { contacts: list });
    expect(r4.text).toContain('還沒有填聯絡方式');
    expect(r4.contact).toBeUndefined();
    // 家人沒分享電話或 LINE：連到家庭訊息私訊（issue 104-A）
    const r5 = respond(f.s(), ruleParse('打給爸爸', { today }), today, { contacts: contactViews(f.s(), 'mom', openFor('mom')), me: 'mom' });
    expect(r5.text).toContain('可以先用家庭訊息私訊');
    expect(r5.link?.href).toBe(`/messages?thread=${encodeURIComponent('dm:dad:mom')}`);
    // 打電話意圖屬於通訊錄的鎖
    expect(intentModule(ruleParse('打給陳師傅', { today }))).toBe('contacts');
  });

  it('通訊錄獨立上鎖；統一入口搜尋聯絡人，上鎖時不出現', () => {
    expect(lockableModules().map((m) => m.key)).toContain('contacts');
    expect(areaLockKey('contacts')).toBe('contacts');
    const f = family();
    f.run('mom', mutations.saveContact(f.s(), null, { name: '陳師傅', category: 'repair', phones: [{ number: '0912-345-678' }] }, 'mom', null));
    f.run('mom', mutations.saveContact(f.s(), null, { name: '小美', phones: [{ number: '0987654321' }], private: true }, 'mom', sealFor('mom')));
    const enabled = () => true;
    const mom = contactViews(f.s(), 'mom', openFor('mom'));
    const hits = searchAll(f.s(), '陳師傅', { hidden: new Set<LockKey>(), enabled, contacts: mom });
    expect(hits[0]).toMatchObject({ kind: 'contact', title: '陳師傅', module: 'contacts' });
    expect(hits[0].href).toMatch(/^\/contacts\?open=/);
    expect(searchAll(f.s(), '0987', { hidden: new Set<LockKey>(), enabled, contacts: mom }).map((h) => h.title)).toEqual(['小美']);
    expect(searchAll(f.s(), '陳師傅', { hidden: new Set<LockKey>(['contacts']), enabled, contacts: mom })).toEqual([]);
    // 家人裝置搜不到別人的私人聯絡人
    expect(searchAll(f.s(), '小美', { hidden: new Set<LockKey>(), enabled, contacts: contactViews(f.s(), 'dad', openFor('dad')) })).toEqual([]);
  });

  it('送線上模型前遮掉聯絡人的電話與帳號', () => {
    const f = family();
    f.run('mom', mutations.saveContact(f.s(), null, { name: '陳師傅', phones: [{ number: '0912-345-678' }], line: 'chen_fix88' }, 'mom', null));
    const fb = forbiddenFrom({ contacts: contactViews(f.s(), 'mom', openFor('mom')), ownNames: ['冷氣'] });
    const { req } = scrubOnlineRequest({ system: '物品：冷氣；陳師傅', text: '0912345678 是誰的電話，LINE chen_fix88', images: [] } as never, fb);
    expect(req.text).not.toContain('0912345678');
    expect(req.text).not.toContain('chen_fix88');
    expect(req.system).not.toContain('陳師傅');
  });
});
