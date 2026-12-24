import { applyOp, emptyMaterialized, HlcClock, ruleParse, type Op } from '@home/shared';
import { applyCardEdit, listAnswer, spendAnswer, talkReply } from '../src/data/assistantTalk';
import { cardEffects, confirmCard, continueFollowUp, planFollowUp, respond, type Card } from '../src/data/assistant';
import { entryViews } from '../src/modules/ledger/data';
import { formatLifeAnswer } from '../src/modules/life/answer';
import { intentModule } from '../src/data/moduleLock';
import { mutations, type Mutation } from '../src/data/mutations';
import { liveRows, type SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  let t = 1_763_000_000_000;
  const clock = new HlcClock('d', undefined, () => (t += 10));
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run<T extends Mutation | string>(mu: T): Exclude<T, string> {
      if (typeof mu === 'string') throw new Error(mu);
      (mu as Mutation).ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'm' } as Op));
      return mu as Exclude<T, string>;
    },
  };
}
const today = '2026-11-28';
const parse = (s: string, d: ReturnType<typeof device>) => ruleParse(s, { today, vehicles: liveRows<{ name: string }>(d.s, 'vehicle').map((v) => v.name) });
const shared = (s: SyncState) => entryViews(s, 'me', () => null);

describe('加入採購與待辦 → 確認卡 → 確認後才寫入', () => {
  it('加入採購：沒登記的品項用文字記下，確認後才進採購清單', () => {
    const d = device();
    const r = respond(d.s, parse('要買衛生紙兩包', d), today);
    expect(r.card).toMatchObject({ kind: 'shopping', state: 'pending', fields: { item: '衛生紙', quantity: '2', unit: '包' } });
    expect(liveRows(d.s, 'shopping')).toHaveLength(0);
    const ok = confirmCard(d.s, r.card!, 'msg-s');
    if ('error' in ok) throw new Error(ok.error);
    d.run(ok.mutation);
    expect(liveRows<{ name: string; status: string }>(d.s, 'shopping')).toMatchObject([{ name: '衛生紙', status: 'Pending' }]);
  });
  it('待辦：沒說日期預設今天，確認後是家庭計劃的待辦', () => {
    const d = device();
    const r = respond(d.s, parse('提醒我倒垃圾', d), today);
    expect(r.card).toMatchObject({ kind: 'todo', state: 'pending', fields: { title: '倒垃圾', date: today, repeat: 'None' } });
    expect(cardEffects(d.s, r.card!)).toEqual(['加入待辦，2026/11/28 到期']);
    expect(liveRows(d.s, 'planEvent')).toHaveLength(0);
    const ok = confirmCard(d.s, r.card!, 'msg-t');
    if ('error' in ok) throw new Error(ok.error);
    expect(ok.result.href).toBe('/plans/todos');
    d.run(ok.mutation);
    expect(liveRows<{ kind: string; title: string; sourceMessageId: string }>(d.s, 'planEvent')).toMatchObject([{ kind: 'Todo', title: '倒垃圾', sourceMessageId: 'msg-t' }]);
    expect(confirmCard(d.s, { ...r.card!, fields: { ...r.card!.fields, title: ' ' } }, 'msg-t2')).toEqual({ field: 'title', error: '請輸入待辦內容' });
  });
});

describe('沒有 AI 模型時接話', () => {
  it('看不懂：附上建議說法（快速回覆）', () => {
    const d = device();
    d.run({ label: '新增', ops: [{ entity: 'item', entityId: 'i1', kind: 'create', fields: { name: '衛生紙', trackingType: 'Consumable', baseUnit: '包', conversions: [] } }] });
    const names = liveRows<{ name: string }>(d.s, 'item').map((i) => i.name);
    const r = respond(d.s, ruleParse('面紙', { today, items: names }), today, { question: '面紙' });
    expect(r.quick).toContain('衛生紙還剩多少');
    expect(respond(d.s, ruleParse('講個笑話', { today }), today, { question: '講個笑話' }).quick).toBeUndefined();
  });
});

