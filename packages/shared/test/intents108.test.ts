import { describe, expect, it } from 'vitest';
import { INTENT_DEFS, INTENTS, helpText, intentModuleKey, intentSystemPrompt, parseIntentJson, quickCommandsFor, ruleConfident, ruleParse, futureDate, timeOf, ruleSuggestions, pickItem } from '../src/ai/intent';
import { cnAmount, normalize } from '../src/ai/intentText';
import { canonicalOf, STORE_ALIASES } from '../src/ai/intentText';
import { matchContactName } from '../src/contacts';
import { goalDate } from '../src/ai/intentRules';

const today = '2026-11-28'; // 週六
const ctx = { today, items: ['衛生紙', '洗衣精', '鮮奶', '電鑽', '梯子', '帳篷', '醬油', '牛奶', '吐司', '優格', '蘋果', '香蕉', '電池', '米'], assets: ['冷氣', '冰箱', '洗衣機', '除濕機', '淨水器'], vehicles: ['家用車'], circles: ['王家', '小陳家'] };
const p = (s: string) => ruleParse(s, ctx);

describe('#108 每個意圖的例句（≥5 正例）都判對，且內建規則有把握', () => {
  for (const def of Object.values(INTENT_DEFS)) {
    it(`${def.kind}（${def.label}）`, () => {
      expect(def.examples.length).toBeGreaterThanOrEqual(5);
      const wrong = def.examples.map((s) => [s, p(s).intent] as const).filter(([, got]) => got !== def.kind);
      expect(wrong).toEqual([]);
    });
  }
});

describe('#108 易混淆反例', () => {
  const cases = Object.values(INTENT_DEFS).flatMap((d) => d.confusions);
  it.each(cases)('$input → $intent', ({ input, intent }) => {
    expect(p(input).intent).toBe(intent);
  });
  it('指定的對照句', () => {
    expect(p('電費 1350')).toMatchObject({ intent: 'ledger_entry', amount: 1350, category: 'utility' });
    expect(p('繳了電話費')).toMatchObject({ intent: 'bill', billAction: 'paid', title: '電話費' });
    expect(p('加油')).toMatchObject({ intent: 'vehicle_event', recordType: 'Fuel' });
    expect(p('明天要買牛奶')).toMatchObject({ intent: 'shopping_add', item: '牛奶' });
  });
});

