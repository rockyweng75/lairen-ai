import { describe, expect, it } from 'vitest';
import { BUTLER_LINES, butlerLine, DEFAULT_PERSONA, greeting, greetSlot, GREETINGS, isSerious, normalizePersona, percentText, pickLine, SHORT_GREETING, withAddress } from '../src/ai/persona';

const p = DEFAULT_PERSONA;
const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

describe('#113 招呼', () => {
  it('選句不連續重複', () => {
    let last: string | null = null;
    for (let i = 0; i < 50; i++) {
      const g = greeting(p, { hour: 15, nowMs: i * 10 * 60_000, lastAt: null, last, rand: (i * 0.37) % 1 });
      expect(g.line).not.toBe(last);
      last = g.line;
    }
    expect(pickLine(['a', 'b'], 'a', 0.99)).toBe('b');
    expect(pickLine(['a'], 'a', 0.5)).toBe('a');
  });
  it('依時段變化', () => {
    expect(greetSlot(7)).toBe('morning');
    expect(greetSlot(12)).toBe('meal');
    expect(greetSlot(18)).toBe('meal');
    expect(greetSlot(23)).toBe('late');
    expect(greetSlot(3)).toBe('late');
    expect(greetSlot(15)).toBe('day');
    // 深夜的句子只在深夜出現
    const late = new Set(GREETINGS.late);
    const seen = new Set(Array.from({ length: 40 }, (_, i) => greeting(p, { hour: 15, nowMs: 0, lastAt: null, last: null, rand: i / 40 }).line));
    expect([...seen].some((x) => late.has(x))).toBe(false);
    const night = new Set(Array.from({ length: 40 }, (_, i) => greeting(p, { hour: 23, nowMs: 0, lastAt: null, last: null, rand: i / 40 }).line));
    expect([...night].some((x) => late.has(x))).toBe(true);
  });
  it('連續開啟縮短為「在。」', () => {
    expect(greeting(p, { hour: 15, nowMs: 60_000, lastAt: 0, last: null, rand: 0 }).text).toBe(SHORT_GREETING);
    expect(greeting(p, { hour: 15, nowMs: 10 * 60_000, lastAt: 0, last: null, rand: 0 }).text).not.toBe(SHORT_GREETING);
  });
  it('自訂口頭禪與稱呼替換', () => {
    const mine = { ...p, address: '主子', customGreetings: ['阿福來也'] };
    const all = new Set(Array.from({ length: 60 }, (_, i) => greeting(mine, { hour: 15, nowMs: 0, lastAt: null, last: null, rand: i / 60 }).text));
    expect(all.has('阿福來也')).toBe(true);
    expect(all.has('主子請吩咐。')).toBe(true);
    expect([...all].some((x) => x.includes('{您}'))).toBe(false);
    expect(withAddress('{您}請吩咐。', '  ')).toBe('您請吩咐。');
    expect(withAddress('{您}請吩咐。', '老爺\n')).toBe('老爺請吩咐。');
  });
  it('關閉管家語氣：一般語氣', () => {
    expect(greeting({ ...p, on: false }, { hour: 15, nowMs: 0, lastAt: null, last: null, rand: 0 }).text).toBe('請說。');
  });
});

describe('#113 管家語氣回覆', () => {
  it('情境句與內容替換', () => {
    expect(butlerLine(p, 'pending', { x: '午餐 NT$ 150' }, { rand: 0 })?.text).toBe('遵命。午餐 NT$ 150，請您過目。');
    expect(butlerLine(p, 'lowStock', { x: '衛生紙', n: '2 包' }, { rand: 0 })?.text).toBe('稟報，衛生紙只剩 2 包，要差人去買嗎？');
    expect(butlerLine(p, 'overBudget', { x: '餐飲', p: percentText(0.82) }, { rand: 0 })?.text).toBe('容小的提醒，餐飲這個月已用了八成。');
    expect(butlerLine(p, 'external', { x: '午餐 NT$ 150' })?.text).toBe('小的已備好午餐 NT$ 150，請到來人過目後確認。');
    expect(butlerLine({ ...p, address: '夫人' }, 'unknown', {}, { rand: 0 })?.text).toBe('小的愚鈍，夫人是要記帳還是查庫存？');
  });
  it('嚴肅情境不出現幽默句', () => {
    for (const s of ['error', 'delete', 'fraud', 'security', 'locked', 'consent'] as const) {
      expect(isSerious(s)).toBe(true);
      expect(butlerLine(p, s, { x: 'x' })).toBeNull();
      expect(butlerLine({ ...p, on: false }, s, { x: 'x' })).toBeNull();
    }
  });
  it('關閉後一般語氣', () => {
    expect(butlerLine({ ...p, on: false }, 'pending', { x: '午餐 NT$ 150' })?.text).toBe('午餐 NT$ 150，請確認。');
    expect(butlerLine({ ...p, on: false }, 'unknown')?.text).toBe('沒有聽懂。');
  });
  it('回覆句不連續重複、不用 emoji、句子短', () => {
    let last: string | null = null;
    for (let i = 0; i < 20; i++) { const r = butlerLine(p, 'pending', { x: 'x' }, { last, rand: (i * 0.61) % 1 })!; expect(r.line).not.toBe(last); last = r.line; }
    for (const pool of [...Object.values(BUTLER_LINES), ...Object.values(GREETINGS)]) for (const s of pool!) { expect(emoji.test(s)).toBe(false); expect(s.length).toBeLessThanOrEqual(30); }
  });
  it('設定正規化（本機）', () => {
    expect(normalizePersona(null)).toEqual(DEFAULT_PERSONA);
    expect(normalizePersona({ on: false, address: '很長很長很長很長的稱呼', customGreetings: ['  ', '來也', 1 as never] })).toEqual({ on: false, address: '很長很長很長很長', customGreetings: ['來也'] });
  });
});
