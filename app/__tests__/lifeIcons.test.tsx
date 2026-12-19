import type React from 'react';
import { aqiTone, lifeA11y, uvLevel, windLevel, type LevelTone, type WeatherKind } from '@home/shared';
import { render, screen } from '@testing-library/react-native';
import { buildTheme, ThemeProvider } from '../src/theme';
import { LIFE_STAT_ICON, toneColors, TREND_ICON, WEATHER_ICON } from '../src/features/icons';
import { HeroStat, LevelPill, TileHeader } from '../src/modules/life/components/LifeTiles';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));

const wrap = (ui: React.ReactElement, scheme: 'light' | 'dark' = 'light') => render(<ThemeProvider scheme={scheme}>{ui}</ThemeProvider>);

/** WCAG 相對亮度對比 */
function contrast(a: string, b: string) {
  const lum = (hex: string) => {
    const n = hex.replace('#', '');
    const [r, g, bl] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

describe('#102 生活資訊圖示', () => {
  it('每種天氣都有圖示，漲跌有箭頭', () => {
    const kinds: WeatherKind[] = ['clear', 'partly', 'cloudy', 'fog', 'drizzle', 'rain', 'heavyRain', 'snow', 'thunder', 'unknown'];
    for (const k of kinds) expect(WEATHER_ICON[k]).toBeTruthy();
    expect(new Set(kinds.map((k) => WEATHER_ICON[k])).size).toBe(kinds.length);
    expect(TREND_ICON).toEqual({ up: 'rise', down: 'fall', flat: 'flat' });
    expect(LIFE_STAT_ICON.uv).toBe('uv');
  });

  it('等級顏色只用 danger／warning／caution／info，兩種主題淡底上的文字對比 ≥ 4.5', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const t = buildTheme(scheme);
      const tones: LevelTone[] = ['info', 'caution', 'warning', 'danger'];
      for (const tone of tones) {
        const c = toneColors(t, tone);
        expect(contrast(c.fg, c.bg)).toBeGreaterThanOrEqual(4.5);
      }
      expect(toneColors(t, 'danger').fg).toBe(t.c.danger);
      expect(toneColors(t, 'caution').bg).toBe(t.c.cautionTint);
    }
  });

  it('天氣卡上的白字對比 ≥ 4.5（淺色、深色）', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const t = buildTheme(scheme);
      expect(contrast(t.c.onLifeHero, t.c.lifeHero)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('HeroStat：圖示帶完整無障礙標籤，等級附文字', async () => {
    await wrap(<HeroStat icon="uv" value="7" label="紫外線" level={uvLevel(7)} a11y={lifeA11y.uv(7)} testID="s" />);
    expect(screen.getByTestId('s').props.accessibilityLabel).toBe('紫外線指數 7，高');
    expect(screen.getAllByLabelText('紫外線指數 7，高').length).toBeGreaterThan(0);
    expect(screen.getByText('高', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('7', { includeHiddenElements: true })).toBeTruthy();
  });

  it('各等級的標籤', async () => {
    await wrap(<>
      <LevelPill level={aqiTone(42)} />
      <LevelPill level={aqiTone(160)} />
      <LevelPill level={windLevel(12)} />
    </>, 'dark');
    expect(screen.getByText('良好', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('不健康', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('6 級', { includeHiddenElements: true })).toBeTruthy();
  });

  it('TileHeader：圖示方塊＋粗體數值＋小字來源', async () => {
    await wrap(<TileHeader icon="fuel" fg="#000000" bg="#FFFFFF" value="本週油價" source="中油・12/01 起" iconLabel="油價" />);
    expect(screen.getByText('本週油價')).toBeTruthy();
    expect(screen.getByText('中油・12/01 起')).toBeTruthy();
    expect(screen.getByLabelText('油價')).toBeTruthy();
  });
});