describe('追問：缺什麼就問一句，下一句補上', () => {
  const withItem = () => {
    const d = device();
    d.run({ label: '新增', ops: [{ entity: 'item', entityId: 'i1', kind: 'create', fields: { name: '衛生紙', trackingType: 'Consumable', baseUnit: '包', conversions: [] } }] });
    return d;
  };
  it('只說「午餐」：問多少錢，回「120」出記帳卡', () => {
    const d = device();
    const p = planFollowUp(d.s, ruleParse('午餐', { today }), '午餐', today);
    expect(p.ask).toMatchObject({ field: 'amount', question: '午餐多少錢？' });
    const step = continueFollowUp(d.s, p.ask!, '120', today);
    expect(step).toMatchObject({ kind: 'respond', intent: { intent: 'ledger_entry', amount: 120, category: 'dining' } });
    if (step.kind !== 'respond') throw new Error();
    expect(respond(d.s, step.intent, today).card).toMatchObject({ kind: 'entry', fields: { amount: '120', title: '午餐' } });
  });
  it('「買了」：先問買什麼、再問多少錢；說「不用填」直接出卡', () => {
    const d = withItem();
    const p = planFollowUp(d.s, ruleParse('買了', { today, items: ['衛生紙'] }), '買了', today);
    expect(p.ask).toMatchObject({ field: 'item', options: ['衛生紙'] });
    const s1 = continueFollowUp(d.s, { ...p.ask!, round: 1 }, '面紙', today);
    expect(s1).toMatchObject({ kind: 'ask', ask: { field: 'amount', intent: { item: '衛生紙' } } });
    if (s1.kind !== 'ask') throw new Error();
    expect(continueFollowUp(d.s, { ...s1.ask, round: 2 }, '199', today)).toMatchObject({ kind: 'respond', intent: { intent: 'purchase', item: '衛生紙', amount: 199 } });
    expect(continueFollowUp(d.s, { ...s1.ask, round: 2 }, '不用填', today)).toMatchObject({ kind: 'respond', intent: { item: '衛生紙', amount: null } });
  });
  it('「繳費」連問兩題；「打給」附通訊錄名字；「算了」取消；回新指令就當新指令', () => {
    const d = device();
    const p = planFollowUp(d.s, ruleParse('繳費', { today }), '繳費', today);
    const s1 = continueFollowUp(d.s, { ...p.ask!, round: 1 }, '電費', today);
    expect(s1).toMatchObject({ kind: 'ask', ask: { field: 'billAction' } });
    if (s1.kind !== 'ask') throw new Error();
    expect(continueFollowUp(d.s, { ...s1.ask, round: 2 }, '已經繳了', today)).toMatchObject({ kind: 'respond', intent: { intent: 'bill', title: '電費', billAction: 'paid' } });
    const c = planFollowUp(d.s, ruleParse('打給', { today }), '打給', today, { contacts: ['媽媽', '陳師傅'] });
    expect(c.ask).toMatchObject({ question: '要打給誰？', options: ['媽媽', '陳師傅'] });
    expect(continueFollowUp(d.s, c.ask!, '算了', today)).toEqual({ kind: 'cancel' });
    const l = planFollowUp(d.s, ruleParse('午餐', { today }), '午餐', today);
    expect(continueFollowUp(d.s, l.ask!, '牛奶還剩多少', today)).toEqual({ kind: 'new' });
  });
  it('模組沒開不追問；說得完整不追問', () => {
    const d = device();
    expect(planFollowUp(d.s, ruleParse('午餐', { today }), '午餐', today, { enabled: (m) => m !== 'ledger' }).ask).toBeNull();
    expect(planFollowUp(d.s, ruleParse('午餐 120', { today }), '午餐 120', today).ask).toBeNull();
    expect(planFollowUp(d.s, ruleParse('講個笑話', { today }), '講個笑話', today).ask).toBeNull();
  });
});

