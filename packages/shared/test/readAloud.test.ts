import { describe, expect, it } from 'vitest';
import { INTENT_DEFS } from '../src/ai/intentCatalog';
import { intentSystemPrompt, parseIntentJson, ruleConfident, ruleParse } from '../src/ai/intent';
import { highlightReadable, magnifierZoom, READ_MIN_CHARS, readableLength, readableText, seeHearRule, spokenDates } from '../src/ai/readAloud';

const today = '2026-12-28';
const p = (s: string) => ruleParse(s, { today, items: ['衛生紙', '牛奶'] });

describe('#291 說法判斷', () => {
  it('念給我聽（≥5 句，目錄例句逐句驗證）', () => {
    const list = [...INTENT_DEFS.read_aloud.examples, '唸給我聽', '這封信寫什麼', '藥要怎麼吃', '讀出來給我聽', '幫我念一下這張', '這張紙上面寫了什麼'];
    expect(list.map((s) => [s, p(s).intent])).toEqual(list.map((s) => [s, 'read_aloud']));
    expect(ruleConfident(p('幫我念這張'))).toBe(true);
  });
  it('放大鏡（≥5 句）→ 開放大鏡畫面', () => {
    const list = ['字太小看不到', '放大鏡', '看不清楚這張', '幫我放大', '開放大鏡', '藥袋的字太小看不清楚', '這張看不清楚'];
    for (const s of list) expect([s, p(s)]).toMatchObject([s, { intent: 'navigate', target: 'magnifier' }]);
    expect(ruleConfident(p('放大鏡'))).toBe(true);
  });
  it('易混淆：目錄反例逐句驗證', () => {
    for (const c of INTENT_DEFS.read_aloud.confusions) expect([c.input, p(c.input).intent]).toEqual([c.input, c.intent]);
    expect(p('念一下今天行程')).toMatchObject({ intent: 'navigate', target: 'plans' });
    expect(p('打開掃描')).toMatchObject({ intent: 'navigate', target: 'scan' });
  });
  it('手機畫面看不清楚、字變小仍是手機設定（#289）', () => {
    for (const s of ['螢幕看不清楚', '字變好小', '手機的字太小看不到', '畫面看不清楚']) expect([s, p(s).intent]).toEqual([s, 'phone_check']);
    expect(seeHearRule('今天天氣如何')).toBeNull();
    expect(seeHearRule('拍照記效期')).toBeNull();
  });
  it('只用內建規則：系統指令不列 read_aloud，模型輸出也不接受', () => {
    expect(intentSystemPrompt(today)).not.toContain('read_aloud');
    expect(intentSystemPrompt(today)).toContain('magnifier');
  });
  it('模型輸出 navigate magnifier 可以解析', () => {
    expect(parseIntentJson('{"intent":"navigate","target":"magnifier"}')).toMatchObject({ ok: true, intent: { intent: 'navigate', target: 'magnifier' } });
  });
});

describe('#291 readableText：整理辨識文字', () => {
  it('合併斷行、句號分段', () => {
    expect(readableText(['親愛的用戶您好，本期', '電費共計 1,350 元。', '請於期限內繳納。'])).toEqual(['親愛的用戶您好，本期電費共計 1,350 元。', '請於期限內繳納。']);
  });
  it('英文斷行補空白', () => {
    expect(readableText(['Take one tablet', 'after meals.'])).toEqual(['Take one tablet after meals.']);
  });
  it('去掉條碼與雜訊符號，雜訊行把段落斷開', () => {
    expect(readableText(['王小明 先生', '4710088123456', '*** ---- ###', '每日三次 飯後', '|||| ////'])).toEqual(['王小明 先生', '每日三次 飯後']);
    expect(readableText(['AB12CD34EF56GH78', '用法：'])).toEqual(['用法：']);
  });
  it('多行字串也拆開', () => {
    expect(readableText(['第一行\n第二行。'])).toEqual(['第一行第二行。']);
  });
  it('民國與西元日期改成念法', () => {
    expect(spokenDates('調劑日期 115.12.01 回診 115/12/15')).toBe('調劑日期 115 年 12 月 1 日 回診 115 年 12 月 15 日');
    expect(spokenDates('繳費期限 2026-12-31')).toBe('繳費期限 2026 年 12 月 31 日');
    expect(spokenDates('115年01月05日')).toBe('115 年 1 月 5 日');
    expect(spokenDates('電話 02-2345-6789')).toBe('電話 02-2345-6789');
    expect(spokenDates('1.5 顆')).toBe('1.5 顆');
    expect(readableText(['有效期限 115.03.01'])).toEqual(['有效期限 115 年 3 月 1 日']);
  });
  it('字數太少要重拍', () => {
    expect(readableLength('*** 12')).toBe(2);
    expect(readableLength(readableText(['|||', '早']).join(''))).toBeLessThan(READ_MIN_CHARS);
    expect(readableLength('每日三次飯後')).toBeGreaterThanOrEqual(READ_MIN_CHARS);
  });
});

describe('#291 highlightReadable：重點加底色', () => {
  const marks = (s: string) => highlightReadable(s).filter((x) => x.mark).map((x) => x.text);
  it('用量、時段', () => {
    expect(marks('每日三次，每次 1 顆，飯後服用')).toEqual(['每日', '三次', '1 顆', '飯後']);
    expect(marks('睡前 2 包，糖漿 10cc')).toEqual(['睡前', '2 包', '10cc']);
    expect(marks('早晚各半顆')).toEqual(['早晚', '半顆']);
  });
  it('時間、日期、金額', () => {
    expect(marks('115 年 12 月 1 日 下午3點半 回診，掛號費 150 元')).toEqual(['115 年 12 月 1 日', '下午3點半', '150 元']);
    expect(marks('門診 08:30')).toEqual(['08:30']);
  });
  it('拼回去和原文一樣', () => {
    const s = '每 8 小時一次，每次 2 錠，共 7 天。';
    expect(highlightReadable(s).map((x) => x.text).join('')).toBe(s);
    expect(highlightReadable('沒有數字')).toEqual([{ text: '沒有數字', mark: false }]);
  });
});

describe('#291 放大鏡倍率', () => {
  it('換成相機 zoom（0～1），超過最大倍率用最大', () => {
    expect(magnifierZoom(1)).toBe(0);
    expect(magnifierZoom(2, 8)).toBe(0.571);
    expect(magnifierZoom(4, 8)).toBe(0.857);
    expect(magnifierZoom(8, 8)).toBe(1);
    expect(magnifierZoom(8, 5)).toBe(1);
    expect(magnifierZoom(2)).toBeCloseTo(0.556, 3);
  });
});
