import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LIFE_SOURCES, sourceAttributions, sourceCredit } from '../src/life/sources';

const privacy = readFileSync(join(__dirname, '../../../docs/legal/privacy.md'), 'utf8');
const section = privacy.slice(privacy.indexOf('### 3.2'), privacy.indexOf('### 3.3'));

describe('#100 資料來源標示', () => {
  it('每個來源都有標示、授權名稱、查證日期與處理說明', () => {
    for (const s of Object.values(LIFE_SOURCES)) {
      expect(s.attribution, s.id).toBeTruthy();
      expect(s.licenseName, s.id).toBeTruthy();
      expect(s.checkedAt, s.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(s.processing, s.id).toBeTruthy();
      if (s.licenseUrl) expect(s.licenseUrl, s.id).toMatch(/^https:\/\//);
    }
  });
  it('啟用中的來源都列在隱私權政策 §3.2', () => {
    for (const s of Object.values(LIFE_SOURCES).filter((x) => x.active)) expect(section, s.id).toContain(s.privacyName);
  });
  it('Open-Meteo 有 CC BY 標示；空品另列 Copernicus CAMS（資料年份）', () => {
    expect(sourceAttributions(['weather'])).toEqual([{ text: 'Weather data by Open-Meteo.com', url: 'https://open-meteo.com/' }]);
    expect(sourceAttributions(['weather', 'airQuality'], Date.parse('2026-12-31T17:00:00Z')).map((a) => a.text)).toEqual(['Weather data by Open-Meteo.com', 'Generated using Copernicus Atmosphere Monitoring Service Information 2027']);
    expect(sourceAttributions(['oil'])).toEqual([]);
  });
  it('卡片來源列：合併相同簡稱、顯示台北時間', () => {
    expect(sourceCredit(['weather', 'airQuality'], Date.parse('2026-12-10T06:05:00Z'))).toBe('資料來源：Open-Meteo、Open-Meteo（CAMS）・14:05 更新');
    expect(sourceCredit(['oil', 'oilHistory'], null, '12/08 起生效')).toBe('資料來源：台灣中油・12/08 起生效');
    expect(sourceCredit(['invoice'])).toBe('資料來源：財政部');
  });
});