describe('對話輔助：改卡片、花費、清單', () => {
  it('「改成 150」改還沒確認的卡片；這張卡沒有那一格就不改', () => {
    const d = device();
    const card = respond(d.s, ruleParse('午餐 120', { today }), today).card!;
    expect(applyCardEdit(card, { amount: 150 })).toMatchObject({ card: { fields: { amount: '150' } }, text: '已把金額改成 NT$ 150，確認後才會寫入。' });
    expect(applyCardEdit(card, { date: '2026-11-27' })?.card.fields.date).toBe('2026-11-27');
    expect(applyCardEdit(card, { quantity: 2 })).toBeNull();
    expect(talkReply('thanks', 'x')).toBe('不客氣！還有需要再叫我。');
  });
  it('這個月花了多少：只算共用帳', () => {
    const d = device();
    for (const q of ['午餐 120', '計程車 260', '晚餐 300']) {
      const ok = confirmCard(d.s, respond(d.s, ruleParse(q, { today }), today).card!, `m-${q}`, { today });
      if ('error' in ok) throw new Error(ok.error);
      d.run(ok.mutation);
    }
    expect(spendAnswer(d.s, { range: 'month', type: 'Expense' }, today)).toBe('這個月共用帳支出 NT$ 680，共 3 筆（餐飲 NT$ 420、交通 NT$ 260）。');
    expect(spendAnswer(d.s, { range: 'month', type: 'Income' }, today)).toBe('這個月共用帳還沒有收入紀錄。');
  });
  it('什麼快過期、冰箱有什麼', () => {
    const d = device();
    const fridge = d.run(mutations.createLocation({ name: '冰箱', parentId: null }, 0)).ids!.id;
    d.run(mutations.createConsumable({ name: '鮮奶', baseUnit: '瓶', conversions: [], safetyStock: null, trackExpiry: true, defaultLocationId: fridge, tags: [], initial: { quantity: 2, unit: '瓶', expiryDate: '2026-11-30', locationId: fridge } }));
    d.run(mutations.createConsumable({ name: '衛生紙', baseUnit: '包', conversions: [], safetyStock: 5, trackExpiry: false, defaultLocationId: null, tags: [], initial: { quantity: 1, unit: '包', expiryDate: null, locationId: null } }));
    expect(listAnswer(d.s, { kind: 'expiring' }, today).text).toBe('7 天內到期：鮮奶（11/30）。');
    expect(listAnswer(d.s, { kind: 'location', place: '冰箱' }, today).text).toBe('冰箱裡有：鮮奶。');
    expect(listAnswer(d.s, { kind: 'location', place: '陽台' }, today).text).toBe('還沒有叫「陽台」的位置。');
    expect(listAnswer(d.s, { kind: 'low' }, today).text).toContain('快用完：衛生紙');
  });
});

describe('生日、紀念日 → 紀念日確認卡（#80）', () => {
  it('結婚紀念日記成紀念日（每年），確認後才寫入；口語的「新增紀念日」不進名稱；一般行程不受影響', () => {
    const d = device();
    const r = respond(d.s, parse('結婚紀念日 6/12', d), today);
    expect(r.card).toMatchObject({ kind: 'anniversary', fields: { title: '結婚紀念日', date: '2027-06-12' } });
    expect(cardEffects(d.s, r.card!)[0]).toBe('新增結婚紀念日，每年 6/12');
    expect(liveRows(d.s, 'anniversary')).toHaveLength(0);
    const ok = confirmCard(d.s, r.card!, 'msg-a', { today });
    if ('error' in ok) throw new Error(ok.error);
    d.run(ok.mutation);
    expect(liveRows(d.s, 'anniversary')).toMatchObject([{ name: '結婚紀念日', kind: 'Wedding', month: 6, day: 12, lunar: false, remindDays: [7, 0] }]);
    expect(ok.result.href).toMatch(/^\/anniversaries\?open=/);

    expect(respond(d.s, parse('新增紀念日 爸爸生日 8/8', d), today).card).toMatchObject({ kind: 'anniversary', fields: { title: '爸爸生日' } });
    expect(respond(d.s, parse('下週六家庭聚餐', d), today).card?.kind).toBe('plan');
  });
  it('農曆：「奶奶生日農曆 3/5」記成農曆 3 月 5 日，名稱拿掉農曆', () => {
    const d = device();
    const r = respond(d.s, parse('奶奶生日農曆 3/5', d), today);
    expect(r.card).toMatchObject({ kind: 'anniversary', fields: { title: '奶奶生日農曆' } });
    expect(cardEffects(d.s, r.card!)[0]).toBe('新增生日，每年農曆 3/5');
    const ok = confirmCard(d.s, r.card!, 'msg-l', { today });
    if ('error' in ok) throw new Error(ok.error);
    d.run(ok.mutation);
    expect(liveRows(d.s, 'anniversary')).toMatchObject([{ name: '奶奶生日', kind: 'Birthday', month: 3, day: 5, lunar: true }]);
  });
});

