/**
 * 寵物的天氣與冷熱（issue 197）：背景天氣選「跟著現在」時，用首頁生活資訊已快取的預報換成實際天氣；
 * 不另外抓網路。冷熱決定待機時穿插的天氣動作（躲雨、撲雪花、喘氣、縮成一團）。純函式。
 */
import type { Forecast } from './life/weather';
import type { PetMotion, PetScene } from './pet';
import { petSeasonOf } from './petArt';

export type PetSky = Exclude<PetScene['weather'], 'auto'>;
export type PetClimate = 'hot' | 'cold' | null;
/** 現在這個小時的天氣（體感溫度優先） */
export interface PetLiveWeather { sky: PetSky; temp: number | null }

export const PET_HOT_C = 30;
export const PET_COLD_C = 12;

/** WMO 天氣代碼 → 舞台天氣 */
export function petSkyOfCode(code: number): PetSky {
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if (code === 45 || code === 48) return 'fog';
  if (code === 0 || code === 1) return 'sunny';
  return 'cloudy';
}

/** 預報裡台北時間「現在這個小時」的天氣；快取沒有這個小時（太舊）時回 null */
export function petLiveWeather(f: Forecast | null | undefined, nowMs: number): PetLiveWeather | null {
  if (!f || !Array.isArray(f.hourly)) return null;
  const key = new Date(nowMs + 8 * 3600000).toISOString().slice(0, 13);
  const h = f.hourly.find((x) => typeof x.time === 'string' && x.time.slice(0, 13) === key);
  if (!h) return null;
  const temp = typeof h.feels === 'number' ? h.feels : typeof h.temp === 'number' ? h.temp : null;
  return { sky: petSkyOfCode(h.code), temp };
}

/**
 * 把背景換成畫得出來的天氣，並算出冷熱：
 * - 「跟著現在」：用現在的天氣（沒有時退回晴）；冷熱看溫度（≥30°C 熱、≤12°C 冷），沒有溫度時同手選
 * - 手選：下雪＝冷；夏天＋晴＝熱
 * - 季節「依現在月份」換成實際季節
 */
export function resolvePetScene(scene: PetScene, live: PetLiveWeather | null, nowMs: number = Date.now()): { scene: PetScene; climate: PetClimate } {
  const season = petSeasonOf(scene, nowMs);
  const auto = scene.weather === 'auto';
  const sky: PetSky = auto ? live?.sky ?? 'sunny' : (scene.weather as PetSky);
  const temp = auto ? live?.temp ?? null : null;
  let climate: PetClimate = null;
  if (sky === 'snow') climate = 'cold';
  else if (temp != null) climate = temp >= PET_HOT_C ? 'hot' : temp <= PET_COLD_C ? 'cold' : null;
  else if (season === 'summer' && sky === 'sunny') climate = 'hot';
  return { scene: { ...scene, season, weather: sky }, climate };
}

/** 天氣動作的情境：戶外下雨（含雷雨）、室內看雨、下雪、熱、冷 */
export type PetWeatherMood = 'rain' | 'rainIn' | 'snow' | 'hot' | 'cold';

/** 天氣動作（舞台待機時穿插；只在這台裝置播放，不寫照顧紀錄、不影響生理需求）：台詞只描述樣子 */
export const PET_WEATHER_MOTIONS: Record<PetWeatherMood, readonly PetMotion[]> = {
  rain: [['shelter', '躲雨', 3.2, '（躲起來看雨）'], ['shakedry', '抖水', 1.3, '（甩一甩，水珠四濺）']],
  rainIn: [['gazeout', '看窗外', 2.8, '（望著窗外的雨）']],
  snow: [['snowpounce', '撲雪花', 1.6, '（撲向飄下來的雪花）'], ['snowsniff', '聞雪', 2, '（低頭聞聞地上的雪）']],
  hot: [['pant', '吐舌喘氣', 2.2, '（熱得吐舌頭）'], ['sprawl', '貼地趴著', 3.2, '（攤平貼著涼涼的地板）']],
  cold: [['huddle', '縮成一團', 2.8, '（縮成一團取暖）']],
};

/** 現在適用的天氣動作情境（帶出門時不播天氣動作，由舞台判斷） */
export function petWeatherMoods(scene: PetScene, climate: PetClimate): PetWeatherMood[] {
  const out: PetWeatherMood[] = [];
  if (scene.weather === 'rain' || scene.weather === 'storm') out.push(scene.far === 'window' ? 'rainIn' : 'rain');
  if (scene.weather === 'snow' && scene.far !== 'window') out.push('snow');
  if (climate) out.push(climate);
  return out;
}
