import { lastYearFestival, upcomingFestivals } from './almanac';
import { dailyAqi, type AirQuality } from './airQuality';
import type { Holiday } from './calendar';
import type { OilView } from './oil';
import { FUEL_LABEL } from './oil';
import { WEEKDAY_ZH, shiftDate, weekdayOfDate } from './time';
import type { DayWeather, Forecast } from './weather';

/**
 * 生活資訊 ×其他模組的提醒規則（純函式）。提醒只產生「建議」，寫入一律由使用者按按鈕確認。
 */
export const LIFE_RULES = {
  /** 行程／預約採購／車輛預約當天降雨 ≥ 60% → 帶傘或改期 */
  rainProb: 60,
  /** 曬棉被：降雨 ≤ 20%、白天平均濕度 ≤ 65%、晴到多雲 */
  quiltRainMax: 20,
  quiltHumidityMax: 65,
  /** 連續潮濕：白天平均濕度 ≥ 80% 連續 3 天 */
  humid: 80,
  humidDays: 3,
  /** 大雨：日雨量 ≥ 80 mm（氣象署大雨標準 24 小時 80 mm）；強風：陣風 ≥ 17.2 m/s（8 級） */
  heavyRainMm: 80,
  strongGust: 17.2,
  /** 寒流 ≤ 10°C、高溫 ≥ 35°C */
  cold: 10,
  hot: 35,
  /** 空品不佳：AQI > 100；連續 3 天 → 口罩存量 */
  badAqi: 100,
  badAqiDays: 3,
  /** 連假提前 14 天提示 */
  holidayLookahead: 14,
} as const;

export interface LifeEvent {
  id: string;
  kind: 'plan' | 'shopping' | 'booking';
  title: string;
  date: string;
  time?: string | null;
}

export interface StockLike { id: string; name: string; stock: number; safetyStock: number | null; tags?: string[] }

/** 防災物品（依名稱關鍵字比對家裡物品） */
export const DISASTER_SUPPLIES: ReadonlyArray<{ name: string; keys: string[]; unit: string }> = [
  { name: '飲用水', keys: ['飲用水', '礦泉水', '瓶裝水', '純水'], unit: '瓶' },
  { name: '乾糧', keys: ['泡麵', '乾糧', '餅乾', '罐頭'], unit: '包' },
  { name: '電池', keys: ['電池'], unit: '顆' },
  { name: '手電筒', keys: ['手電筒'], unit: '支' },
  { name: '行動電源', keys: ['行動電源'], unit: '個' },
];
export const DEHUMID_KEYS = ['除濕盒', '除濕包', '除濕劑'];
/** #64 防曬用品（紫外線過量且存量不足時提醒加採購） */
export const SUNSCREEN_SUPPLIES: ReadonlyArray<{ name: string; keys: string[]; unit: string }> = [{ name: '防曬乳', keys: ['防曬'], unit: '瓶' }];

export type LifeTipAction =
  | { type: 'reschedule'; event: LifeEvent; suggest: string | null }
  | { type: 'addTodo'; title: string; date: string; /** 有時間就在那個時間提醒（HH:mm） */ time?: string }
  | { type: 'addShopping'; items: Array<{ name: string; itemId: string | null; unit: string }> }
  | { type: 'openDue' }
  | { type: 'open'; route: string }
  | { type: 'none' };

export interface LifeTip {
  id: string;
  kind: 'rain' | 'quilt' | 'humid' | 'storm' | 'cold' | 'hot' | 'oilUp' | 'air' | 'mask' | 'holiday' | 'uv' | 'sunset' | 'festival';
  title: string;
  body: string;
  actionLabel: string | null;
  action: LifeTipAction;
}

const matchKey = (name: string, key: string) => (key.length === 1 ? name.endsWith(key) : name.includes(key));

/** 存量不足的物品：家裡沒有、或庫存 ≤ 安全存量（沒設定安全存量時 0） */
export function shortages(items: StockLike[], list: ReadonlyArray<{ name: string; keys: string[]; unit: string }>): Array<{ name: string; itemId: string | null; unit: string }> {
  const out: Array<{ name: string; itemId: string | null; unit: string }> = [];
  for (const s of list) {
    const found = items.filter((i) => s.keys.some((k) => matchKey(i.name, k)));
    if (!found.length) { out.push({ name: s.name, itemId: null, unit: s.unit }); continue; }
    const ok = found.some((i) => i.stock > (i.safetyStock ?? 0));
    if (!ok) out.push({ name: found[0].name, itemId: found[0].id, unit: s.unit });
  }
  return out;
}