describe('跟全家說 → 家庭訊息（issue 104-A）', () => {
  it('「跟全家說今晚吃火鍋」不建行程，開全家對話並帶入草稿（按送出才傳）', () => {
    const d = device();
    const q = '跟全家說今晚吃火鍋';
    const r = respond(d.s, parse(q, d), today, { question: q });
    expect(r.card).toBeUndefined();
    expect(r.link?.href).toBe(`/messages?thread=family&text=${encodeURIComponent('今晚吃火鍋')}`);
    expect(liveRows(d.s, 'message')).toHaveLength(0);
    // 規則看不懂或猜成別的也一樣，且不追問
    for (const q2 of ['跟大家說我晚點到', '告訴家人我到家了', '跟全家說記得買牛奶']) {
      expect(planFollowUp(d.s, parse(q2, d), q2, today).ask).toBeNull();
      expect(respond(d.s, parse(q2, d), today, { question: q2 }).link?.href).toMatch(/^\/messages\?thread=family&text=/);
    }
  });
});

describe('繳費 → 固定支出（#81）', () => {
  it('每兩個月建成固定支出（單雙月依日期）；一次的仍是待辦；同名不重複建立', () => {
    const d = device();
    const q = '瓦斯費每兩個月 20 號';
    const r = respond(d.s, parse(q, d), today, { question: q });
    expect(r.card).toMatchObject({ kind: 'billRemind', fields: { title: '瓦斯費', repeat: 'BiMonthly', date: '2026-12-20' } });
    expect(cardEffects(d.s, r.card!)[0]).toBe('新增固定支出「瓦斯費」，每兩個月（雙月）20 號截止');
    const ok = confirmCard(d.s, r.card!, 'msg-b', { today });
    if ('error' in ok) throw new Error(ok.error);
    d.run(ok.mutation);
    expect(liveRows(d.s, 'recurringBill')).toMatchObject([{ name: '瓦斯費', kind: 'Utility', frequency: 'BiMonthly', months: [2, 4, 6, 8, 10, 12], dueDay: 20, amount: null, estimate: true }]);
    expect(confirmCard(d.s, r.card!, 'msg-b2', { today })).toMatchObject({ field: 'title' });
    const once = confirmCard(d.s, { ...r.card!, fields: { ...r.card!.fields, title: '罰單', repeat: 'None' } }, 'msg-c', { today });
    if ('error' in once) throw new Error(once.error);
    expect(once.result.href).toBe('/plans/todos');
  });
  it('「繳了管理費」對到固定支出：帶入這期金額，確認後標記這期已繳、記一筆', () => {
    const d = device();
    const add = confirmCard(d.s, respond(d.s, parse('管理費 2000 每月 10 號', d), today).card!, 'm1', { today });
    if ('error' in add) throw new Error(add.error);
    d.run(add.mutation);
    const r = respond(d.s, parse('繳了管理費', d), today);
    expect(r.text).toContain('固定支出「管理費」');
    expect(r.card).toMatchObject({ kind: 'billPaid', fields: { title: '管理費', amount: '2000', billPeriod: '2026-12' } });
    expect(cardEffects(d.s, r.card!)[0]).toContain('標記已繳');
    const ok = confirmCard(d.s, r.card!, 'm2', { today, me: 'me' });
    if ('error' in ok) throw new Error(ok.error);
    d.run(ok.mutation);
    expect(liveRows(d.s, 'billPayment')).toMatchObject([{ period: '2026-12', amount: 2000 }]);
    expect(shared(d.s)).toMatchObject([{ amount: 2000, category: 'housing', source: 'Bill' }]);
    // 這期已繳：再說一次對到下一期
    expect(respond(d.s, parse('繳了管理費', d), today).card?.fields.billPeriod).toBe('2027-01');
  });
});