describe('加入採購與待辦', () => {
  it('加入採購：品項、數量；已經買了仍是記採購', () => {
    expect(p('要買衛生紙兩包')).toMatchObject({ intent: 'shopping_add', item: '衛生紙', quantity: 2, unit: '包' });
    expect(p('把洗衣精加到採購清單')).toMatchObject({ intent: 'shopping_add', item: '洗衣精' });
    expect(p('採購清單加雞蛋')).toMatchObject({ intent: 'shopping_add', item: '雞蛋' });
    expect(p('醬油快沒了')).toMatchObject({ intent: 'shopping_add', item: '醬油' });
    expect(p('下班順便買吐司')).toMatchObject({ intent: 'shopping_add', item: '吐司' });
    expect(p('要買什麼').intent).not.toBe('shopping_add');
    expect(p('買了牛奶兩瓶 130 元').intent).toBe('purchase');
    expect(ruleConfident(p('記得買牛奶'))).toBe(true);
  });
  it('待辦：標題、日期、重複；有幾點是行程', () => {
    expect(p('提醒我倒垃圾')).toMatchObject({ intent: 'todo', title: '倒垃圾', date: null, repeat: 'None' });
    expect(p('別忘了明天收包裹')).toMatchObject({ intent: 'todo', title: '收包裹', date: '2026-11-29' });
    expect(p('待辦：換床單')).toMatchObject({ intent: 'todo', title: '換床單' });
    expect(p('提醒我每週三倒資源回收')).toMatchObject({ intent: 'todo', repeat: 'Weekly' });
    expect(p('提醒我換機油').intent).toBe('todo');
    expect(p('提醒我明天下午三點看牙醫').intent).toBe('plan_event');
    expect(ruleConfident(p('提醒我倒垃圾'))).toBe(true);
  });
  it('開新畫面：寵物、吃飯、目標、固定支出；「去吃飯」不是開畫面', () => {
    expect(p('開寵物')).toMatchObject({ intent: 'navigate', target: 'pet' });
    expect(p('看菜單')).toMatchObject({ intent: 'navigate', target: 'meals' });
    expect(p('打開存錢目標')).toMatchObject({ intent: 'navigate', target: 'goals' });
    expect(p('看固定支出')).toMatchObject({ intent: 'navigate', target: 'bills' });
    expect(p('開出席調查')).toMatchObject({ intent: 'navigate', target: 'polls' });
    expect(p('去掃描')).toMatchObject({ intent: 'navigate', target: 'scan' });
    expect(p('去吃飯').intent).not.toBe('navigate');
    expect(intentModuleKey({ intent: 'navigate', target: 'pet' })).toBe('pet');
  });
  it('開家庭訊息（issue 104-A）；「傳訊息給媽媽」仍是聯絡', () => {
    expect(p('開家庭訊息')).toMatchObject({ intent: 'navigate', target: 'messages' });
    expect(p('看訊息')).toMatchObject({ intent: 'navigate', target: 'messages' });
    expect(p('傳訊息給媽媽').intent).toBe('contact_action');
    expect(intentModuleKey({ intent: 'navigate', target: 'messages' })).toBeNull();
    expect(parseIntentJson('{"intent":"navigate","target":"messages"}')).toMatchObject({ ok: true, intent: { target: 'messages' } });
  });
  it('線上模型輸出：新意圖的必要欄位', () => {
    expect(parseIntentJson('{"intent":"shopping_add","item":"牛奶","quantity":2,"unit":"瓶"}')).toMatchObject({ ok: true, intent: { item: '牛奶', quantity: 2 } });
    expect(parseIntentJson('{"intent":"todo","title":"倒垃圾","date":null}')).toMatchObject({ ok: true, intent: { title: '倒垃圾' } });
    expect(parseIntentJson('{"intent":"todo"}').ok).toBe(false);
    expect(parseIntentJson('{"intent":"navigate","target":"pet"}')).toMatchObject({ ok: true, intent: { target: 'pet' } });
    expect(intentSystemPrompt(today)).toContain('shopping_add');
  });
});

