import { FUEL_LABEL, LIFE_TOPIC_LABEL, SUSPENSION_LABEL, fetchSuspension, fetchWeather, oilHistory, cachedDraws, type Forecast, type InvoiceDraw, type LifeTopic, type OilPrice, type Suspension } from '@home/shared';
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
}

const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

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
    case 'rail': case 'bus':
      return { text: `${LIFE_TOPIC_LABEL[topic]}在生活資訊的交通頁，要先設定常用路線。`, link: { label: '前往交通', href: '/life/transit' } };
    default:
      return { text: `${LIFE_TOPIC_LABEL[topic]}目前沒有提供，可以到生活資訊看看有哪些資料。`, link };
  }
}

export async function lifeAnswer(topic: LifeTopic, date: string | null, today: string): Promise<{ text: string; link: { label: string; href: string } }> {
  const settings = await loadLifeSettings().catch(() => null);
  const loc = settings?.locations[0];
  const c: LifeCache = { place: loc?.label };
  try {
    if ((topic === 'weather' || topic === 'rain') && loc) c.weather = (await fetchWeather(lifeFetcher, loc, 'cacheOnly'))?.data ?? null;
    if (topic === 'oil') c.oil = await oilHistory(lifeFetcher);
    if (topic === 'invoice') c.draws = await cachedDraws(lifeFetcher);
    if (topic === 'suspension') c.suspension = (await fetchSuspension(lifeFetcher, 'cacheOnly')).data;
  } catch { /* 沒有快取 */ }
  return formatLifeAnswer(topic, date, today, c);
}