describe('沒登記的物品', () => {
  it('使用、丟棄卡先說明沒有登記（確認時擋下）', () => {
    const d = device();
    const r = respond(d.s, parse('用了 2 包衛生紙', d), today);
    expect(r.card?.kind).toBe('consume');
    expect(cardEffects(d.s, r.card!)).toEqual(['家裡沒有登記「衛生紙」，請改成已登記的物品名稱，或先到物品頁新增']);
    expect(confirmCard(d.s, r.card!, 'm')).toMatchObject({ field: 'item' });
  });
});

describe('親友圈歸還', () => {
  it('「把梯子還給王大哥」說明由借出的一方確認，連到親友圈，不寫入', () => {
    const d = device();
    const r = respond(d.s, ruleParse('把梯子還給王大哥', { today, circles: ['王大哥'] }), today);
    expect(r.text).toContain('確認已歸還');
    expect(r.link?.href).toBe('/circles');
    expect(r.card).toBeUndefined();
  });
});

describe('問大家能不能來 → 建議出席調查（#80 ②）', () => {
  it('「週六家庭聚餐誰能來」不直接建行程，連到發起調查並帶入標題與日期', () => {
    const d = device();
    const r = respond(d.s, parse('週六家庭聚餐誰能來', d), today);
    expect(r.card).toBeUndefined();
    expect(r.link?.href).toBe('/polls?new=1&title=%E5%AE%B6%E5%BA%AD%E8%81%9A%E9%A4%90&date=2026-11-28');
    expect(liveRows(d.s, 'planEvent')).toHaveLength(0);
  });
});

describe('存錢目標 → 確認卡 → 確認後才寫入', () => {
  const gp = (s: string, d: ReturnType<typeof device>) => ruleParse(s, { today, goals: liveRows<{ name: string }>(d.s, 'savingsGoal').map((g) => g.name) });
  it('新增目標：確認後才新增，沒說目標日預設一年後', () => {
    const d = device();
    const r = respond(d.s, gp('新增存錢目標 日本旅遊 5萬', d), today);
    expect(r.card).toMatchObject({ kind: 'goalCreate', fields: { title: '日本旅遊', amount: '50000', date: '2027-11-28' } });
    expect(liveRows(d.s, 'savingsGoal')).toHaveLength(0);
    const ok = confirmCard(d.s, r.card!, 'msg-g', { today });
    if ('error' in ok) throw new Error(ok.error);
    d.run(ok.mutation);
    expect(liveRows<{ name: string; targetAmount: number; color: string }>(d.s, 'savingsGoal')).toMatchObject([{ name: '日本旅遊', targetAmount: 50000, color: 'plans' }]);
  });
  it('存入：比對目標、記家計簿儲蓄；多個目標沒說名稱要選', () => {
    const d = device();
    d.run(mutations.saveGoal(null, { name: '日本旅遊', targetAmount: 50000, targetDate: '2027-06-30', color: 'plans', startDate: today }));
    const r = respond(d.s, gp('存 3000 到旅遊', d), today);
    expect(r.card).toMatchObject({ kind: 'goalDeposit', fields: { title: '日本旅遊', amount: '3000' } });
    expect(cardEffects(d.s, r.card!)[0]).toContain('存入「日本旅遊」');
    const ok = confirmCard(d.s, r.card!, 'msg-d', { today });
    if ('error' in ok) throw new Error(ok.error);
    d.run(ok.mutation);
    expect(liveRows<{ amount: number }>(d.s, 'savingsDeposit')).toMatchObject([{ amount: 3000 }]);
    expect(liveRows<{ type: string; category: string }>(d.s, 'ledgerEntry')).toMatchObject([{ type: 'Transfer', category: 'savings' }]);
    d.run(mutations.saveGoal(null, { name: '換車', targetAmount: 300000, targetDate: '2028-12-31', color: 'plans', startDate: today }));
    const r2 = respond(d.s, gp('存了 1000', d), today);
    expect(r2.card?.fields.title).toBe('');
    expect(confirmCard(d.s, r2.card!, 'msg-d2', { today })).toMatchObject({ field: 'title' });
  });
  it('問進度：直接回答已存、還差、每月約存', () => {
    const d = device();
    expect(respond(d.s, gp('目標進度', d), today).text).toContain('還沒有存錢目標');
    d.run(mutations.saveGoal(null, { name: '日本旅遊', targetAmount: 50000, targetDate: '2027-05-28', color: 'plans', startDate: today }));
    const g = liveRows<{ id: string; name: string }>(d.s, 'savingsGoal')[0];
    d.run(mutations.deposit(g, 10000, today, null));
    const r = respond(d.s, gp('日本旅遊還差多少', d), today);
    expect(r.text).toContain('已存');
    expect(r.text).toContain('20%');
    expect(r.text).toContain('還差');
    expect(r.card).toBeUndefined();
  });
});

