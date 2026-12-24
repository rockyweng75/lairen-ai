import { describe, expect, it } from 'vitest';
import { cancelCommand, editCommand, followOn, listQuery, ruleParse, smallTalk, spendQuery, spendRange, splitCommands } from '../src';

const ctx = { today: '2026-12-21', items: ['衛生紙', '牛奶', '雞蛋', '洗衣精'], goals: ['日本旅遊'], assets: ['冷氣'], vehicles: ['家用車'] };
const p = (s: string) => ruleParse(s, ctx);

describe('查詢問句不產生確認卡', () => {
  it('開對應畫面', () => {
    const nav = (s: string) => p(s).target;
    expect(nav('今天要做什麼')).toBe('plans');
    expect(nav('明天有什麼行程')).toBe('plans');
    expect(nav('這週行程')).toBe('plans');
    expect(nav('待辦有哪些')).toBe('todos');
    expect(nav('採購清單有什麼')).toBe('shopping');
    expect(nav('要買什麼')).toBe('shopping');
    expect(nav('電費繳了沒')).toBe('bills');
    expect(nav('帳單什麼時候繳')).toBe('bills');
    expect(nav('下一筆帳單')).toBe('bills');
    // 固定支出（#81）與保固後來才有：問「要繳什麼」「保固什麼時候到期」也開對應畫面
    expect(nav('這週有什麼要繳的')).toBe('bills');
    expect(nav('這個月要繳什麼')).toBe('bills');
    expect(nav('看繳費')).toBe('bills');
    expect(nav('冷氣保固什麼時候到期')).toBe('due');
    expect(nav('車子什麼時候保養')).toBe('vehicle');
    expect(nav('冷氣多久沒洗了')).toBe('items');
    expect(nav('家裡有什麼快過期')).toBe('due');
    expect(nav('這個月花了多少')).toBe('report');
  });
  it('原本的寫入句不受影響', () => {
    expect(p('明天下午三點看牙醫').intent).toBe('plan_event');
    expect(p('繳了電話費').intent).toBe('bill');
    expect(p('提醒我每月 5 號繳房租').intent).toBe('bill');
    expect(p('日本旅遊存多少了').intent).toBe('goal');
    expect(p('衛生紙還剩多少').intent).toBe('query_stock');
    expect(p('明天會下雨嗎').intent).toBe('life_query');
  });
});

describe('更多說法', () => {
  it('物品＋金額是記採購；紅包與還款是收入；設幾分鐘是計時', () => {
    expect(p('牛奶 2 瓶 130')).toMatchObject({ intent: 'purchase', item: '牛奶', quantity: 2, amount: 130 });
    expect(p('全聯 衛生紙 199')).toMatchObject({ intent: 'purchase', item: '衛生紙', amount: 199, store: '全聯' });
    expect(p('一盒雞蛋 75')).toMatchObject({ intent: 'purchase', item: '雞蛋', amount: 75 });
    expect(p('媽媽給紅包 2000')).toMatchObject({ intent: 'ledger_entry', entryType: 'Income' });
    expect(p('給媽媽紅包 2000')).toMatchObject({ intent: 'ledger_entry', entryType: 'Expense' });
    expect(p('還我 500')).toMatchObject({ entryType: 'Income' });
    expect(p('幫我設 10 分鐘')).toMatchObject({ intent: 'tool', tool: 'timer', minutes: 10 });
    expect(p('10 分鐘後叫我')).toMatchObject({ tool: 'timer', minutes: 10 });
  });
});

