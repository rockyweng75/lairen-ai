import { fireEvent, render, screen } from '@testing-library/react-native';
import { RelayDiscovery } from '../src/features/RelayDiscovery';
import { canDiscoverRelays, discoverRelays } from '../src/data/lanDiscovery';
import { ThemeProvider } from '../src/theme';

const relay = (id: string, url: string, outdated = false) => ({ id, url, version: '0.3.0', outdated, setup: true });

describe('issue 105-B 家裡找到的伺服器', () => {
  it('沒有原生模組（網頁、iPhone）時不搜尋', async () => {
    expect(canDiscoverRelays()).toBe(false);
    expect(await discoverRelays()).toEqual([]);
  });

  it('找到兩台：選一台、輸入配對碼（自動轉大寫）才能配對；過舊標示需更新', async () => {
    const got: Array<[string, string]> = [];
    await render(<ThemeProvider scheme="light"><RelayDiscovery discover={async () => [relay('ab12cd34', 'http://192.168.1.10:8787'), relay('00ff00ff', 'http://192.168.1.20:8787', true)]} busy={false} onConnect={(u, c) => got.push([u, c])} /></ThemeProvider>);
    await screen.findByTestId('relay-found-ab12cd34');
    expect(screen.getByText('需更新')).toBeTruthy();
    expect(screen.queryByTestId('relay-found-code')).toBeNull();
    await fireEvent.press(screen.getByTestId('relay-found-ab12cd34'));
    await fireEvent.changeText(screen.getByTestId('relay-found-code'), 'abc');
    await fireEvent.press(screen.getByTestId('relay-found-connect'));
    expect(got).toEqual([]);
    await fireEvent.changeText(screen.getByTestId('relay-found-code'), 'abcd 2345');
    await fireEvent.press(screen.getByTestId('relay-found-connect'));
    expect(got).toEqual([['http://192.168.1.10:8787', 'ABCD2345']]);
  });

  it('沒找到：提示 host 網路與改用 QR；搜尋失敗也有提示', async () => {
    await render(<ThemeProvider scheme="light"><RelayDiscovery discover={async () => []} busy={false} onConnect={() => {}} /></ThemeProvider>);
    await screen.findByTestId('relay-discover-none');
    await render(<ThemeProvider scheme="light"><RelayDiscovery discover={() => Promise.reject(new Error('x'))} busy={false} onConnect={() => {}} /></ThemeProvider>);
    await screen.findByTestId('relay-discover-failed');
  });
});