describe('#108 新意圖 → 確認卡 → 確認後才寫入', () => {
  it('記一筆：預設共用帳，確認後寫入家計簿，可復原', () => {
    const d = device();
    const r = respond(d.s, parse('午餐 120', d), today);
    expect(r.card).toMatchObject({ kind: 'entry', state: 'pending', fields: { amount: '120', category: 'dining', entryType: 'Expense', personal: '' } });
    expect(shared(d.s)).toHaveLength(0); // 還沒確認不寫入
    expect(cardEffects(d.s, r.card!)).toEqual(['共用帳記一筆支出 NT$ 120（餐飲）']);
    const ok = confirmCard(d.s, r.card!, 'msg-1');
    if ('error' in ok) throw new Error(ok.error);
    d.run(ok.mutation);
    expect(shared(d.s)).toMatchObject([{ amount: 120, category: 'dining', ownerUserId: null }]);
    d.run(mutations.undoCreates(ok.mutation));
    expect(shared(d.s)).toHaveLength(0);
  });
  it('個人帳：沒有個人帳金鑰時擋下', () => {
    const d = device();
    const r = respond(d.s, parse('晚餐 380 記個人帳', d), today);
    expect(r.card?.fields.personal).toBe('1');
    expect(confirmCard(d.s, r.card!, 'm')).toMatchObject({ field: 'personal' });
  });
  it('車輛：一台車自動帶入，里程必填，確認後同時記帳', () => {
    const d = device();
    expect(respond(d.s, parse('加油 1200', d), today).link?.href).toBe('/vehicle'); // 沒車
    d.run(mutations.saveVehicle(null, { name: '家用車', model: '', year: 2022, plate: 'abc-1234', kind: 'Gasoline', odometer: 35000, inspectionDue: null, shared: true }, today, []));
    const noOdo = respond(d.s, parse('加油 1200', d), today).card!;
    expect(noOdo.fields).toMatchObject({ vehicle: '家用車', recordType: 'Fuel', amount: '1200' });
    expect(confirmCard(d.s, noOdo, 'm')).toMatchObject({ field: 'odometer' });
    const card = respond(d.s, parse('加油 1200 里程 35210', d), today).card!;
    const ok = confirmCard(d.s, card, 'm', { me: 'me' });
    if ('error' in ok) throw new Error(ok.error);
    d.run(ok.mutation);
    expect(liveRows(d.s, 'vehicleRecord')).toHaveLength(1);
    expect(shared(d.s)).toMatchObject([{ amount: 1200, category: 'transport' }]);
  });
  it('多台車時要選車', () => {
    const d = device();
    for (const name of ['爸爸的車', '媽媽的車']) d.run(mutations.saveVehicle(null, { name, model: '', year: 2022, plate: '', kind: 'Gasoline', odometer: 1000, inspectionDue: null, shared: true }, today, []));
    const r = respond(d.s, parse('加油 1200 里程 2000', d), today);
    expect(r.text).toContain('2 台車');
    expect(confirmCard(d.s, r.card!, 'm')).toMatchObject({ field: 'vehicle' });
  });
  it('行程、用餐確認、繳費提醒寫入家庭計劃；已繳記家計簿', () => {
    const d = device();
    const plan = respond(d.s, parse('週六 10 點帶小明打疫苗', d), today).card!;
    const a = confirmCard(d.s, plan, 'm');
    if ('error' in a) throw new Error(a.error);
    d.run(a.mutation);
    const meal = respond(d.s, parse('今晚不回家吃飯', d), today).card!;
    const b = confirmCard(d.s, meal, 'm', { me: 'me', meName: '媽媽' });
    if ('error' in b) throw new Error(b.error);
    d.run(b.mutation);
    const bill = respond(d.s, parse('管理費 2000 每月 10 號', d), today).card!;
    expect(bill.kind).toBe('billRemind');
    const c = confirmCard(d.s, bill, 'm');
    if ('error' in c) throw new Error(c.error);
    d.run(c.mutation);
    const plans = liveRows<{ title: string; startTime: string | null; repeat: string; kind: string; assignees: string[] }>(d.s, 'planEvent');
    expect(plans).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: '帶小明打疫苗', startTime: '10:00' }),
      expect.objectContaining({ title: '媽媽 不回家吃晚餐', assignees: ['me'] }),
    ]));
    // 每月的帳單建成固定支出（#81），不是待辦
    expect(liveRows(d.s, 'recurringBill')).toMatchObject([{ name: '管理費', kind: 'Management', category: 'housing', frequency: 'Monthly', dueDay: 10, amount: 2000, estimate: false, remindDays: [7, 1] }]);
    const paid = respond(d.s, parse('繳了電話費', d), today).card!;
    expect(confirmCard(d.s, paid, 'm')).toMatchObject({ field: 'amount' }); // 沒金額要補
    const ok = confirmCard(d.s, { ...paid, fields: { ...paid.fields, amount: '899' } }, 'm');
    if ('error' in ok) throw new Error(ok.error);
    d.run(ok.mutation);
    expect(shared(d.s)).toMatchObject([{ amount: 899, category: 'telecom', note: '繳電話費' }]);
  });
  it('不寫入的意圖：開畫面、聯絡、親友圈、小工具、說明', () => {
    const d = device();
    expect(respond(d.s, parse('開家計簿', d), today)).toMatchObject({ navigate: '/ledger' });
    expect(respond(d.s, parse('開家計簿', d), today, { enabled: (m) => m !== 'ledger' }).navigate).toBeUndefined();
    expect(respond(d.s, parse('打給陳師傅', d), today).text).toContain('通訊錄裡沒有「陳師傅」');
    expect(respond(d.s, parse('把電鑽借給王家', d), today).link?.href).toBe('/circles');
    expect(respond(d.s, parse('計時 10 分鐘', d), today, { now: 0 }).timer).toEqual({ endsAt: new Date(600_000).toISOString(), minutes: 10 });
    expect(respond(d.s, parse('今天吃什麼', d), today, { random: () => 0 }).text).toContain('滷肉飯');
    expect(respond(d.s, parse('講個笑話', d), today).text).toContain('我可以幫你');
    expect(respond(d.s, parse('打給陳師傅', d), today).card).toBeUndefined();
  });
});

