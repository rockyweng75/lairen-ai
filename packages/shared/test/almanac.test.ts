import { describe, expect, it } from 'vitest';
import { almanacOf, dayGanzhi, dayOfficer, festivalsOfLunarYear, lastYearFestival, solarTermsOf, upcomingFestivals, yearGanzhi } from '../src/life/almanac';

const term = (y: number, name: string) => solarTermsOf(y).find((t) => t.name === name)!.date;

describe('二十四節氣（台北日期）', () => {
  it('2026 年已知節氣日期', () => {
    expect(term(2026, '立春')).toBe('2026-02-04');
    expect(term(2026, '春分')).toBe('2026-03-20');
    expect(term(2026, '清明')).toBe('2026-04-05');
    expect(term(2026, '夏至')).toBe('2026-06-21');
    expect(term(2026, '秋分')).toBe('2026-09-23');
    expect(term(2026, '冬至')).toBe('2026-12-22');
  });
  it('接近午夜的節氣：2025 冬至在台北 12/21 晚上 11 點', () => {
    const t = solarTermsOf(2025).find((x) => x.name === '冬至')!;
    expect(t.date).toBe('2025-12-21');
    const h = new Date(t.at + 8 * 3600000).getUTCHours();
    expect(h).toBe(23);
  });
  it('一年 24 個、依序遞增', () => {
    const ts = solarTermsOf(2027);
    expect(ts).toHaveLength(24);
    for (let i = 1; i < 24; i++) expect(ts[i].date > ts[i - 1].date).toBe(true);
  });
});

