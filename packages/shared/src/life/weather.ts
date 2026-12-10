import { LIFE_SOURCES } from './sources';
import { taipeiDate, taipeiTime } from './time';

/** Open-Meteo Forecast（免金鑰；timezone=Asia/Taipei）。欄位見 https://open-meteo.com/en/docs */
export const FORECAST_HOURLY = ['temperature_2m', 'apparent_temperature', 'precipitation_probability', 'precipitation', 'relative_humidity_2m', 'weather_code', 'wind_gusts_10m', 'wind_speed_10m', 'uv_index'] as const;
export const FORECAST_DAILY = ['weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_probability_max', 'precipitation_sum', 'wind_gusts_10m_max', 'uv_index_max', 'sunrise', 'sunset'] as const;

export function forecastUrl(lat: number, lon: number): string {
  const q = [
    `latitude=${lat.toFixed(2)}`, `longitude=${lon.toFixed(2)}`,
    `hourly=${FORECAST_HOURLY.join(',')}`, `daily=${FORECAST_DAILY.join(',')}`,
    'forecast_days=7', 'timezone=Asia%2FTaipei', 'wind_speed_unit=ms',
  ];
  return `${LIFE_SOURCES.weather.endpoint}?${q.join('&')}`;
}

export interface HourWeather { time: string; temp: number; feels: number | null; rainProb: number; rain: number; humidity: number; code: number; gust: number | null;
  /** #102 平均風速（m/s）、紫外線指數；舊快取沒有這兩欄時是 null（畫面不顯示） */
  wind?: number | null; uv?: number | null }
export interface DayWeather { date: string; code: number; max: number; min: number; rainProb: number; rainSum: number; gustMax: number | null; uvMax?: number | null;
  /** #64 日出日落（HH:mm，台北時間；舊快取沒有時 null） */
  sunrise?: string | null; sunset?: string | null }
export interface Forecast { hourly: HourWeather[]; daily: DayWeather[] }

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const hhmm = (v: unknown) => (typeof v === 'string' && /T\d\d:\d\d/.test(v) ? v.slice(11, 16) : null);
const numOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** 解析 Open-Meteo 回應（時間是 Asia/Taipei 的 YYYY-MM-DDTHH:mm） */
export function parseForecast(text: string): Forecast {
  const j = JSON.parse(text) as { hourly?: Record<string, unknown[]>; daily?: Record<string, unknown[]>; error?: boolean; reason?: string };
  if (j.error) throw new Error(j.reason ?? 'error');
  const h = j.hourly ?? {};
  const d = j.daily ?? {};
  const ht = (h.time ?? []) as string[];
  const dt = (d.time ?? []) as string[];
  if (!ht.length || !dt.length) throw new Error('沒有預報資料');
  return {
    hourly: ht.map((time, i) => ({
      time, temp: num(h.temperature_2m?.[i]), feels: numOrNull(h.apparent_temperature?.[i]), rainProb: num(h.precipitation_probability?.[i]),
      rain: num(h.precipitation?.[i]), humidity: num(h.relative_humidity_2m?.[i]), code: num(h.weather_code?.[i]), gust: numOrNull(h.wind_gusts_10m?.[i]),
      wind: numOrNull(h.wind_speed_10m?.[i]), uv: numOrNull(h.uv_index?.[i]),
    })),
    daily: dt.map((date, i) => ({
      date, code: num(d.weather_code?.[i]), max: num(d.temperature_2m_max?.[i]), min: num(d.temperature_2m_min?.[i]),
      rainProb: num(d.precipitation_probability_max?.[i]), rainSum: num(d.precipitation_sum?.[i]), gustMax: numOrNull(d.wind_gusts_10m_max?.[i]), uvMax: numOrNull(d.uv_index_max?.[i]),
      sunrise: hhmm(d.sunrise?.[i]), sunset: hhmm(d.sunset?.[i]),
    })),
  };
}

/** #64 防曬時段：某天紫外線 ≥ 3（中量以上）的第一個到最後一個小時；沒有時 null */
export function sunscreenWindow(f: Forecast, date: string): { from: string; to: string; peak: number } | null {
  const hs = f.hourly.filter((h) => h.time.startsWith(date) && (h.uv ?? 0) >= 3);
  if (!hs.length) return null;
  const last = hs[hs.length - 1].time.slice(11, 13);
  return { from: hs[0].time.slice(11, 16), to: `${String(Number(last) + 1).padStart(2, '0')}:00`, peak: Math.max(...hs.map((h) => h.uv ?? 0)) };
}

/** WMO 天氣代碼 → 中文 */
export function weatherText(code: number): string {
  if (code === 0) return '晴';
  if (code === 1) return '晴時多雲';
  if (code === 2) return '多雲';
  if (code === 3) return '陰';
  if (code === 45 || code === 48) return '霧';
  if (code >= 51 && code <= 57) return '毛毛雨';
  if (code >= 61 && code <= 67) return code >= 65 ? '大雨' : '雨';
  if (code >= 71 && code <= 77) return '雪';
  if (code >= 80 && code <= 82) return code === 82 ? '豪大陣雨' : '陣雨';
  if (code >= 95) return '雷雨';
  return '—';
}

/** 目前這一小時（沒有就第一筆） */
export function currentHour(f: Forecast, nowMs: number): HourWeather | null {
  const key = `${taipeiDate(nowMs)}T${taipeiTime(nowMs).slice(0, 2)}:00`;
  return f.hourly.find((h) => h.time === key) ?? f.hourly[0] ?? null;
}

/** 從現在起逐 3 小時（預設 6 格） */
export function every3h(f: Forecast, nowMs: number, n = 6): HourWeather[] {
  const cur = currentHour(f, nowMs);
  const start = cur ? f.hourly.indexOf(cur) : 0;
  const out: HourWeather[] = [];
  for (let i = start; i < f.hourly.length && out.length < n; i += 3) out.push(f.hourly[i]);
  return out;
}

export const dayOf = (f: Forecast, date: string) => f.daily.find((d) => d.date === date) ?? null;