describe('#108 上鎖與生活資訊', () => {
  it('意圖所屬模組', () => {
    const d = device();
    expect(intentModule(parse('午餐 120', d))).toBe('ledger');
    expect(intentModule(parse('加油 1200', d))).toBe('vehicle');
    expect(intentModule(parse('週六 10 點打疫苗', d))).toBe('plans');
    expect(intentModule(parse('明天會下雨嗎', d))).toBe('life');
    expect(intentModule(parse('計時 10 分鐘', d))).toBeNull();
  });
  it('只讀快取回答；沒有快取時引導更新', () => {
    const weather = { hourly: [], daily: [{ date: today, code: 61, max: 24.4, min: 18.2, rainProb: 70, rainSum: 3, gustMax: null }] };
    expect(formatLifeAnswer('rain', null, today, { place: '家', weather }).text).toBe('家今天 18–24°C，降雨機率 70%。記得帶傘。');
    expect(formatLifeAnswer('weather', '2026-11-29', today, { weather }).text).toContain('還沒有天氣');
    expect(formatLifeAnswer('oil', null, today, { oil: [{ effective: '2026-11-24', prices: { '92': 28.9, '95': 30.4 } }] }).text).toBe('中油 11/24 起：92 28.9、95 30.4 元／公升。');
    expect(formatLifeAnswer('suspension', null, today, { suspension: { active: false, updatedAt: null, entries: [] } }).text).toContain('沒有停班停課');
    expect(formatLifeAnswer('alert', null, today, {}).text).toContain('沒有提供');
  });
  it('64-B：紫外線、日出日落、農民曆、節日、放假補班', () => {
    const hourly = [10, 11, 12, 13].map((h) => ({ time: `${today}T${h}:00`, temp: 20, feels: null, rainProb: 0, rain: 0, humidity: 60, code: 1, gust: null, uv: h === 13 ? 2 : 6 }));
    const weather = { hourly, daily: [{ date: today, code: 1, max: 24, min: 18, rainProb: 0, rainSum: 0, gustMax: null, uvMax: 6.4, sunrise: '06:12', sunset: '17:05' }] };
    expect(formatLifeAnswer('uv', null, today, { place: '家', weather }).text).toBe('家今天紫外線最高 6（高）。10:00–13:00 出門記得防曬。');
    expect(formatLifeAnswer('uv', null, today, {}).text).toContain('還沒有紫外線');
    expect(formatLifeAnswer('sun', null, today, { weather }).text).toBe('今天日出 06:12、日落 17:05。');
    const alm = formatLifeAnswer('almanac', '2026-12-22', today, {});
    expect(alm.text).toMatch(/^12\/22農曆.+是冬至/);
    expect(alm.link.href).toBe('/life/almanac');
    expect(formatLifeAnswer('festival', null, '2026-12-11', { question: '過年是什麼時候' }).text).toBe('春節是 2/6（六），還有 57 天。');
    expect(formatLifeAnswer('festival', null, '2026-12-11', { question: '下一個節日' }).text).toMatch(/^接下來的節日：冬至 12\/22、/);
    const calendar = [
      { date: '2027-01-01', holiday: true, note: '開國紀念日' }, { date: '2027-01-02', holiday: true, note: '' }, { date: '2027-01-03', holiday: true, note: '' },
      { date: '2027-01-04', holiday: false, note: '' }, { date: '2027-01-09', holiday: false, note: '補行上班' },
    ];
    expect(formatLifeAnswer('holiday', null, '2026-12-11', { calendar }).text).toBe('下一個連假是開國紀念日，1/1–1/3 共 3 天；1/9（六）要補班。以人事行政總處公告為準。');
    expect(formatLifeAnswer('holiday', '2027-01-09', '2026-12-11', { calendar }).text).toBe('1/9（六）要上班（補行上班）。以人事行政總處公告為準。');
    expect(formatLifeAnswer('holiday', null, today, {}).text).toContain('還沒有今年的辦公日曆');
    expect(formatLifeAnswer('holiday', '2028-01-01', '2026-12-11', { calendar }).text).toContain('還沒有 2028 年的辦公日曆');
  });
});

it('舊對話的卡片（沒有新欄位）照樣顯示連動結果', () => {
  const d = device();
  const old: Card = { kind: 'asset_event', state: 'pending', fields: { item: '冷氣', quantity: '', unit: '', amount: '1800', store: '', date: today, eventType: 'maintenance', note: '' } };
  expect(cardEffects(d.s, old)[0]).toBe('記錄保養');
});