export function daytimeHumidity(f: Forecast, date: string): number | null {
  const hs = f.hourly.filter((h) => h.time.startsWith(date) && h.time.slice(11, 13) >= '10' && h.time.slice(11, 13) <= '16');
  return hs.length ? hs.reduce((a, h) => a + h.humidity, 0) / hs.length : null;
}

const dayLabel = (date: string, today: string) => (date === today ? '今天' : date === shiftDate(today, 1) ? '明天' : `週${WEEKDAY_ZH[weekdayOfDate(date)]}`);

export const isStormDay = (d: DayWeather) => d.rainSum >= LIFE_RULES.heavyRainMm || (d.gustMax ?? 0) >= LIFE_RULES.strongGust;

/** 雨天建議改到哪天：之後 7 天內第一個降雨 < 60% 的日子 */
function drierDay(f: Forecast, date: string): string | null {
  return f.daily.find((d) => d.date > date && d.rainProb < LIFE_RULES.rainProb)?.date ?? null;
}

export interface TipInput {
  forecast: Forecast | null;
  today: string;
  events: LifeEvent[];
  items: StockLike[];
  oil?: OilView | null;
  /** 使用者常用油品（顯示「你的車」） */
  fuel?: keyof typeof FUEL_LABEL | null;
  /** 有氣象署特報（BYOK）時的標題 */
  alert?: string | null;
  /** #49 空氣品質（家的地點） */
  air?: AirQuality | null;
  /** #49 連假（辦公日曆） */
  holidays?: Holiday[];
  /** #64 現在時間（HH:mm，台北）：日落前收衣服提醒用 */
  nowTime?: string;
  /** #64 過去的採購（入庫）紀錄：節日前依去年同節日採購建議加採購 */
  purchases?: Array<{ itemId: string; name: string; unit: string; date: string }>;
}

