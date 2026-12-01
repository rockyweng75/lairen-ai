import { describe, expect, it } from 'vitest';
import { aqiTone, beaufort, lifeA11y, trendOf, uvLevel, weatherKind, windLevel, parseForecast, forecastUrl } from '../src';

describe('#102 生活資訊圖示與等級', () => {
  it('天氣代碼對應圖示種類（與 weatherText 同分界）', () => {
    expect([0, 1, 2, 3, 45, 51, 61, 65, 71, 80, 82, 95, 99, 90].map(weatherKind)).toEqual(
      ['clear', 'partly', 'partly', 'cloudy', 'fog', 'drizzle', 'rain', 'heavyRain', 'snow', 'rain', 'heavyRain', 'thunder', 'thunder', 'unknown']);
  });
  it('紫外線分級：低、中、高、過量、危險，顏色只用四種狀態色', () => {
    expect([0, 2, 3, 5, 6, 7, 8, 10, 11, 14].map((v) => uvLevel(v).label)).toEqual(['低', '低', '中', '中', '高', '高', '過量', '過量', '危險', '危險']);
    expect([1, 4, 7, 9].map((v) => uvLevel(v).tone)).toEqual(['info', 'caution', 'warning', 'danger']);
    expect(uvLevel(2.4).label).toBe('低');
    expect(uvLevel(2.6).label).toBe('中');
  });
  it('空氣品質分級', () => {
    expect([10, 50, 51, 100, 101, 150, 151, 400].map((v) => aqiTone(v).tone)).toEqual(['info', 'info', 'caution', 'caution', 'warning', 'warning', 'danger', 'danger']);
    expect(aqiTone(120).label).toBe('敏感族群');
  });
  it('蒲福風級與顏色', () => {
    expect([0, 0.3, 1.5, 3, 5, 7.9, 8, 11, 14, 18, 40].map(beaufort)).toEqual([0, 1, 1, 2, 3, 4, 5, 6, 7, 8, 12]);
    expect(windLevel(3).tone).toBe('info');
    expect(windLevel(12).tone).toBe('warning');
    expect(windLevel(20).tone).toBe('danger');
  });
  it('漲跌方向', () => {
    expect([1.2, -0.5, 0, undefined, null].map(trendOf)).toEqual(['up', 'down', 'flat', 'flat', 'flat']);
  });
  it('無障礙標籤唸出完整文字', () => {
    expect(lifeA11y.uv(7)).toBe('紫外線指數 7，高');
    expect(lifeA11y.aqi(42)).toBe('空氣品質指標 42，良好');
    expect(lifeA11y.rain(60)).toBe('降雨機率 60%');
    expect(lifeA11y.wind(3.24)).toBe('風速每秒 3.2 公尺，2 級');
    expect(lifeA11y.weather(61, 21.6)).toBe('雨，22 度');
    expect(lifeA11y.oil('95 無鉛', 31.2, 0.3)).toBe('95 無鉛 31.2 元，漲 0.3 元');
    expect(lifeA11y.oil('柴油', 28, -0.2)).toBe('柴油 28 元，跌 0.2 元');
    expect(lifeA11y.oil('柴油', 28, 0)).toBe('柴油 28 元，不調整');
  });
  it('預報網址多抓紫外線與風速；舊快取沒有這些欄位時是 null', () => {
    expect(forecastUrl(25, 121)).toContain('uv_index');
    expect(forecastUrl(25, 121)).toContain('wind_speed_10m');
    const f = parseForecast(JSON.stringify({ hourly: { time: ['2026-12-01T10:00'], temperature_2m: [20] }, daily: { time: ['2026-12-01'] } }));
    expect(f.hourly[0].uv).toBeNull();
    expect(f.hourly[0].wind).toBeNull();
    expect(f.daily[0].uvMax).toBeNull();
    const g = parseForecast(JSON.stringify({ hourly: { time: ['2026-12-01T10:00'], uv_index: [6.5], wind_speed_10m: [4] }, daily: { time: ['2026-12-01'], uv_index_max: [8] } }));
    expect(g.hourly[0].uv).toBe(6.5);
    expect(g.hourly[0].wind).toBe(4);
    expect(g.daily[0].uvMax).toBe(8);
  });
});
