import { aqiLevel } from './airQuality';
import { weatherText } from './weather';

/**
 * #102 生活資訊的圖示與等級：畫面用「圖示＋數值」，等級顏色只用 danger／warning／caution／info 四種狀態色，
 * 螢幕閱讀器唸完整文字（a11y 標籤由這裡產生，畫面不自己拼）。這裡只回傳語意代號，圖示名稱在 App 端對應。
 */
export type LevelTone = 'info' | 'caution' | 'warning' | 'danger';

export type WeatherKind = 'clear' | 'partly' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'heavyRain' | 'snow' | 'thunder' | 'unknown';

/** WMO 天氣代碼 → 圖示種類（與 weatherText 同一套分界） */
export function weatherKind(code: number): WeatherKind {
  if (code === 0) return 'clear';
  if (code === 1 || code === 2) return 'partly';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if (code >= 61 && code <= 67) return code >= 65 ? 'heavyRain' : 'rain';
  if (code >= 71 && code <= 77) return 'snow';
  if (code >= 80 && code <= 82) return code === 82 ? 'heavyRain' : 'rain';
  if (code >= 95) return 'thunder';
  return 'unknown';
}

export interface Level { label: string; tone: LevelTone }

/** 紫外線指數分級（環境部：0–2 低量、3–5 中量、6–7 高量、8–10 過量、11 以上危險；畫面用短字） */
export function uvLevel(uv: number): Level {
  const v = Math.round(uv);
  if (v <= 2) return { label: '低', tone: 'info' };
  if (v <= 5) return { label: '中', tone: 'caution' };
  if (v <= 7) return { label: '高', tone: 'warning' };
  if (v <= 10) return { label: '過量', tone: 'danger' };
  return { label: '危險', tone: 'danger' };
}

/** 空氣品質等級的短字與顏色（完整文字仍用 aqiLevel） */
export function aqiTone(aqi: number): Level {
  const v = Math.round(aqi);
  if (v <= 50) return { label: '良好', tone: 'info' };
  if (v <= 100) return { label: '普通', tone: 'caution' };
  if (v <= 150) return { label: '敏感族群', tone: 'warning' };
  return { label: '不健康', tone: 'danger' };
}

/** 蒲福風級（平均風速 m/s） */
export function beaufort(ms: number): number {
  const edges = [0.3, 1.6, 3.4, 5.5, 8.0, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7];
  const i = edges.findIndex((e) => ms < e);
  return i === -1 ? 12 : i;
}
export function windLevel(ms: number): Level {
  const b = beaufort(ms);
  return { label: `${b} 級`, tone: b >= 8 ? 'danger' : b >= 6 ? 'warning' : 'info' };
}

/** 漲跌方向（箭頭；不只靠顏色） */
export type Trend = 'up' | 'down' | 'flat';
export const trendOf = (d: number | null | undefined): Trend => (!d ? 'flat' : d > 0 ? 'up' : 'down');

const fmt = (n: number) => String(Math.round(n * 10) / 10);

/** 螢幕閱讀器標籤：圖示旁只有數值，標籤要唸出完整意思 */
export const lifeA11y = {
  weather: (code: number, temp: number) => `${weatherText(code)}，${Math.round(temp)} 度`,
  rain: (prob: number) => `降雨機率 ${Math.round(prob)}%`,
  uv: (uv: number) => `紫外線指數 ${Math.round(uv)}，${uvLevel(uv).label}`,
  aqi: (aqi: number) => `空氣品質指標 ${Math.round(aqi)}，${aqiLevel(aqi).label}`,
  wind: (ms: number) => `風速每秒 ${fmt(ms)} 公尺，${beaufort(ms)} 級`,
  humidity: (h: number) => `濕度 ${Math.round(h)}%`,
  oil: (label: string, price: number | null | undefined, d: number | null | undefined) =>
    `${label} ${price ?? '沒有牌價'}${price != null ? ' 元' : ''}，${d === undefined || d === null ? '尚無調幅' : d === 0 ? '不調整' : `${d > 0 ? '漲' : '跌'} ${Math.abs(d)} 元`}`,
};