/** 「和你家有關」提醒卡 */
export function lifeTips(input: TipInput): LifeTip[] {
  const { forecast: f, today, events, items } = input;
  const tips: LifeTip[] = [];
  if (f) {
    const week = f.daily.filter((d) => d.date >= today).slice(0, 7);
    // 降雨 × 行程、預約採購、車輛預約
    for (const e of events) {
      const d = week.find((x) => x.date === e.date);
      if (!d || d.rainProb < LIFE_RULES.rainProb) continue;
      const when = `${dayLabel(e.date, today)}${e.time ? ` ${e.time}` : ''}`;
      const suggest = drierDay(f, e.date);
      tips.push({
        id: `rain:${e.kind}:${e.id}:${e.date}`, kind: 'rain', title: `${dayLabel(e.date, today)}降雨 ${d.rainProb}%`, body: `「${e.title}」排在${when}`,
        actionLabel: suggest ? `改到${dayLabel(suggest, today)}` : '帶傘', action: suggest ? { type: 'reschedule', event: e, suggest } : { type: 'none' },
      });
    }
    // 大雨／強風（或特報）→ 防災物品
    const storm = week.find(isStormDay);
    if (storm || input.alert) {
      const short = shortages(items, DISASTER_SUPPLIES);
      const head = input.alert ?? `${dayLabel(storm!.date, today)}可能有${storm!.rainSum >= LIFE_RULES.heavyRainMm ? '大雨' : '強風'}`;
      tips.push({
        id: `storm:${storm?.date ?? today}`, kind: 'storm', title: head,
        body: short.length ? `防災物品不足：${short.map((s) => s.name).join('、')}` : '防災物品存量都足夠',
        actionLabel: short.length ? `加進採購清單（${short.length} 項）` : null, action: short.length ? { type: 'addShopping', items: short } : { type: 'none' },
      });
    }
    // 晴天低濕 → 曬棉被（未來 7 天第一個適合的日子）
    const badAir = new Set((input.air ? dailyAqi(input.air) : []).filter((d) => d.max > LIFE_RULES.badAqi).map((d) => d.date));
    const quilt = week.find((d) => !badAir.has(d.date) && d.rainProb <= LIFE_RULES.quiltRainMax && d.code <= 2 && (daytimeHumidity(f, d.date) ?? 100) <= LIFE_RULES.quiltHumidityMax);
    if (quilt) {
      const hum = Math.round(daytimeHumidity(f, quilt.date)!);
      tips.push({ id: `quilt:${quilt.date}`, kind: 'quilt', title: `${dayLabel(quilt.date, today)}適合曬棉被`, body: `降雨 ${quilt.rainProb}%、濕度 ${hum}%`, actionLabel: '加待辦', action: { type: 'addTodo', title: '曬棉被', date: quilt.date } });
    }
    // 連續潮濕 → 除濕機、除濕盒
    let run = 0;
    for (const d of week) {
      run = (daytimeHumidity(f, d.date) ?? 0) >= LIFE_RULES.humid ? run + 1 : 0;
      if (run >= LIFE_RULES.humidDays) {
        const short = shortages(items, [{ name: '除濕盒', keys: DEHUMID_KEYS, unit: '盒' }]);
        tips.push({
          id: `humid:${today}`, kind: 'humid', title: `連續 ${LIFE_RULES.humidDays} 天以上潮濕`, body: short.length ? '記得開除濕機；除濕盒存量不足' : '記得開除濕機、換除濕盒',
          actionLabel: short.length ? '加進採購清單' : null, action: short.length ? { type: 'addShopping', items: short } : { type: 'none' },
        });
        break;
      }
    }
    // 寒流／高溫 → 冷暖氣保養與濾網
    const cold = week.find((d) => d.min <= LIFE_RULES.cold);
    const hot = week.find((d) => d.max >= LIFE_RULES.hot);
    if (cold) tips.push({ id: `cold:${cold.date}`, kind: 'cold', title: `${dayLabel(cold.date, today)}低溫 ${Math.round(cold.min)}°`, body: '暖氣使用前檢查保養與濾網', actionLabel: '看保養', action: { type: 'openDue' } });
    if (hot) tips.push({ id: `hot:${hot.date}`, kind: 'hot', title: `${dayLabel(hot.date, today)}高溫 ${Math.round(hot.max)}°`, body: '冷氣使用前檢查保養與濾網', actionLabel: '看保養', action: { type: 'openDue' } });
  }
  // 空品差 → 不建議曬衣、清淨機濾網；持續差 → 口罩存量
  if (input.air) {
    const days = dailyAqi(input.air).filter((d) => d.date >= today);
    const td = days.find((d) => d.date === today);
    if (td && td.max > LIFE_RULES.badAqi) tips.push({ id: `air:${today}`, kind: 'air', title: `今天空品不佳（AQI ${Math.round(td.max)}）`, body: '不建議曬衣；檢查空氣清淨機濾網', actionLabel: '看保養', action: { type: 'openDue' } });
    let run = 0;
    for (const d of days) {
      run = d.max > LIFE_RULES.badAqi ? run + 1 : 0;
      if (run >= LIFE_RULES.badAqiDays) {
        const short = shortages(items, [{ name: '口罩', keys: ['口罩'], unit: '盒' }]);
        if (short.length) tips.push({ id: `mask:${today}`, kind: 'mask', title: `空品連續 ${LIFE_RULES.badAqiDays} 天以上不佳`, body: '口罩存量不足', actionLabel: '加進採購清單', action: { type: 'addShopping', items: short } });
        break;
      }
    }
  }
  // 連假：14 天內的連假，列出期間的安排；連假前提醒採購與檢查存量
  for (const h of (input.holidays ?? []).filter((x) => x.to >= today && x.from <= shiftDate(today, LIFE_RULES.holidayLookahead))) {
    const inside = events.filter((e) => e.date >= h.from && e.date <= h.to);
    tips.push({
      id: `holiday:${h.from}`, kind: 'holiday', title: `${h.from.slice(5).replace('-', '/')}–${h.to.slice(5).replace('-', '/')} 連假（${h.days} 天）`,
      body: inside.length ? `連假期間有 ${inside.length} 個安排：${inside.slice(0, 2).map((e) => e.title).join('、')}` : '連假前記得採購、檢查存量',
      actionLabel: '看清單', action: { type: 'open', route: '/shopping' },
    });
  }
  // #64 紫外線過量（≥ 8）且防曬用品存量不足 → 加採購
  const tdUv = f?.daily.find((d) => d.date === today);
  if (tdUv?.uvMax != null && tdUv.uvMax >= 8) {
    const short = shortages(items, SUNSCREEN_SUPPLIES);
    if (short.length) tips.push({ id: `uv:${today}`, kind: 'uv', title: `今天紫外線${Math.round(tdUv.uvMax) >= 11 ? '危險' : '過量'}（${Math.round(tdUv.uvMax)}）`, body: '外出記得防曬；防曬用品存量不足', actionLabel: '加進採購清單', action: { type: 'addShopping', items: short } });
  }
  // #64 日落前 30 分鐘收衣服（今天不太會下雨時；按了才設提醒）
  if (tdUv?.sunset && input.nowTime && tdUv.rainProb < LIFE_RULES.rainProb) {
    const [h, m] = tdUv.sunset.split(':').map(Number);
    const at = h * 60 + m - 30;
    const remind = `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`;
    if (input.nowTime < remind) tips.push({ id: `sunset:${today}`, kind: 'sunset', title: `日落 ${tdUv.sunset}，記得收衣服`, body: `${remind} 提醒收衣服`, actionLabel: '設提醒', action: { type: 'addTodo', title: '收衣服', date: today, time: remind } });
  }
  // #64 節日前 7 天：依去年同節日前一週到隔天的採購紀錄建議加採購（沒紀錄不顯示）
  for (const fest of upcomingFestivals(today, 3).filter((x) => x.days <= 7)) {
    const last = lastYearFestival(fest.name, fest.date);
    if (!last) continue;
    const from = shiftDate(last, -7);
    const to = shiftDate(last, 1);
    const seenIds = new Set<string>();
    const bought = (input.purchases ?? []).filter((p) => p.date >= from && p.date <= to && !seenIds.has(p.itemId) && seenIds.add(p.itemId));
    if (!bought.length) continue;
    tips.push({
      id: `festival:${fest.name}:${fest.date}`, kind: 'festival', title: `${fest.name}${fest.days === 0 ? '是今天' : `還有 ${fest.days} 天`}（${fest.date.slice(5).replace('-', '/')}）`,
      body: `去年${fest.name}前買過：${bought.slice(0, 4).map((b) => b.name).join('、')}${bought.length > 4 ? ` 等 ${bought.length} 樣` : ''}`,
      actionLabel: '加進採購清單', action: { type: 'addShopping', items: bought.map((b) => ({ name: b.name, itemId: b.itemId, unit: b.unit })) },
    });
  }
  // 油價：漲價前提醒加油
  const oil = input.oil;
  if (oil?.fillUpBefore) {
    const k = input.fuel ?? '95';
    const d = oil.diff[k];
    tips.push({ id: `oilUp:${oil.current.effective}`, kind: 'oilUp', title: `下週油價${d && d > 0 ? `漲 ${d} 元` : '調漲'}`, body: `${FUEL_LABEL[k]} 週一起 ${oil.current.prices[k] ?? '—'} 元，週日晚上前加油`, actionLabel: null, action: { type: 'none' } });
  }
  return tips;
}