describe('沒有 AI 模型：同義詞與建議說法', () => {
  it('物品同義說法對到家裡登記的名稱', () => {
    expect(pickItem('面紙', ['衛生紙', '牛奶'])).toBe('衛生紙');
    expect(pickItem('蛋糕', ['雞蛋'])).toBeNull();
    const home = ['白米', '砂糖', '尿布', '寵物尿布墊', '貓砂', '食用油', '廚房紙巾', '洗手乳', '濾心'];
    expect(pickItem('米快沒了', home)).toBe('白米');
    expect(pickItem('買米', home)).toBe('白米');
    expect(pickItem('米粉', home)).toBeNull();
    expect(pickItem('糖果', home)).toBeNull();
    expect(pickItem('尿布墊用完了', home)).toBe('寵物尿布墊');
    expect(pickItem('紙尿褲', home)).toBe('尿布');
    expect(pickItem('豆腐砂', home)).toBe('貓砂');
    expect(pickItem('沙拉油還有嗎', home)).toBe('食用油');
    expect(pickItem('擦手紙', home)).toBe('廚房紙巾');
    expect(pickItem('洗手液', home)).toBe('洗手乳');
    expect(pickItem('濾芯', home)).toBe('濾心');
    expect(p('面紙還有幾包')).toMatchObject({ intent: 'query_stock', item: '衛生紙' });
    expect(p('鮮乳用完了')).toMatchObject({ intent: 'consume', item: '鮮奶' });
    expect(p('把面紙加到採購清單')).toMatchObject({ intent: 'shopping_add', item: '衛生紙' });
  });
  it('動詞同義說法', () => {
    const v = (s: string) => ruleParse(s, { ...ctx, items: [...ctx.items, '雞蛋'], goals: ['日本旅遊'] });
    expect(v('在全聯購入衛生紙兩包 150')).toMatchObject({ intent: 'purchase', item: '衛生紙', quantity: 2, amount: 150, store: '全聯' });
    expect(v('網購了洗衣精 299 元')).toMatchObject({ intent: 'purchase', item: '洗衣精', amount: 299 });
    expect(v('要添購雞蛋')).toMatchObject({ intent: 'shopping_add', item: '雞蛋' });
    expect(v('洗衣精用光了')).toMatchObject({ intent: 'consume', item: '洗衣精', allUsed: true });
    expect(v('醬油見底了').intent).toBe('consume');
    expect(v('醬油快見底了').intent).toBe('shopping_add');
    expect(v('優格酸掉了')).toMatchObject({ intent: 'discard', item: '優格' });
    expect(v('蘋果扔掉兩顆')).toMatchObject({ intent: 'discard', item: '蘋果', quantity: 2 });
    expect(v('冷氣清理好了 1500')).toMatchObject({ intent: 'asset_event', asset: '冷氣', eventType: 'maintenance', amount: 1500 });
    expect(v('洗衣機報修')).toMatchObject({ intent: 'asset_event', asset: '洗衣機', eventType: 'repair' });
    expect(v('繳交了管理費')).toMatchObject({ intent: 'bill', billAction: 'paid', title: '管理費' });
    expect(v('致電陳師傅')).toMatchObject({ intent: 'contact_action', contact: '陳師傅' });
    expect(v('叫我明天倒垃圾')).toMatchObject({ intent: 'todo', title: '倒垃圾' });
    expect(v('電鑽出借給王家')).toMatchObject({ intent: 'circle_lend', item: '電鑽', circle: '王家' });
    expect(v('衛生紙剩餘多少')).toMatchObject({ intent: 'query_stock', item: '衛生紙' });
    expect(v('存進 500 日本旅遊')).toMatchObject({ intent: 'goal', goalAction: 'deposit', amount: 500, title: '日本旅遊' });
    expect(v('清潔劑快沒了')).toMatchObject({ intent: 'shopping_add', item: '清潔劑' });
  });
  it('看不懂時依物品、金額、日期提出看得懂的說法（每句都再驗證過）', () => {
    expect(ruleSuggestions('面紙', ctx)).toEqual(['衛生紙還剩多少', '記得買衛生紙', '衛生紙用完了']);
    expect(ruleSuggestions('衛生紙 200', ctx)[0]).toBe('買了衛生紙 200 元');
    expect(ruleSuggestions('幫植物澆水', ctx)).toContain('記得幫植物澆水');
    for (const s of ruleSuggestions('面紙', ctx)) expect(ruleConfident(p(s))).toBe(true);
    expect(ruleSuggestions('講個笑話', ctx)).toEqual([]);
  });
});

describe('中文金額', () => {
  it('百、千、萬與口語省略', () => {
    expect(cnAmount('一百二')).toBe(120);
    expect(cnAmount('三千五')).toBe(3500);
    expect(cnAmount('一百零五')).toBe(105);
    expect(cnAmount('五萬二')).toBe(52000);
    expect(cnAmount('1.2萬')).toBe(12000);
    expect(cnAmount('兩百五十')).toBe(250);
  });
  it('句中換成數字，時間、數量、成語不動', () => {
    expect(normalize('午餐一百二')).toBe('午餐120');
    expect(normalize('計程車三十塊')).toBe('計程車30塊');
    expect(normalize('十二點開會')).toBe('十二點開會');
    expect(normalize('兩包衛生紙')).toBe('兩包衛生紙');
    expect(normalize('千萬別忘了')).not.toMatch(/\d/);
  });
  it('各意圖都能用中文金額', () => {
    expect(p('午餐一百二')).toMatchObject({ intent: 'ledger_entry', amount: 120 });
    expect(p('薪水五萬二')).toMatchObject({ intent: 'ledger_entry', amount: 52000, entryType: 'Income' });
    expect(p('冷氣清洗好了，花了一千八')).toMatchObject({ intent: 'asset_event', amount: 1800 });
    expect(p('加油一千二')).toMatchObject({ intent: 'vehicle_event', amount: 1200 });
    expect(p('昨天在全聯買了洗衣精一百九十九元')).toMatchObject({ intent: 'purchase', amount: 199 });
  });
});

