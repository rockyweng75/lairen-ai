import { describe, expect, it } from 'vitest';
import { DEFAULT_PET_SCENE, normalizePet, petLiveWeather, petSkyOfCode, petWeatherMoods, resolvePetScene, type Forecast, type PetScene } from '../src';

const hour = (time: string, code: number, temp: number, feels: number | null = null) => ({ time, temp, feels, rainProb: 0, rain: 0, humidity: 70, code, gust: null });
const fc = (...hourly: ReturnType<typeof hour>[]): Forecast => ({ hourly, daily: [] });
// 2026-12-16 14:20 台北＝06:20Z
const NOW = Date.parse('2026-12-16T06:20:00Z');
const scene = (x: Partial<PetScene>): PetScene => ({ ...DEFAULT_PET_SCENE, season: 'spring', ...x });

describe('#197 寵物天氣', () => {
  it('WMO 天氣代碼對應', () => {
    expect([0, 1].map(petSkyOfCode)).toEqual(['sunny', 'sunny']);
    expect([2, 3, 45, 48].map(petSkyOfCode)).toEqual(['cloudy', 'cloudy', 'fog', 'fog']);
    expect([51, 61, 67, 80, 82].map(petSkyOfCode).every((x) => x === 'rain')).toBe(true);
    expect([95, 96, 99].map(petSkyOfCode).every((x) => x === 'storm')).toBe(true);
    expect([71, 75, 77, 85, 86].map(petSkyOfCode).every((x) => x === 'snow')).toBe(true);
  });

  it('取台北時間現在這個小時；體感溫度優先；沒有這個小時回 null', () => {
    const f = fc(hour('2026-12-16T13:00', 3, 20), hour('2026-12-16T14:00', 61, 18, 16));
    expect(petLiveWeather(f, NOW)).toEqual({ sky: 'rain', temp: 16 });
    expect(petLiveWeather(fc(hour('2026-12-16T14:00', 0, 31)), NOW)).toEqual({ sky: 'sunny', temp: 31 });
    expect(petLiveWeather(fc(hour('2026-12-15T14:00', 0, 20)), NOW)).toBeNull();
    expect(petLiveWeather(null, NOW)).toBeNull();
  });

  it('跟著現在：換成實際天氣，冷熱看溫度；沒有天氣退回晴', () => {
    expect(resolvePetScene(scene({ weather: 'auto' }), { sky: 'rain', temp: 20 })).toEqual({ scene: scene({ weather: 'rain' }), climate: null });
    expect(resolvePetScene(scene({ weather: 'auto' }), { sky: 'sunny', temp: 30 }).climate).toBe('hot');
    expect(resolvePetScene(scene({ weather: 'auto' }), { sky: 'cloudy', temp: 12 }).climate).toBe('cold');
    expect(resolvePetScene(scene({ weather: 'auto', season: 'summer' }), { sky: 'sunny', temp: 25 }).climate).toBeNull();
    expect(resolvePetScene(scene({ weather: 'auto' }), null)).toEqual({ scene: scene({ weather: 'sunny' }), climate: null });
    expect(resolvePetScene(scene({ weather: 'auto' }), { sky: 'snow', temp: 15 }).climate).toBe('cold');
  });

  it('手選：下雪冷、夏天晴天熱，不看現在天氣', () => {
    expect(resolvePetScene(scene({ weather: 'snow' }), { sky: 'sunny', temp: 35 })).toEqual({ scene: scene({ weather: 'snow' }), climate: 'cold' });
    expect(resolvePetScene(scene({ weather: 'sunny', season: 'summer' }), null).climate).toBe('hot');
    expect(resolvePetScene(scene({ weather: 'cloudy', season: 'summer' }), null).climate).toBeNull();
  });

  it('天氣動作情境：戶外雨躲雨、室內看窗外、室內下雪不撲雪', () => {
    expect(petWeatherMoods(scene({ weather: 'rain', far: 'hill' }), null)).toEqual(['rain']);
    expect(petWeatherMoods(scene({ weather: 'rain', far: 'window' }), null)).toEqual(['rainIn']);
    expect(petWeatherMoods(scene({ weather: 'snow', far: 'forest' }), 'cold')).toEqual(['snow', 'cold']);
    expect(petWeatherMoods(scene({ weather: 'snow', far: 'window' }), 'cold')).toEqual(['cold']);
    expect(petWeatherMoods(scene({ weather: 'sunny' }), 'hot')).toEqual(['hot']);
    expect(petWeatherMoods(scene({ weather: 'cloudy' }), null)).toEqual([]);
  });

  it('auto 是合法的背景天氣；不認得的值退回預設', () => {
    expect(normalizePet(undefined, { weather: 'auto' }).scene.weather).toBe('auto');
    expect(normalizePet(undefined, { weather: 'storm' }).scene.weather).toBe('storm');
    expect(normalizePet(undefined, { weather: 'hail' as never }).scene.weather).toBe('auto');
  });

  it('季節依現在月份：resolvePetScene 換成實際季節；雷雨也躲雨', () => {
    expect(resolvePetScene(scene({ season: 'auto' }), null, NOW).scene.season).toBe('winter');
    expect(resolvePetScene(scene({ season: 'auto', weather: 'sunny' }), null, Date.parse('2026-07-01T04:00:00Z'))).toMatchObject({ scene: { season: 'summer' }, climate: 'hot' });
    expect(petWeatherMoods(scene({ weather: 'storm', far: 'hill' }), null)).toEqual(['rain']);
    expect(petWeatherMoods(scene({ weather: 'storm', far: 'window' }), null)).toEqual(['rainIn']);
    expect(petWeatherMoods(scene({ weather: 'fog' }), null)).toEqual([]);
  });
});
