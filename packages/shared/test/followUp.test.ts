import { describe, expect, it } from 'vitest';
import { fillFollowUp, followUpFor, fragmentIntent, ruleParse, type Intent } from '../src';

const ctx = { today: '2026-12-21', items: ['衛生紙', '牛奶'], goals: ['日本旅遊'], contacts: ['媽媽', '陳師傅'], assets: ['冷氣'] };
const first = (s: string): Intent => { const r = ruleParse(s, ctx); return r.intent === 'unknown' ? fragmentIntent(s, ctx.today) ?? r : r; };
const talk = (a: string, b: string) => {
  const f = followUpFor(first(a), a, ctx);
  if (!f) throw new Error(`沒有追問：${a}`);
  return { f, r: fillFollowUp(f, b, ctx) };
};

describe('追問：片段猜意圖', () => {
  it('只說片段', () => {
    expect(fragmentIntent('午餐', ctx.today)).toMatchObject({ intent: 'ledger_entry', category: 'dining', title: '午餐' });
    expect(fragmentIntent('繳費', ctx.today)).toMatchObject({ intent: 'bill' });
    expect(fragmentIntent('繳費', ctx.today)?.title).toBeFalsy();
    expect(fragmentIntent('繳電費', ctx.today)).toMatchObject({ intent: 'bill', title: '電費' });
    expect(fragmentIntent('打給', ctx.today)).toMatchObject({ intent: 'contact_action', channel: 'call' });
    expect(fragmentIntent('傳LINE給', ctx.today)).toMatchObject({ intent: 'contact_action', channel: 'line' });
    expect(fragmentIntent('存錢', ctx.today)).toMatchObject({ intent: 'goal', goalAction: 'deposit' });
    expect(fragmentIntent('提醒我', ctx.today)).toMatchObject({ intent: 'todo' });
    expect(fragmentIntent('明天', ctx.today)).toMatchObject({ intent: 'todo', date: '2026-12-22' });
    expect(fragmentIntent('買了', ctx.today)).toMatchObject({ intent: 'purchase' });
    expect(fragmentIntent('講個笑話', ctx.today)).toBeNull();
    expect(fragmentIntent('衛生紙', ctx.today)).toBeNull();
  });
});

describe('追問：下一句補上', () => {
  it('金額、數量', () => {
    expect(talk('買了衛生紙', '199').r).toMatchObject({ kind: 'filled', intent: { intent: 'purchase', item: '衛生紙', amount: 199 } });
    expect(talk('午餐', '一百二').r).toMatchObject({ kind: 'filled', intent: { amount: 120 } });
    expect(talk('牛奶用了', '全部用完').r).toMatchObject({ kind: 'filled', intent: { allUsed: true } });
    expect(talk('牛奶用了', '兩瓶').r).toMatchObject({ kind: 'filled', intent: { quantity: 2, unit: '瓶' } });
    expect(talk('加油', '1200')).toMatchObject({ f: { question: '加油多少錢？', optional: true }, r: { intent: { amount: 1200 } } });
    expect(talk('存錢', '3000')).toMatchObject({ f: { question: '要存多少到「日本旅遊」？' }, r: { intent: { goalAction: 'deposit', amount: 3000 } } });
  });
  it('名稱、對象、帳單', () => {
    expect(talk('買了', '衛生紙 199').r).toMatchObject({ kind: 'filled', intent: { item: '衛生紙', amount: 199 } });
    expect(talk('買了', '電池').r).toMatchObject({ kind: 'filled', intent: { item: '電池' } });
    expect(talk('打給', '媽媽').r).toMatchObject({ kind: 'filled', intent: { contact: '媽媽' } });
    expect(talk('繳費', '台電').r).toMatchObject({ kind: 'filled', intent: { title: '電費' } });
    expect(talk('繳電費', '已經繳了').r).toMatchObject({ kind: 'filled', intent: { billAction: 'paid' } });
    expect(talk('繳電費', '每月 20 號').r).toMatchObject({ kind: 'filled', intent: { billAction: 'remind', dueDay: 20 } });
  });
  it('和原本那句合起來', () => {
    expect(talk('提醒我', '倒垃圾').r).toMatchObject({ kind: 'filled', intent: { intent: 'todo', title: '倒垃圾' } });
    expect(talk('明天', '下午三點看牙醫').r).toMatchObject({ kind: 'filled', intent: { intent: 'plan_event', date: '2026-12-22', time: '15:00', title: '看牙醫' } });
  });
  it('不用填、算了、新指令', () => {
    expect(talk('買了衛生紙', '不用填').r).toMatchObject({ kind: 'skip', intent: { item: '衛生紙' } });
    expect(talk('午餐', '算了').r).toEqual({ kind: 'cancel' });
    expect(talk('午餐', '晚餐 250').r).toMatchObject({ kind: 'filled', intent: { title: '晚餐', amount: 250 } });
    expect(talk('買了衛生紙', '牛奶還剩多少').r).toEqual({ kind: 'new' });
  });
  it('說得完整就不追問', () => {
    for (const s of ['午餐 120', '昨天在全聯買了洗衣精 199 元', '打給媽媽', '繳了電話費', '牛奶用完了']) expect(followUpFor(first(s), s, ctx)).toBeNull();
  });
});