describe('更多日期與口語說法', () => {
  it('大前天、下個月幾號、月底、下週', () => {
    expect(p('大前天午餐 150')).toMatchObject({ intent: 'ledger_entry', title: '午餐', date: '2026-11-25' });
    expect(p('下個月 5 號看牙醫')).toMatchObject({ intent: 'plan_event', title: '看牙醫', date: '2026-12-05' });
    expect(p('提醒我下個月 3 號換濾網')).toMatchObject({ intent: 'todo', title: '換濾網', date: '2026-12-03' });
    expect(p('月底前繳房租')).toMatchObject({ intent: 'bill', title: '房租', billAction: 'remind', date: '2026-11-30' });
    expect(p('下週提醒我繳費')).toMatchObject({ intent: 'todo', title: '繳費', date: '2026-11-30' });
  });
  it('口語：幫我記、每週幾、改天去買、從清單刪掉', () => {
    expect(p('幫我記午餐 120')).toMatchObject({ intent: 'ledger_entry', title: '午餐', amount: 120 });
    expect(p('每週三倒垃圾')).toMatchObject({ intent: 'plan_event', title: '倒垃圾', repeat: 'Weekly' });
    expect(p('後天去全聯買雞蛋')).toMatchObject({ intent: 'shopping_add', item: '雞蛋' });
    expect(p('把衛生紙從採購清單刪掉')).toMatchObject({ intent: 'navigate', target: 'shopping' });
  });
  it('快過期是查庫存、交通是交通分類、這個月存了多少是整體進度', () => {
    expect(p('冰箱的牛奶快過期了')).toMatchObject({ intent: 'query_stock', item: '牛奶' });
    expect(p('牛奶過期了丟掉').intent).toBe('discard');
    expect(p('記一筆 交通 120')).toMatchObject({ intent: 'ledger_entry', category: 'transport' });
    expect(p('這個月存了多少')).toMatchObject({ intent: 'goal', goalAction: 'query', title: null });
  });
  it('句尾兩位數中文金額', () => {
    expect(p('早餐八十五')).toMatchObject({ intent: 'ledger_entry', amount: 85 });
  });
});

describe('存錢目標', () => {
  const g = (s: string) => ruleParse(s, { ...ctx, goals: ['日本旅遊', '換車'] });
  it('存入：目標名稱與金額', () => {
    expect(g('存 500 到旅遊基金')).toMatchObject({ intent: 'goal', goalAction: 'deposit', amount: 500, title: '旅遊基金', date: today });
    expect(g('日本旅遊存了三千')).toMatchObject({ intent: 'goal', goalAction: 'deposit', amount: 3000, title: '日本旅遊' });
    expect(g('存一萬到換車')).toMatchObject({ goalAction: 'deposit', amount: 10000, title: '換車' });
    expect(g('昨天存了 1000')).toMatchObject({ goalAction: 'deposit', amount: 1000, title: null, date: '2026-11-27' });
    expect(ruleConfident(g('存了 1000'))).toBe(true);
  });
  it('新增：名稱、金額、目標日', () => {
    expect(g('新增存錢目標 換新車 30萬 明年底')).toMatchObject({ goalAction: 'create', title: '換新車', amount: 300000, date: '2027-12-31' });
    expect(g('存錢目標：買相機 3萬 2027/6')).toMatchObject({ goalAction: 'create', title: '買相機', amount: 30000, date: '2027-06-30' });
    expect(g('三個月內存到 2萬 買手機')).toMatchObject({ goalAction: 'create', title: '買手機', amount: 20000, date: '2027-02-28' });
    expect(ruleConfident(g('新增存錢目標 買相機'))).toBe(false);
  });
  it('問進度', () => {
    expect(g('日本旅遊存多少了')).toMatchObject({ goalAction: 'query', title: '日本旅遊' });
    expect(g('換車還差多少')).toMatchObject({ goalAction: 'query', title: '換車' });
    expect(g('存錢目標進度如何')).toMatchObject({ goalAction: 'query', title: null });
  });
  it('不是存錢目標', () => {
    expect(g('定存 10萬').intent).not.toBe('goal');
    expect(g('牛奶放冰箱保存').intent).not.toBe('goal');
    expect(g('看目標').intent).toBe('navigate');
    expect(g('衛生紙還剩幾包？').intent).toBe('query_stock');
  });
  it('目標日說法', () => {
    expect(goalDate('年底', today)).toBe('2026-12-31');
    expect(goalDate('明年 6 月', today)).toBe('2027-06-30');
    expect(goalDate('3 月底', today)).toBe('2027-03-31');
    expect(goalDate('半年後', today)).toBe('2027-05-31');
    expect(goalDate('2027年2月', today)).toBe('2027-02-28');
  });
  it('模型輸出：goal_action 與必要欄位', () => {
    expect(parseIntentJson('{"intent":"goal","goal_action":"deposit","amount":500,"title":"旅遊"}')).toMatchObject({ ok: true, intent: { goalAction: 'deposit', amount: 500 } });
    expect(parseIntentJson('{"intent":"goal","goal_action":"deposit"}').ok).toBe(false);
    expect(parseIntentJson('{"intent":"goal","goal_action":"create","amount":1000}').ok).toBe(false);
    expect(parseIntentJson('{"intent":"goal","goal_action":"query"}').ok).toBe(true);
  });
});