describe('日期與紀念日說法（第二十八輪）', () => {
  it('週末、下週末、明年', () => {
    // 2026-12-21 是週一
    expect(p('週末去露營')).toMatchObject({ intent: 'plan_event', date: '2026-12-26', title: '去露營' });
    expect(p('下週末回娘家')).toMatchObject({ intent: 'plan_event', date: '2027-01-02', title: '回娘家' });
    expect(p('哥哥下週末回來吃飯')).toMatchObject({ intent: 'meal_rsvp', date: '2027-01-02' });
    expect(p('明年 1/1 跨年')).toMatchObject({ intent: 'plan_event', date: '2027-01-01', title: '跨年' });
    expect(ruleParse('明年 3/14 回老家', { ...ctx, today: '2026-01-05' })).toMatchObject({ date: '2027-03-14', title: '回老家' });
  });
  it('「結婚 10 週年 3/14」是每年的紀念日，不是記帳 10 元', () => {
    expect(p('結婚 10 週年 3/14')).toMatchObject({ intent: 'plan_event', repeat: 'Yearly', date: '2027-03-14', title: '結婚 10 週年' });
  });
  it('已登錄的設備「洗好了」記保養；「上次加油什麼時候」是查詢', () => {
    expect(p('冷氣洗好了 1800')).toMatchObject({ intent: 'asset_event', asset: '冷氣', eventType: 'maintenance', amount: 1800 });
    expect(p('洗好衣服了').intent).not.toBe('asset_event');
    expect(p('上次加油什麼時候')).toMatchObject({ intent: 'navigate', target: 'vehicle' });
    expect(p('上次保養是哪天')).toMatchObject({ intent: 'navigate', target: 'vehicle' });
  });
  it('「空氣品質」「雞蛋放哪裡」；歸還只認已加入的親友圈', () => {
    expect(p('空氣品質')).toMatchObject({ intent: 'life_query', topic: 'air' });
    expect(p('雞蛋放哪裡')).toMatchObject({ intent: 'query_stock', item: '雞蛋' });
    const c = { ...ctx, circles: ['王大哥'] };
    expect(ruleParse('把梯子還給王大哥', c)).toMatchObject({ intent: 'circle_lend', item: '梯子', circle: '王大哥', direction: 'return' });
    expect(ruleParse('王大哥把電鑽還回來了', c)).toMatchObject({ intent: 'circle_lend', item: '電鑽', circle: '王大哥', direction: 'return' });
    expect(ruleParse('錢還給媽媽了', c).intent).not.toBe('circle_lend');
  });
  it('第三十輪：天氣、交通、設備問句與標題', () => {
    expect(p('明天會冷嗎')).toMatchObject({ intent: 'life_query', topic: 'weather' });
    expect(p('高鐵時刻')).toMatchObject({ intent: 'life_query', topic: 'rail' });
    expect(p('公車還有多久')).toMatchObject({ intent: 'life_query', topic: 'bus' });
    expect(p('冰箱什麼時候買的')).toMatchObject({ intent: 'navigate', target: 'items' });
    expect(p('冷氣該洗了嗎')).toMatchObject({ intent: 'navigate', target: 'items' });
    expect(p('衛生紙還能用多久')).toMatchObject({ intent: 'query_stock', item: '衛生紙' });
    expect(p('發起調查')).toMatchObject({ intent: 'navigate', target: 'polls' });
    expect(p('驗車 450')).toMatchObject({ intent: 'ledger_entry', category: 'transport' });
    expect(p('我們的結婚紀念日是 11/11')).toMatchObject({ intent: 'plan_event', title: '結婚紀念日', repeat: 'Yearly' });
    expect(p('我的生日 3/3').title).toBe('我的生日');
  });
  it('第三十一輪：車輛保養里程、月日有空格、發票連假保固問句', () => {
    expect(p('保養 3500 里程 50000')).toMatchObject({ intent: 'vehicle_event', recordType: 'Service', amount: 3500, odometer: 50000 });
    expect(p('保費每年 3 月 15 號')).toMatchObject({ intent: 'bill', date: '2027-03-15', repeat: 'Yearly' });
    expect(p('12 / 31 跨年')).toMatchObject({ intent: 'plan_event', date: '2026-12-31', title: '跨年' });
    expect(p('計程車 230 12/3')).toMatchObject({ intent: 'ledger_entry', title: '計程車', amount: 230, date: '2026-12-03' });
    expect(p('車子下次保養')).toMatchObject({ intent: 'navigate', target: 'vehicle' });
    expect(p('統一發票中了沒')).toMatchObject({ intent: 'life_query', topic: 'invoice' });
    expect(p('下一個連假')).toMatchObject({ intent: 'life_query', topic: 'holiday' });
    expect(p('冰箱的保固')).toMatchObject({ intent: 'navigate', target: 'due' });
  });
  it('第三十二輪：問句不建行程或待辦', () => {
    expect(p('明天上班嗎')).toMatchObject({ intent: 'life_query', topic: 'suspension', date: '2026-12-22' });
    expect(p('明天要開會嗎').intent).not.toBe('plan_event');
    expect(p('待辦 有哪些')).toMatchObject({ intent: 'navigate', target: 'todos' });
    expect(p('空氣好不好')).toMatchObject({ intent: 'life_query', topic: 'air' });
  });
  it('第三十三輪：公升寫在後面、外面冷嗎、吃啥', () => {
    expect(p('加油 1100 公升 35')).toMatchObject({ intent: 'vehicle_event', recordType: 'Fuel', amount: 1100, liters: 35 });
    expect(p('加了 30 公升 900')).toMatchObject({ amount: 900, liters: 30 });
    expect(p('外面冷嗎')).toMatchObject({ intent: 'life_query', topic: 'weather' });
    expect(p('晚餐吃啥')).toMatchObject({ intent: 'tool', tool: 'dinner' });
  });
  it('第三十四輪：記帳分類跟上家計簿細分（居住、電信網路、保險、稅費、教育）；清單加', () => {
    const c = (s: string) => p(s).category;
    expect(c('房租 18000')).toBe('housing');
    expect(c('電話費 899')).toBe('telecom');
    expect(c('保費 12000')).toBe('insurance');
    expect(c('房屋稅 3200')).toBe('tax');
    expect(c('學費 30000')).toBe('education');
    expect(c('中餐 150')).toBe('dining');
    expect(c('退稅 5000')).toBe('otherInc');
    expect(p('清單加牛奶')).toMatchObject({ intent: 'shopping_add', item: '牛奶' });
  });
  it('第三十六輪：根、粒、雙單位；爛了丟三根；發票號碼', () => {
    const q = { ...ctx, items: ['香蕉', '蔥'] };
    expect(ruleParse('香蕉爛了丟三根', q)).toMatchObject({ intent: 'discard', item: '香蕉', quantity: 3, unit: '根' });
    expect(ruleParse('丟掉 2 根香蕉', q)).toMatchObject({ intent: 'discard', quantity: 2, unit: '根' });
    expect(ruleParse('用了 2 根蔥', q)).toMatchObject({ intent: 'consume', item: '蔥', quantity: 2, unit: '根' });
    expect(p('發票號碼')).toMatchObject({ intent: 'life_query', topic: 'invoice' });
  });
  it('第三十七輪：個人帳的個不是單位、時段＋不吃、加入採購在前、路上買', () => {
    expect(p('午餐 135 個人帳')).toMatchObject({ intent: 'ledger_entry', amount: 135, personal: true });
    expect(p('今晚不吃')).toMatchObject({ intent: 'meal_rsvp', attend: false, meal: 'dinner' });
    expect(p('明天中午不回家')).toMatchObject({ intent: 'meal_rsvp', attend: false, meal: 'lunch', date: '2026-12-22' });
    expect(p('加入採購 洗衣精')).toMatchObject({ intent: 'shopping_add', item: '洗衣精' });
    expect(p('回家路上買牛奶')).toMatchObject({ intent: 'shopping_add', item: '牛奶' });
    expect(p('紫外線指數')).toMatchObject({ intent: 'life_query', topic: 'uv' });
  });
  it('第三十八輪：寒流、清明連假', () => {
    expect(p('明天有寒流嗎')).toMatchObject({ intent: 'life_query', topic: 'weather' });
    expect(p('清明連假')).toMatchObject({ intent: 'life_query', topic: 'holiday' });
  });
  it('第四十一輪：設備登錄名較長（客廳冷氣）也能用「冷氣洗好了」', () => {
    const q = { ...ctx, assets: ['客廳冷氣'] };
    expect(ruleParse('冷氣洗好了 1800', q)).toMatchObject({ intent: 'asset_event', asset: '客廳冷氣', eventType: 'maintenance', amount: 1800 });
    expect(ruleParse('洗好衣服了', q).intent).not.toBe('asset_event');
  });
});

