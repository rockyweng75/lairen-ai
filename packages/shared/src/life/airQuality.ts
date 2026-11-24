import { meteoGet, type MeteoAccessArg } from './openMeteo';
import type { LifeFetcher, LifeMode, LifeResult } from './fetcher';
import { findDistrict } from './districts';
import { LIFE_SOURCES, LIFE_TTL } from './sources';
import { taipeiDate, taipeiTime } from './time';

/**
 * 空氣品質（#49）：Open-Meteo Air Quality（免金鑰，CAMS 全球模型推估，台灣解析度約 45 公里）。
 * 與天氣同一次排程（每地點每小時最多 1 次）。環境部測站資料需 api_key，未實作（可列為選用 BYOK）。
 */
export function airQualityUrl(lat: number, lon: number): string {
  return `${LIFE_SOURCES.airQuality.endpoint}?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&hourly=pm2_5,us_aqi&forecast_days=5&timezone=Asia%2FTaipei`;
}

export interface AirHour { time: string; aqi: number | null; pm25: number | null }
export interface AirQuality { hourly: AirHour[] }

export function parseAirQuality(text: string): AirQuality {
  const j = JSON.parse(text) as { hourly?: { time?: string[]; us_aqi?: Array<number | null>; pm2_5?: Array<number | null> }; error?: boolean };
  if (j.error || !j.hourly?.time?.length) throw new Error('沒有空品資料');
  return { hourly: j.hourly.time.map((time, i) => ({ time, aqi: j.hourly!.us_aqi?.[i] ?? null, pm25: j.hourly!.pm2_5?.[i] ?? null })) };
}

/** AQI 等級（美國 AQI，和環境部 AQI 分級一致） */
export function aqiLevel(aqi: number): { label: string; bad: boolean } {
  if (aqi <= 50) return { label: '良好', bad: false };
  if (aqi <= 100) return { label: '普通', bad: false };
  if (aqi <= 150) return { label: '對敏感族群不健康', bad: true };
  if (aqi <= 200) return { label: '對所有族群不健康', bad: true };
  if (aqi <= 300) return { label: '非常不健康', bad: true };
  return { label: '危害', bad: true };
}

export function currentAir(a: AirQuality, nowMs: number): AirHour | null {
  const key = `${taipeiDate(nowMs)}T${taipeiTime(nowMs).slice(0, 2)}:00`;
  return a.hourly.find((h) => h.time === key && h.aqi != null) ?? a.hourly.find((h) => h.aqi != null) ?? null;
}

/** 每天白天（08–18 時）最高 AQI */
export function dailyAqi(a: AirQuality): Array<{ date: string; max: number }> {
  const m = new Map<string, number>();
  for (const h of a.hourly) {
    const hh = h.time.slice(11, 13);
    if (h.aqi == null || hh < '08' || hh > '18') continue;
    const d = h.time.slice(0, 10);
    m.set(d, Math.max(m.get(d) ?? 0, h.aqi));
  }
  return [...m].map(([date, max]) => ({ date, max })).sort((x, y) => x.date.localeCompare(y.date));
}

export function fetchAirQuality(f: LifeFetcher, district: string, mode: LifeMode = 'auto', access?: MeteoAccessArg): Promise<LifeResult<AirQuality>> | null {
  const d = findDistrict(district);
  if (!d) return null;
  return meteoGet(f, access, { key: `air.${district}`, source: 'airQuality', url: airQualityUrl(d.lat, d.lon), ttl: LIFE_TTL.airQuality, mode, parse: parseAirQuality });
}