describe('#108 欄位擷取', () => {
  it('記一筆：分類、收入、個人帳只在明說時', () => {
    expect(p('午餐 120')).toMatchObject({ intent: 'ledger_entry', amount: 120, category: 'dining', entryType: 'Expense', personal: false, date: today });
    expect(p('薪水入帳 52000')).toMatchObject({ amount: 52000, category: 'salary', entryType: 'Income' });
    expect(p('昨天晚餐 380 記個人帳')).toMatchObject({ intent: 'ledger_entry', amount: 380, personal: true, date: '2026-11-27' });
    expect(ruleConfident(p('午餐 120'))).toBe(true);
  });
  it('車輛：金額、里程、公升、車名', () => {
    expect(p('加油 1200 里程 35210')).toMatchObject({ recordType: 'Fuel', amount: 1200, odometer: 35210 });
    expect(p('家用車加滿 95 共 1350 32 公升')).toMatchObject({ recordType: 'Fuel', vehicle: '家用車', amount: 1350, liters: 32 });
    expect(p('換機油 1800')).toMatchObject({ recordType: 'Service', amount: 1800 });
  });
  it('行程：未來日期、時間、重複', () => {
    expect(p('週六 10 點帶小明打疫苗')).toMatchObject({ intent: 'plan_event', date: '2026-11-28', time: '10:00', title: '帶小明打疫苗', repeat: 'None' });
    expect(p('媽生日 3/5')).toMatchObject({ intent: 'plan_event', date: '2027-03-05', repeat: 'Yearly', title: '媽生日' });
    expect(p('下週三下午三點看牙醫')).toMatchObject({ date: '2026-12-02', time: '15:00', title: '看牙醫' });
    expect(p('明天晚上七點家庭聚餐')).toMatchObject({ date: '2026-11-29', time: '19:00' });
  });
  it('用餐確認', () => {
    expect(p('今晚不回家吃飯')).toMatchObject({ intent: 'meal_rsvp', attend: false, meal: 'dinner', date: today });
    expect(p('中午不回來吃')).toMatchObject({ attend: false, meal: 'lunch' });
    expect(p('明天晚上回家吃飯')).toMatchObject({ attend: true, date: '2026-11-29' });
  });
  it('繳費：提醒每月幾號、已繳連家計簿金額', () => {
    expect(p('管理費 2000 每月 10 號')).toMatchObject({ intent: 'bill', billAction: 'remind', title: '管理費', amount: 2000, dueDay: 10, repeat: 'Monthly', date: '2026-12-10' });
    expect(p('電費繳了 1350')).toMatchObject({ billAction: 'paid', amount: 1350, date: today });
  });
  it('生活資訊主題；敘述句不算', () => {
    expect(p('明天會下雨嗎')).toMatchObject({ intent: 'life_query', topic: 'rain', date: '2026-11-29' });
    expect(p('油價多少').topic).toBe('oil');
    expect(p('明天停班停課嗎').topic).toBe('suspension');
    expect(p('發票中了嗎').topic).toBe('invoice');
    expect(p('美元匯率').intent).not.toBe('life_query'); // 64-B 移除匯率與金價
    expect(p('今天天氣不錯').intent).toBe('unknown');
    // 64-B：紫外線、日出日落、農民曆、節日（問哪天才算節日；問放假算放假）
    expect(p('紫外線強嗎').topic).toBe('uv');
    expect(p('明天日出幾點')).toMatchObject({ topic: 'sun', date: '2026-11-29' });
    expect(p('今天農曆幾號').topic).toBe('almanac');
    expect(p('下一個節氣是什麼').topic).toBe('almanac');
    expect(p('中秋節是哪天').topic).toBe('festival');
    expect(p('過年是什麼時候').topic).toBe('festival');
    expect(p('中秋連假放幾天').topic).toBe('holiday');
    expect(p('空氣品質如何').topic).toBe('air');
    expect(p('媽生日農曆 3/5').intent).toBe('plan_event');
    expect(ruleConfident(p('今天天氣不錯'))).toBe(false);
  });
  it('聯絡、開畫面、借用、小工具', () => {
    expect(p('打給陳師傅')).toMatchObject({ contact: '陳師傅', channel: 'call' });
    expect(p('傳 LINE 給媽媽')).toMatchObject({ contact: '媽媽', channel: 'line' });
    expect(p('開家計簿')).toMatchObject({ intent: 'navigate', target: 'ledger' });
    expect(p('看保固快到期')).toMatchObject({ target: 'due' });
    expect(p('把電鑽借給王家')).toMatchObject({ intent: 'circle_lend', item: '電鑽', circle: '王家', direction: 'lend' });
    expect(p('跟王家借帳篷')).toMatchObject({ direction: 'borrow', item: '帳篷' });
    expect(p('計時 10 分鐘')).toMatchObject({ tool: 'timer', minutes: 10 });
    expect(p('幫我計時 30 秒')).toMatchObject({ tool: 'timer', minutes: 0.5 });
    expect(p('今天吃什麼')).toMatchObject({ tool: 'dinner' });
  });
  it('原有倉管句子不受影響', () => {
    expect(p('昨天在全聯買了洗衣精 199 元')).toMatchObject({ intent: 'purchase', amount: 199 });
    expect(p('冷氣清洗好了，花了 1800')).toMatchObject({ intent: 'asset_event', asset: '冷氣' });
    expect(p('衛生紙還剩幾包？')).toMatchObject({ intent: 'query_stock', item: '衛生紙' });
  });
});