describe('干支與建除', () => {
  it('年干支依農曆年', () => {
    expect(yearGanzhi(2026)).toEqual({ name: '丙午', zodiac: '馬' });
    expect(yearGanzhi(2024)).toEqual({ name: '甲辰', zodiac: '龍' });
  });
  it('日干支：1949-10-01 甲子、2000-01-01 戊午', () => {
    expect(dayGanzhi('1949-10-01')).toBe('甲子');
    expect(dayGanzhi('2000-01-01')).toBe('戊午');
  });
  it('建除：月建日（日支＝月支）為「建」', () => {
    // 2026-02-04 立春後是寅月；找第一個寅日
    let d = '2026-02-05';
    while (dayGanzhi(d)[1] !== '寅') d = new Date(Date.parse(`${d}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
    expect(dayOfficer(d).officer).toBe('建');
    expect(dayOfficer(d).yi.length).toBeGreaterThan(0);
  });
});

describe('節日', () => {
  it('2026 農曆年節日（含閏月年份的換算）', () => {
    const f = Object.fromEntries(festivalsOfLunarYear(2026).map((x) => [x.name, x.date]));
    expect(f['春節']).toBe('2026-02-17');
    expect(f['端午']).toBe('2026-06-19');
    expect(f['中秋']).toBe('2026-09-25');
    // ICU 農曆：2027 正月初一為 2/7（朔接近午夜），除夕 2/6
    expect(f['除夕']).toBe('2027-02-05'); // ICU 是 2/6，已修正（2027 春節 2/6）
  });
  it('倒數：今天起接下來的節日', () => {
    const up = upcomingFestivals('2026-12-10', 2);
    expect(up[0]).toEqual({ name: '冬至', date: '2026-12-22', days: 12 });
    expect(up[1].name).toBe('除夕');
  });
  it('去年同一個節日', () => {
    expect(lastYearFestival('端午', '2026-06-19')).toBe('2025-05-31');
    expect(lastYearFestival('中秋', '2026-09-25')).toBe('2025-10-06');
  });
  it('農民曆一天', () => {
    const a = almanacOf('2026-12-22')!;
    expect(a.termToday).toBe('冬至');
    expect(a.year).toEqual({ name: '丙午', zodiac: '馬' });
    expect(a.next.name).toBe('小寒');
    expect(almanacOf('2026-12-10')!.current.name).toBe('大雪');
  });
});

import { lifeTips } from '../src/life/rules';
import { parseForecast, sunscreenWindow, type Forecast } from '../src/life/weather';

const fc = (over: Partial<Forecast['daily'][number]> = {}, uv: number[] = []): Forecast => ({
  hourly: Array.from({ length: 24 }, (_, i) => ({ time: `2026-06-12T${String(i).padStart(2, '0')}:00`, temp: 30, feels: null, rainProb: 10, rain: 0, humidity: 60, code: 1, gust: null, uv: uv[i] ?? 0 })),
  daily: [{ date: '2026-06-12', code: 1, max: 33, min: 26, rainProb: 10, rainSum: 0, gustMax: null, uvMax: 9, sunrise: '05:04', sunset: '18:44', ...over }],
});

describe('#64 紫外線與日出日落', () => {
  it('解析日出日落', () => {
    const j = { hourly: { time: ['2026-06-12T00:00'], temperature_2m: [26] }, daily: { time: ['2026-06-12'], sunrise: ['2026-06-12T05:04'], sunset: ['2026-06-12T18:44'] } };
    expect(parseForecast(JSON.stringify(j)).daily[0]).toMatchObject({ sunrise: '05:04', sunset: '18:44' });
  });
  it('防曬時段：紫外線 ≥ 3 的小時', () => {
    const uv = Array.from({ length: 24 }, (_, i) => (i >= 8 && i <= 15 ? 6 : 1));
    expect(sunscreenWindow(fc({}, uv), '2026-06-12')).toEqual({ from: '08:00', to: '16:00', peak: 6 });
    expect(sunscreenWindow(fc({}, []), '2026-06-12')).toBeNull();
  });
  it('紫外線過量且沒有防曬乳 → 加採購；有存量就不提醒', () => {
    const none = lifeTips({ forecast: fc(), today: '2026-06-12', events: [], items: [] });
    expect(none.find((x) => x.kind === 'uv')?.action).toMatchObject({ type: 'addShopping', items: [{ name: '防曬乳' }] });
    const has = lifeTips({ forecast: fc(), today: '2026-06-12', events: [], items: [{ id: 'i', name: '防曬乳 SPF50', stock: 2, safetyStock: 0 }] });
    expect(has.some((x) => x.kind === 'uv')).toBe(false);
  });
  it('日落前 30 分鐘收衣服：按了才設提醒；過了時間或下雨不提醒', () => {
    const tip = lifeTips({ forecast: fc(), today: '2026-06-12', events: [], items: [], nowTime: '15:00' }).find((x) => x.kind === 'sunset');
    expect(tip?.action).toEqual({ type: 'addTodo', title: '收衣服', date: '2026-06-12', time: '18:14' });
    expect(lifeTips({ forecast: fc(), today: '2026-06-12', events: [], items: [], nowTime: '18:20' }).some((x) => x.kind === 'sunset')).toBe(false);
    expect(lifeTips({ forecast: fc({ rainProb: 80 }), today: '2026-06-12', events: [], items: [], nowTime: '15:00' }).some((x) => x.kind === 'sunset')).toBe(false);
  });
});

describe('#64 節日採購建議', () => {
  it('端午前 7 天依去年端午前後的採購建議；沒紀錄不顯示', () => {
    const purchases = [
      { itemId: 'a', name: '粽葉', unit: '包', date: '2025-05-27' },
      { itemId: 'b', name: '糯米', unit: '包', date: '2025-05-30' },
      { itemId: 'b', name: '糯米', unit: '包', date: '2025-05-31' },
      { itemId: 'c', name: '牙膏', unit: '條', date: '2025-04-01' },
    ];
    const tip = lifeTips({ forecast: null, today: '2026-06-14', events: [], items: [], purchases }).find((x) => x.kind === 'festival');
    expect(tip?.title).toBe('端午還有 5 天（06/19）');
    expect(tip?.action).toMatchObject({ type: 'addShopping', items: [{ name: '粽葉', itemId: 'a' }, { name: '糯米', itemId: 'b' }] });
    expect(lifeTips({ forecast: null, today: '2026-06-14', events: [], items: [], purchases: [] }).some((x) => x.kind === 'festival')).toBe(false);
    expect(lifeTips({ forecast: null, today: '2026-06-01', events: [], items: [], purchases }).some((x) => x.kind === 'festival')).toBe(false);
  });
});
