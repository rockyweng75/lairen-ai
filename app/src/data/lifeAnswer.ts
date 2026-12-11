import { FESTIVALS, FUEL_LABEL, LIFE_TOPIC_LABEL, SUSPENSION_LABEL, almanacOf, cachedCalendar, fetchSuspension, fetchWeather, isHoliday, longHolidays, makeupWorkdays, oilHistory, cachedDraws, sunscreenWindow, upcomingFestivals, uvLevel, weekdayOfDate, type CalendarDay, type FestivalName, type Forecast, type InvoiceDraw, type LifeTopic, type OilPrice, type Suspension } from '@home/shared';
import { lifeFetcher, loadLifeSettings } from './life';

/**
 * ＃108 生活資訊意圖：只讀已下載的快取回答，不發請求（遵守來源開關與每日請求預算，
 * 更新交給生活資訊畫面）。沒有快取時引導到生活資訊。
 */
export interface LifeCache {
  place?: string;
  weather?: Forecast | null;
  oil?: OilPrice[];
  draws?: InvoiceDraw[];
  suspension?: Suspension | null;
  /** 辦公日曆（一年抓一次的快取） */
  calendar?: CalendarDay[];
  /** 使用者原句（節日要知道問哪一個） */
  question?: string;
}

const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const mdw = (iso: string) => `${md(iso)}（${'日一二三四五六'[weekdayOfDate(iso)]}）`;
const inDays = (n: number) => (n === 0 ? '就是今天' : n === 1 ? '明天' : `還有 ${n} 天`);
const festivalIn = (q: string | undefined): FestivalName | null => {
  if (!q) return null;
  if (/過年|春節/.test(q)) return '春節';
  return FESTIVALS.find((f) => q.includes(f)) ?? null;
};