describe('#108 日期與時間', () => {
  it('未來日期', () => {
    expect(futureDate('週六', today)).toBe('2026-11-28');
    expect(futureDate('週一', today)).toBe('2026-11-30');
    expect(futureDate('下週一', today)).toBe('2026-11-30');
    expect(futureDate('後天', today)).toBe('2026-11-30');
    expect(futureDate('5 號', today)).toBe('2026-12-05');
    expect(futureDate('12/31', today)).toBe('2026-12-31');
    expect(futureDate('13/40', today)).toBeNull();
  });
  it('時間', () => {
    expect(timeOf('下午三點半')).toBe('15:30');
    expect(timeOf('19:05')).toBe('19:05');
    expect(timeOf('早上 8 點')).toBe('08:00');
    expect(timeOf('沒有時間')).toBeNull();
  });
});

describe('#108 模型輸出 schema', () => {
  it('新意圖的欄位與必要欄位', () => {
    expect(parseIntentJson('{"intent":"ledger_entry","amount":120,"category":"dining","entry_type":"Expense"}')).toMatchObject({ ok: true, intent: { amount: 120, category: 'dining', entryType: 'Expense' } });
    expect(parseIntentJson('{"intent":"ledger_entry","amount":null}')).toEqual({ ok: false, reason: '缺少必要欄位 amount' });
    expect(parseIntentJson('{"intent":"plan_event","title":"打疫苗","date":"2026-11-28","time":"25:00"}')).toMatchObject({ ok: false });
    expect(parseIntentJson('{"intent":"bill","title":"管理費","bill_action":"remind","due_day":10}')).toMatchObject({ ok: true, intent: { dueDay: 10 } });
    expect(parseIntentJson('{"intent":"life_query","topic":"stock_market"}')).toEqual({ ok: false, reason: '缺少必要欄位 topic' });
    expect(parseIntentJson('{"intent":"navigate","target":"ledger"}')).toMatchObject({ ok: true });
    expect(parseIntentJson('{"intent":"meal_rsvp","attend":"false"}')).toMatchObject({ ok: true, intent: { attend: false } });
  });
  it('相容舊輸出：只有舊欄位的 JSON 照樣通過，舊意圖不帶新欄位', () => {
    const old = parseIntentJson('{"intent":"purchase","item":"洗衣精","quantity":null,"unit":null,"amount":199,"store":"全聯","date":null,"asset":null,"event_type":null}');
    expect(old).toMatchObject({ ok: true, intent: { intent: 'purchase', amount: 199 } });
    if (old.ok) expect(old.intent).not.toHaveProperty('title');
    expect(parseIntentJson('{"intent":"unknown"}')).toMatchObject({ ok: true });
  });
  it('系統指令列出所有意圖', () => {
    const sys = intentSystemPrompt(today);
    // #289 phone_check、#291 read_aloud 只用內建規則，不列給模型
    for (const k of INTENTS) if (k !== 'phone_check' && k !== 'read_aloud' && k !== 'phone_security') expect(sys).toContain(k);
    expect(sys).not.toContain('phone_check');
    expect(sys.length).toBeLessThan(2400); // Gemini Nano 輸入上限約 4000 tokens，留空間給輸入
  });
});