/**
 * 推播（降雨、大雨強風）：由每日早上一次的預報結果計算，不為推播另外查詢。
 * 今天有安排且降雨 ≥ 60%、或今天／明天可能有大雨強風才推；同一天同一種只推一次（key）。
 */
export function weatherPushes(f: Forecast | null, today: string, events: LifeEvent[]): Array<{ key: string; title: string; body: string }> {
  if (!f) return [];
  const out: Array<{ key: string; title: string; body: string }> = [];
  const d = f.daily.find((x) => x.date === today);
  const todays = events.filter((e) => e.date === today);
  if (d && d.rainProb >= LIFE_RULES.rainProb && todays.length) out.push({ key: `life.rain.${today}`, title: `今天降雨 ${d.rainProb}%`, body: `記得帶傘：${todays.map((e) => e.title).join('、')}` });
  const storm = f.daily.filter((x) => x.date === today || x.date === shiftDate(today, 1)).find(isStormDay);
  if (storm) out.push({ key: `life.storm.${storm.date}`, title: `${dayLabel(storm.date, today)}可能有${storm.rainSum >= LIFE_RULES.heavyRainMm ? '大雨' : '強風'}`, body: '檢查手電筒、電池、飲用水存量' });
  return out;
}

/**
 * 生活資訊推播排程：早上的提醒排在個人摘要時間（已過就馬上），勿擾時段延後；已送過的 key 不重送。
 * 只讀快取算出來，不為推播另外查詢。
 */
export function planLifePushes(list: Array<{ key: string; title: string; body: string }>, today: string, digestTime: string, nowMs: number, delivered: Set<string>, afterQuietFn: (ms: number) => number) {
  const morning = Date.parse(`${today}T${digestTime}:00+08:00`);
  return list.filter((p) => !delivered.has(p.key)).map((p) => ({ id: p.key, at: afterQuietFn(Math.max(nowMs, morning)), title: p.title, body: p.body, keys: [p.key], url: '/life' }));
}