/** 純函式：依主題組回答（測試用） */
export function formatLifeAnswer(topic: LifeTopic, date: string | null, today: string, c: LifeCache): { text: string; link: { label: string; href: string } } {
  const link = { label: `查看${LIFE_TOPIC_LABEL[topic]}`, href: '/life' };
  const none = { text: `還沒有${LIFE_TOPIC_LABEL[topic]}的資料，打開生活資訊更新一下。`, link };
  switch (topic) {
    case 'weather': case 'rain': {
      const day = c.weather?.daily.find((d) => d.date === (date ?? today));
      if (!day) return none;
      const when = (date ?? today) === today ? '今天' : md(date!);
      const base = `${c.place ? `${c.place}` : ''}${when} ${Math.round(day.min)}–${Math.round(day.max)}°C，降雨機率 ${day.rainProb}%`;
      return { text: topic === 'rain' ? `${base}。${day.rainProb >= 50 ? '記得帶傘。' : day.rainProb >= 30 ? '可能會下，帶把傘比較保險。' : '應該不太會下雨。'}` : `${base}。`, link };
    }
    case 'oil': {
      const last = c.oil?.[c.oil.length - 1];
      if (!last) return none;
      const list = (['92', '95', '98', 'diesel'] as const).filter((k) => last.prices[k] != null).map((k) => `${FUEL_LABEL[k]} ${last.prices[k]}`);
      return { text: `中油 ${md(last.effective)} 起：${list.join('、')} 元／公升。`, link };
    }
    case 'invoice': {
      const d = c.draws?.[0];
      if (!d) return none;
      return { text: `最新一期（${d.period}）特別獎 ${d.special ?? '—'}、特獎 ${d.grand ?? '—'}。到生活資訊可以和你的發票對獎。`, link: { label: '前往發票對獎', href: '/life/invoice' } };
    }
    case 'suspension': {
      const s = c.suspension;
      if (!s) return none;
      if (!s.active || !s.entries.length) return { text: '目前沒有停班停課公告，以人事行政總處公告為準。', link: { label: '查看停班停課', href: '/life/suspension' } };
      return { text: s.entries.slice(0, 4).map((e) => `${e.county}：${SUSPENSION_LABEL[e.status]}`).join('；') + '。以人事行政總處公告為準。', link: { label: '查看停班停課', href: '/life/suspension' } };
    }
    case 'uv': {
      const d = date ?? today;
      const day = c.weather?.daily.find((x) => x.date === d);
      if (!day || day.uvMax == null) return none;
      const when = d === today ? '今天' : md(d);
      const w = c.weather ? sunscreenWindow(c.weather, d) : null;
      return { text: `${c.place ?? ''}${when}紫外線最高 ${Math.round(day.uvMax)}（${uvLevel(day.uvMax).label}）。${w ? `${w.from}–${w.to} 出門記得防曬。` : '不太需要特別防曬。'}`, link };
    }
    case 'sun': {
      const d = date ?? today;
      const day = c.weather?.daily.find((x) => x.date === d);
      if (!day?.sunrise || !day.sunset) return none;
      return { text: `${c.place ?? ''}${d === today ? '今天' : md(d)}日出 ${day.sunrise}、日落 ${day.sunset}。`, link };
    }
    case 'almanac': {
      const d = date ?? today;
      const a = almanacOf(d);
      const almLink = { label: '查看農民曆', href: '/life/almanac' };
      if (!a) return { text: '這一天超出農曆資料範圍。', link: almLink };
      const term = a.termToday ? `${d === today ? '今天' : '當天'}是${a.termToday}` : `節氣：${a.current.name}，下一個${a.next.name}在 ${md(a.next.date)}（${inDays(a.next.days)}）`;
      return { text: `${d === today ? '今天' : md(d)}農曆${a.lunar}，${a.year.name}年（${a.year.zodiac}）。${term}。宜：${a.yi.slice(0, 4).join('、') || '—'}；忌：${a.ji.slice(0, 4).join('、') || '—'}。`, link: almLink };
    }
    case 'festival': {
      const name = festivalIn(c.question);
      const list = upcomingFestivals(today, 12);
      const almLink = { label: '查看農民曆', href: '/life/almanac' };
      const hit = name ? list.find((f) => f.name === name) : null;
      if (hit) return { text: `${hit.name}是 ${mdw(hit.date)}，${inDays(hit.days)}。`, link: almLink };
      if (name) return { text: `查不到下一個${name}的日期。`, link: almLink };
      return { text: `接下來的節日：${list.slice(0, 3).map((f) => `${f.name} ${md(f.date)}`).join('、')}。`, link: almLink };
    }
    case 'holiday': {
      const cal = c.calendar ?? [];
      const planLink = { label: '查看家庭計劃', href: '/plans' };
      if (!cal.length) return { text: '還沒有今年的辦公日曆，打開家庭計劃或生活資訊時會自動下載。', link: planLink };
      if (date) {
        const day = cal.find((x) => x.date === date);
        // 辦公日曆是整年逐日列出；查不到代表那一年還沒下載，不用週末猜（國定假日會猜錯）
        if (!day) return { text: `還沒有 ${date.slice(0, 4)} 年的辦公日曆，以人事行政總處公告為準。`, link: planLink };
        const off = isHoliday(cal, date);
        return { text: `${mdw(date)}${off ? '放假' : '要上班'}${day?.note ? `（${day.note}）` : ''}。以人事行政總處公告為準。`, link: planLink };
      }
      const next = longHolidays(cal).find((h) => h.to >= today);
      const makeup = makeupWorkdays(cal).find((x) => x.date >= today);
      const parts = [next ? `下一個連假是${next.name}，${md(next.from)}–${md(next.to)} 共 ${next.days} 天` : '今年剩下沒有連假了', ...(makeup ? [`${mdw(makeup.date)}要補班`] : [])];
      return { text: `${parts.join('；')}。以人事行政總處公告為準。`, link: planLink };
    }
    case 'rail': case 'bus':
      return { text: `${LIFE_TOPIC_LABEL[topic]}在生活資訊的交通頁，要先設定常用路線。`, link: { label: '前往交通', href: '/life/transit' } };
    default:
      return { text: `${LIFE_TOPIC_LABEL[topic]}目前沒有提供，可以到生活資訊看看有哪些資料。`, link };
  }
}

/** 不需要生活資訊模組的主題：農曆、節日在手機上算，辦公日曆家庭計劃也會下載 */
export const LOCAL_LIFE_TOPICS: readonly LifeTopic[] = ['almanac', 'festival', 'holiday'];

export async function lifeAnswer(topic: LifeTopic, date: string | null, today: string, question?: string): Promise<{ text: string; link: { label: string; href: string } }> {
  const settings = await loadLifeSettings().catch(() => null);
  const loc = settings?.locations[0];
  const c: LifeCache = { place: loc?.label, question };
  try {
    if ((topic === 'weather' || topic === 'rain' || topic === 'uv' || topic === 'sun') && loc) c.weather = (await fetchWeather(lifeFetcher, loc, 'cacheOnly'))?.data ?? null;
    if (topic === 'oil') c.oil = await oilHistory(lifeFetcher);
    if (topic === 'invoice') c.draws = await cachedDraws(lifeFetcher);
    if (topic === 'holiday') c.calendar = await cachedCalendar(lifeFetcher, Date.now());
    if (topic === 'suspension') c.suspension = (await fetchSuspension(lifeFetcher, 'cacheOnly')).data;
  } catch { /* 沒有快取 */ }
  return formatLifeAnswer(topic, date, today, c);
}