describe('對話輔助', () => {
  it('閒聊', () => {
    expect(smallTalk('謝謝')).toBe('thanks');
    expect(smallTalk('謝謝你的幫忙')).toBe('thanks');
    expect(smallTalk('嗨')).toBe('hello');
    expect(smallTalk('你會做什麼')).toBe('help');
    expect(smallTalk('掰掰')).toBe('bye');
    expect(smallTalk('謝謝，幫我記午餐 120')).toBeNull();
  });
  it('「那牛奶呢？」沿用上一句', () => {
    expect(followOn(p('衛生紙還剩多少'), '那牛奶呢', ctx)).toMatchObject({ intent: 'query_stock', item: '牛奶' });
    expect(followOn(p('今天會下雨嗎'), '明天呢?', ctx)).toMatchObject({ intent: 'life_query', topic: 'rain', date: '2026-12-22' });
    expect(followOn(p('午餐 120'), '晚餐呢', ctx)).toBeNull();
    expect(followOn(p('衛生紙還剩多少'), '衛生紙用完了', ctx)).toBeNull();
  });
  it('修改與取消上一張卡片', () => {
    expect(editCommand('改成 150', ctx.today)).toEqual({ amount: 150 });
    expect(editCommand('不對,是 200', ctx.today)).toEqual({ amount: 200 });
    expect(editCommand('日期改昨天', ctx.today)).toEqual({ date: '2026-12-20' });
    expect(editCommand('改成明天', ctx.today)).toEqual({ date: '2026-12-22' });
    expect(editCommand('數量改 3 瓶', ctx.today)).toEqual({ quantity: 3, unit: '瓶' });
    expect(editCommand('午餐 120', ctx.today)).toBeNull();
    expect(cancelCommand('剛剛那筆刪掉')).toBe(true);
    expect(cancelCommand('取消剛剛那筆')).toBe(true);
    expect(cancelCommand('取消')).toBe(false);
  });
  it('一句多筆', () => {
    expect(splitCommands('買了牛奶 65 和雞蛋 80', ctx)).toEqual(['買了牛奶 65', '買了雞蛋 80']);
    expect(splitCommands('在全聯買了牛奶 65、雞蛋 80', ctx)).toEqual(['在全聯買了牛奶 65', '在全聯買了雞蛋 80']);
    expect(splitCommands('午餐 120 晚餐 200', ctx)).toEqual(['午餐 120', '晚餐 200']);
    expect(splitCommands('昨天午餐 120,晚餐 200', ctx)).toEqual(['昨天午餐 120', '昨天 晚餐 200']);
    expect(splitCommands('記得買牛奶和雞蛋', ctx)).toEqual(['記得買牛奶', '記得買雞蛋']);
    expect(splitCommands('牛奶和雞蛋用完了', ctx)).toEqual(['牛奶用完了', '雞蛋用完了']);
    // 一筆金額、人名並列：不拆
    expect(splitCommands('買了牛奶和雞蛋 145', ctx)).toEqual(['買了牛奶和雞蛋 145']);
    expect(splitCommands('帶小明和小華去看牙醫', ctx)).toEqual(['帶小明和小華去看牙醫']);
  });
  it('花費與清單查詢', () => {
    expect(spendQuery('我今天花了多少')).toEqual({ range: 'today', type: 'Expense' });
    expect(spendQuery('本月支出')).toEqual({ range: 'month', type: 'Expense' });
    expect(spendQuery('上個月收入多少')).toEqual({ range: 'lastMonth', type: 'Income' });
    expect(spendQuery('牛奶多少錢')).toBeNull();
    expect(spendQuery('日本旅遊存了多少')).toBeNull();
    expect(spendRange('lastMonth', '2026-01-15')).toMatchObject({ from: '2025-12-01', to: '2025-12-31' });
    expect(spendRange('week', '2026-12-23')).toMatchObject({ from: '2026-12-21', to: '2026-12-23' });
    expect(listQuery('家裡有什麼快過期')).toEqual({ kind: 'expiring' });
    expect(listQuery('什麼快用完了')).toEqual({ kind: 'low' });
    expect(listQuery('冰箱裡有什麼')).toEqual({ kind: 'location', place: '冰箱' });
    expect(listQuery('保固快到期的有哪些')).toBeNull();
  });
});
