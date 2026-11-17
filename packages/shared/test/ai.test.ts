import { describe, expect, it } from 'vitest';
import { benchmarkCases, emptyIntent, extractJson, intentSystemPrompt, parseIntentJson, ruleConfident, ruleParse, scoreIntent } from '../src/ai/intent';

describe('內建規則有把握才直接採用', () => {
  const today = '2026-11-16';
  const p = (s: string) => ruleParse(s, { today, items: ['衛生紙', '洗衣精'], assets: ['冷氣'] });
  it('意圖明確且必要欄位齊全', () => {
    expect(ruleConfident(p('用了 2 包衛生紙'))).toBe(true);
    expect(ruleConfident(p('洗衣精用完了'))).toBe(true);
    expect(ruleConfident(p('昨天在全聯買洗衣精 199 元'))).toBe(true);
    expect(ruleConfident(p('衛生紙還剩幾包'))).toBe(true);
    expect(ruleConfident(p('冷氣今天清洗濾網'))).toBe(true);
  });
  it('看不懂、分析類或缺必要欄位就不採用', () => {
    expect(ruleConfident(p('今天天氣不錯'))).toBe(false);
    expect(ruleConfident(p('這個月為什麼花這麼多'))).toBe(false);
    expect(ruleConfident(p('買了洗衣精'))).toBe(false); // 缺金額
    expect(ruleConfident({ ...emptyIntent('consume'), item: '衛生紙' })).toBe(false); // 缺數量
    expect(ruleConfident({ ...emptyIntent('discard'), quantity: 1, item: ' ' })).toBe(false);
    expect(ruleConfident({ ...emptyIntent('asset_event'), asset: '冷氣' })).toBe(false);
  });
});

describe('AI 意圖', () => {
  it('擷取被 Markdown 或說明包住的 JSON', () => {
    expect(extractJson('好的：```json\n{"intent":"consume","item":"衛生紙 {大}"}\n``` 以上')).toBe('{"intent":"consume","item":"衛生紙 {大}"}');
    expect(extractJson('沒有')).toBeNull();
  });

  it('不信任模型輸出：intent 不合法、缺欄位、日期錯誤都退回', () => {
    expect(parseIntentJson('{"intent":"buy","item":"x"}')).toMatchObject({ ok: false });
    expect(parseIntentJson('{"intent":"purchase","item":null}')).toEqual({ ok: false, reason: '缺少必要欄位 item' });
    expect(parseIntentJson('{"intent":"asset_event","asset":"冷氣","event_type":"clean"}')).toEqual({ ok: false, reason: '缺少必要欄位 event_type' });
    expect(parseIntentJson('{"intent":"consume","item":"牛奶","date":"昨天"}')).toMatchObject({ ok: false });
    const ok = parseIntentJson('{"intent":"purchase","item":"洗衣精","amount":"1,299元","quantity":null,"store":"null"}');
    expect(ok).toMatchObject({ ok: true, intent: { item: '洗衣精', amount: 1299, store: null } });
  });

  it('系統指令帶入今天與星期', () => {
    expect(intentSystemPrompt('2026-11-13')).toContain('今天是 2026-11-13（週五）');
  });

  it.each(['2026-11-13', '2026-11-14', '2026-11-16'])('內建規則：18 題測試集全對（%s）', (today) => {
    const fails = benchmarkCases(today).map((c) => ({ c, s: scoreIntent(c, ruleParse(c.input, { today })) })).filter((x) => !x.s.ok);
    expect(fails.map((f) => `${f.c.input} → ${f.s.wrong.join(',')}`)).toEqual([]);
  });

  it('內建規則：以家裡現有物品名稱比對', () => {
    const r = ruleParse('早上用掉兩捲廚房紙巾', { today: '2026-11-13', items: ['廚房紙巾', '紙巾'] });
    expect(r).toMatchObject({ intent: 'consume', item: '廚房紙巾', quantity: 2, unit: '捲' });
    expect(ruleParse('除濕機壞了', { today: '2026-11-13', assets: ['除濕機'] })).toMatchObject({ intent: 'asset_event', asset: '除濕機', eventType: 'repair' });
    expect(ruleParse('11/10 在屈臣氏買牙膏 2 條 158 元', { today: '2026-11-13' })).toMatchObject({ intent: 'purchase', item: '牙膏', quantity: 2, unit: '條', amount: 158, store: '屈臣氏', date: '2026-11-10' });
  });
});

describe('用完補登', () => {
  it('「X 用完了」：全部用完、物品在前、相對日期', () => {
    expect(ruleParse('洗衣精上週用完了', { today: '2026-11-14' })).toMatchObject({ intent: 'consume', item: '洗衣精', allUsed: true, date: '2026-11-07' });
    expect(ruleParse('衛生紙用完一包', { today: '2026-11-14' })).toMatchObject({ intent: 'consume', item: '衛生紙', quantity: 1, unit: '包' });
    expect(ruleParse('牙膏昨天用完', { today: '2026-11-14', items: ['牙膏'] })).toMatchObject({ intent: 'consume', item: '牙膏', allUsed: true, date: '2026-11-13' });
  });
});
