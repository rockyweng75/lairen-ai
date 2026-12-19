import type React from 'react';
import { oilView } from '@home/shared';
import { render, screen } from '@testing-library/react-native';
import { OilTrend } from '../src/modules/life/components/OilTrend';
import { ThemeProvider } from '../src/theme';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));

const wrap = (ui: React.ReactElement) => render(<ThemeProvider scheme="light">{ui}</ThemeProvider>);
const hist = [
  { effective: '2026-09-07', prices: { '95': 32.0, diesel: 29.3 } },
  { effective: '2026-09-14', prices: { '95': 32.7, diesel: 29.9 } },
  { effective: '2026-11-16', prices: { '95': 32.7, diesel: 29.9 } },
];

describe('油價漲跌', () => {
  it('下週漲跌一句話', async () => {
    const h = [...hist, { effective: '2026-11-23', prices: { '95': 32.9, diesel: 29.8 } }];
    await wrap(<OilTrend view={oilView(h, '2026-11-22')} hist={h} fuel="95" />);
    expect(screen.getByText('下週汽油漲 0.2 元、柴油跌 0.1 元')).toBeTruthy();
  });
  it('不調整時顯示上次調整', async () => {
    const h = [...hist, { effective: '2026-11-23', prices: { '95': 32.7, diesel: 29.9 } }];
    await wrap(<OilTrend view={oilView(h, '2026-11-22')} hist={h} fuel="95" />);
    expect(screen.getByText('下週不調整')).toBeTruthy();
    expect(screen.getByTestId('oil-last-change').props.children.join('')).toBe('上次調整：09/14 汽油 +0.7、09/14 柴油 +0.6 元');
  });
});