describe('#108 模組、說明與快速指令', () => {
  it('意圖所屬模組（上鎖時要求解鎖）', () => {
    expect(intentModuleKey(p('午餐 120'))).toBe('ledger');
    expect(intentModuleKey(p('加油 1200'))).toBe('vehicle');
    expect(intentModuleKey(p('今晚不回家吃飯'))).toBe('plans');
    expect(intentModuleKey(p('明天會下雨嗎'))).toBe('life');
    expect(intentModuleKey(p('開家計簿'))).toBe('ledger');
    expect(intentModuleKey(p('打給陳師傅'))).toBeNull();
  });
  it('unknown 列出能做的事，只列開啟的模組', () => {
    expect(helpText()).toContain('記一筆');
    expect(helpText((m) => m !== 'vehicle')).not.toContain('加油');
    // #106 通訊錄聯絡不屬於模組：模組都關了也列
    expect(helpText(() => false)).toContain('打給陳師傅');
  });
  it('快速指令依情境排序、上鎖模組不列', () => {
    const list = quickCommandsFor('vehicle', (m) => m !== 'ledger');
    expect(list[0].module).toBe('vehicle');
    expect(list.some((c) => c.module === 'ledger')).toBe(false);
  });
});

describe('沒有 AI 模型：名詞同義說法（商店、帳單、分類、稱謂、蔬果）', () => {
  const today = '2026-12-21';
  const p = (s: string, items: string[] = []) => ruleParse(s, { today, items });
  it('商店統一名稱', () => {
    expect(p('在全聯福利中心買了衛生紙 199 元', ['衛生紙']).store).toBe('全聯');
    expect(p('Costco 買了牛奶 2 瓶 300', ['牛奶']).store).toBe('好市多');
    expect(p('在小七買了咖啡 55 元').store).toBe('7-11');
    expect(p('在蝦皮購物買了洗衣精 299 元', ['洗衣精']).store).toBe('蝦皮');
    // OK 繃不是 OK 超商
    expect(p('買了OK繃 50 元', ['OK繃']).store).toBeNull();
    expect(canonicalOf('惠康超市', STORE_ALIASES)).toBe('頂好');
  });
  it('帳單統一名稱', () => {
    expect(p('繳了台電帳單 1350')).toMatchObject({ intent: 'bill', title: '電費', billAction: 'paid', amount: 1350 });
    expect(p('提醒我每月 20 號繳寬頻費')).toMatchObject({ intent: 'bill', title: '網路費', dueDay: 20 });
    expect(p('天然氣費繳了 480')).toMatchObject({ intent: 'bill', title: '瓦斯費' });
    expect(p('每月 5 號繳租金 15000')).toMatchObject({ intent: 'bill', title: '房租', amount: 15000 });
    expect(p('繳了卡費')).toMatchObject({ intent: 'bill', title: '信用卡費' });
  });
  it('家計簿分類的說法', () => {
    const c = (s: string) => p(s).category;
    expect(c('火鍋 680')).toBe('dining');
    expect(c('消夜 150')).toBe('dining');
    expect(c('台鐵 320')).toBe('transport');
    expect(c('YouBike 20')).toBe('transport');
    expect(c('健身房 1200')).toBe('fun');
    expect(c('Spotify 149')).toBe('fun');
    expect(c('牙醫 500')).toBe('other');
    expect(c('有線電視 600')).toBe('telecom');
  });
  it('蔬果肉品的台灣說法', () => {
    expect(pickItem('土豆還剩多少', ['花生', '馬鈴薯'])).toBe('花生');
    expect(pickItem('洋芋用完了', ['花生', '馬鈴薯'])).toBe('馬鈴薯');
    expect(pickItem('記得買包心菜', ['高麗菜'])).toBe('高麗菜');
    expect(pickItem('西紅柿快過期', ['番茄'])).toBe('番茄');
    expect(pickItem('買了起士片', ['起司'])).toBe('起司');
    // 單字「蔥」不會對到「洋蔥」
    expect(pickItem('洋蔥還剩多少', ['青蔥'])).toBeNull();
    expect(pickItem('買了一把蔥', ['青蔥'])).toBe('青蔥');
  });
  it('稱謂同義說法', () => {
    const list = [{ name: '媽媽' }, { name: '老公' }, { name: '管理室' }, { name: '王師傅' }];
    expect(matchContactName(list, '老媽')?.name).toBe('媽媽');
    expect(matchContactName(list, '母親')?.name).toBe('媽媽');
    expect(matchContactName(list, '先生')?.name).toBe('老公');
    expect(matchContactName(list, '警衛室')?.name).toBe('管理室');
    expect(matchContactName(list, '王師父')?.name).toBe('王師傅');
    expect(matchContactName(list, '老爸')).toBeNull();
  });
  it('再擴充：藥品、文具、飲料、寵物與口語動詞', () => {
    const items = ['牛奶', '電池', '衛生紙', '原子筆', '退燒藥', '貓罐頭', '麻油'];
    const q = (s: string) => ruleParse(s, { today, items, assets: ['冷氣'] });
    expect(q('普拿疼還有幾個')).toMatchObject({ intent: 'query_stock', item: '退燒藥' });
    expect(q('主食罐用完了')).toMatchObject({ intent: 'consume', item: '貓罐頭', allUsed: true });
    expect(q('香油快沒了')).toMatchObject({ intent: 'shopping_add', item: '麻油' });
    expect(q('電池沒了')).toMatchObject({ intent: 'consume', item: '電池', allUsed: true });
    expect(q('衛生紙沒了嗎')).toMatchObject({ intent: 'query_stock', item: '衛生紙' });
    expect(q('牛奶剩多少')).toMatchObject({ intent: 'query_stock', item: '牛奶' });
    expect(normalize('牛奶還剩多少')).toBe('牛奶還剩多少');
    expect(q('昨天在好事多敗了衛生紙 589')).toMatchObject({ intent: 'purchase', item: '衛生紙', amount: 589, store: '好市多' });
    expect(q('牛奶發臭了')).toMatchObject({ intent: 'discard', item: '牛奶' });
    expect(q('冷氣打掃好了')).toMatchObject({ intent: 'asset_event', eventType: 'maintenance' });
    expect(q('冷氣拿去修')).toMatchObject({ intent: 'asset_event', eventType: 'repair' });
    expect(q('交了管理費 2000')).toMatchObject({ intent: 'bill', billAction: 'paid', title: '管理費' });
    expect(q('繳了Netflix 390')).toMatchObject({ intent: 'bill', title: '串流訂閱' });
    expect(q('買了筆 30 元')).toMatchObject({ intent: 'purchase', item: '原子筆' });
    // 「記一筆」的「筆」不是原子筆
    expect(pickItem('記一筆 200', items)).toBeNull();
    expect(q('打個電話給媽媽')).toMatchObject({ intent: 'contact_action', contact: '媽媽' });
    expect(q('幫我記住週五繳房租')).toMatchObject({ intent: 'todo' });
  });
});
