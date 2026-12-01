import { APP_NAME, applyOp, DEFAULT_PERSONA, emptyMaterialized, HlcClock, ruleParse, type Op } from '@home/shared';
import { respond } from '../src/data/assistant';
import { mutations, type Mutation } from '../src/data/mutations';
import { budgetNotice, cardSummary, decorateReply } from '../src/data/persona';
import type { SyncState } from '../src/data/sync';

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
const p = DEFAULT_PERSONA;

describe('＃113 管家語氣套在回覆', () => {
  it('確認卡開頭句取代「幫你整理成…」；關閉後一般語氣', () => {
    const d = device();
    const intent = ruleParse('午餐 150', { today });
    const reply = respond(d.s, intent, today);
    expect(cardSummary(reply.card!)).toBe('午餐 NT$ 150');
    expect(decorateReply(p, intent, reply, null, 0).text).toBe('遵命。午餐 NT$ 150，請您過目。');
    expect(decorateReply({ ...p, address: '主子' }, intent, reply, null, 0).text).toBe('遵命。午餐 NT$ 150，請主子過目。');
    expect(decorateReply({ ...p, on: false }, intent, reply, null, 0).text).toBe('午餐 NT$ 150，請確認。');
  });
  it('外部指令、低庫存、聽不懂', () => {
    const d = device();
    const intent = ruleParse('午餐 150', { today });
    expect(decorateReply(p, intent, { ...respond(d.s, intent, today), external: true }, null, 0).text).toBe('小的已備好午餐 NT$ 150，請到來人過目後確認。');
    expect(decorateReply(p, ruleParse('衛生紙還剩幾包', { today }), { text: '衛生紙還有 2 包。', lowStock: { name: '衛生紙', left: '2 包' } }, null, 0).text).toBe('稟報，衛生紙只剩 2 包，要差人去買嗎？衛生紙還有 2 包。');
    const unknown = decorateReply(p, ruleParse('講個笑話', { today }), respond(d.s, ruleParse('講個笑話', { today }), today), null, 0).text;
    expect(unknown.startsWith('小的愚鈍，您是要記帳還是查庫存？\n我可以幫你')).toBe(true);
  });
  it('嚴肅情境（上鎖、送出同意）不加幽默句；不連續重複', () => {
    expect(decorateReply(p, null, { text: '家計簿已上鎖。', locked: { module: 'ledger', question: 'x', state: 'pending' } }, null, 0).text).toBe('家計簿已上鎖。');
    expect(decorateReply(p, null, { text: '要送出嗎？', consent: { question: 'q', summary: 's', state: 'pending' } }, null, 0).text).toBe('要送出嗎？');
    const d = device();
    const intent = ruleParse('午餐 150', { today });
    const reply = respond(d.s, intent, today);
    const a = decorateReply(p, intent, reply, null, 0);
    const b = decorateReply(p, intent, reply, a.line, 0);
    expect(b.line).not.toBe(a.line);
  });
  it('分類預算用了八成以上才提醒', () => {
    const d = device();
    d.run(mutations.setBudgets('2026-11', { dining: 1000 }));
    d.run(mutations.addEntry({ type: 'Expense', amount: 600, date: today, category: 'dining', paymentMethod: 'Cash', note: '', source: 'Manual', sourceRefId: null }, null) as Mutation);
    expect(budgetNotice(p, d.s, 'dining', '2026-11', 100)).toBeNull();
    expect(budgetNotice(p, d.s, 'dining', '2026-11', 250)).toBe('容小的提醒，餐飲這個月已用了八成。');
    expect(budgetNotice(p, d.s, 'transport', '2026-11', 999)).toBeNull();
  });
});

it('＃113 啟動器名稱「來人啊」，品牌名稱仍是「來人 AI」', () => {
  expect(require('../app.json').expo.name).toBe('來人啊');
  expect(APP_NAME).toBe('來人 AI');
});
