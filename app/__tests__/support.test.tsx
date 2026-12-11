import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { ThemeProvider } from '../src/theme';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn(), canGoBack: () => true }) }));
const mockExtra: { supportPublicUrl?: string } = { supportPublicUrl: 'https://example.github.io/lairen-ai/public.json' };
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.0.0', get extra() { return mockExtra; } } } }));
const mockStore = new Map<string, unknown>();
jest.mock('../src/data/persist', () => ({
  persist: {
    read: async (k: string) => (mockStore.has(k) ? JSON.parse(JSON.stringify(mockStore.get(k))) : null),
    write: async (k: string, v: unknown) => { if (v === null) mockStore.delete(k); else mockStore.set(k, v); },
  },
}));

// eslint-disable-next-line import/first
import { loadSupportPublic, SUPPORT_PUBLIC_KEY, supportPublicUrl } from '../src/data/support';
// eslint-disable-next-line import/first
import SupportScreen from '../src/app/support';
// eslint-disable-next-line import/first
import RoadmapScreen from '../src/app/support/roadmap';
// eslint-disable-next-line import/first
import WishesScreen from '../src/app/support/wishes';

const NOW = Date.parse('2026-12-11T12:00:00Z');
const PUBLIC = {
  v: 1, updatedAt: '2026-12-10T19:17:00Z',
  wishes: [
    { issue: 201, title: '家計簿匯出 Excel', votes: 17, state: 'planned', createdAt: '2026-12-01T00:00:00Z' },
    { issue: 202, title: '寵物照顧紀錄', votes: 9, state: 'wish', createdAt: '2026-12-05T00:00:00Z' },
    { issue: 203, title: 'iPhone 版', votes: 31, state: 'wish', createdAt: '2026-11-20T00:00:00Z' },
  ],
  goals: { relay: { raised: 1500, target: 30000 } },
  issues: {},
};
const okFetch = (json: unknown = PUBLIC) => jest.fn(async () => ({ ok: true, status: 200, json: async () => json })) as unknown as typeof fetch;
const wrap = (el: React.ReactElement) => render(<ThemeProvider>{el}</ThemeProvider>);

beforeEach(() => {
  mockStore.clear();
  mockPush.mockClear();
  mockExtra.supportPublicUrl = 'https://example.github.io/lairen-ai/public.json';
  delete process.env.EXPO_PUBLIC_SUPPORT_PUBLIC_URL;
});

describe('#55 公開 JSON 讀取', () => {
  it('只接受 https://；沒設定時不連線、只用內建內容', async () => {
    mockExtra.supportPublicUrl = 'http://example.com/p.json';
    expect(supportPublicUrl()).toBeNull();
    const f = okFetch();
    expect(await loadSupportPublic({ fetch: f, now: NOW })).toEqual({ data: null, configured: false, failed: false });
    expect(f).not.toHaveBeenCalled();
    process.env.EXPO_PUBLIC_SUPPORT_PUBLIC_URL = 'https://env.example/p.json';
    expect(supportPublicUrl()).toBe('https://env.example/p.json');
  });

  it('最多一天讀一次；不送出任何資料', async () => {
    const f = okFetch();
    const r = await loadSupportPublic({ fetch: f, now: NOW });
    expect(r.data?.wishes).toHaveLength(3);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = (f as jest.Mock).mock.calls[0];
    expect(url).toBe('https://example.github.io/lairen-ai/public.json');
    expect(init.method ?? 'GET').toBe('GET');
    expect(init.body).toBeUndefined();
    await loadSupportPublic({ fetch: f, now: NOW + 23 * 3600_000 });
    expect(f).toHaveBeenCalledTimes(1);
    await loadSupportPublic({ fetch: f, now: NOW + 24 * 3600_000 });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('失敗時用上次結果，6 小時內不重試；格式不對也算失敗', async () => {
    await loadSupportPublic({ fetch: okFetch(), now: NOW });
    const bad = jest.fn(async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    const later = NOW + 25 * 3600_000;
    const r = await loadSupportPublic({ fetch: bad, now: later });
    expect(r).toMatchObject({ configured: true, failed: true });
    expect(r.data?.wishes).toHaveLength(3);
    await loadSupportPublic({ fetch: bad, now: later + 3600_000 });
    expect(bad).toHaveBeenCalledTimes(1);
    const r2 = await loadSupportPublic({ fetch: okFetch({ v: 9 }), now: later + 6 * 3600_000 });
    expect(r2.failed).toBe(true);
    expect((mockStore.get(SUPPORT_PUBLIC_KEY) as { data: unknown }).data).toBeTruthy();
  });
});

describe('#55 畫面', () => {
  beforeEach(async () => {
    await loadSupportPublic({ fetch: okFetch(), now: Date.now() });
  });

  it('支持開發：集資目標三項依序、沒公布的顯示尚未公布；Android 不放外部贊助連結', async () => {
    await wrap(<SupportScreen />);
    await waitFor(() => expect(screen.getByTestId('support-goal-relay-label').props.children).toBe('NT$ 1,500／NT$ 30,000・5%'));
    expect(screen.getByTestId('support-goal-platforms-label').props.children).toBe('目標金額尚未公布');
    expect(screen.getByText(/目前最高：iPhone 版/)).toBeTruthy();
    expect(Platform.OS).not.toBe('web');
    expect(screen.queryByTestId('support-sponsor')).toBeNull();
    expect(screen.getByTestId('support-play-soon')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('support-wishes'));
    expect(mockPush).toHaveBeenCalledWith('/support/wishes');
  });

  it('未來計畫：分頁切換、集資後進行標示', async () => {
    await wrap(<RoadmapScreen />);
    expect(screen.getByTestId('roadmap-proxy')).toBeTruthy();
    expect(screen.getAllByText('集資後進行').length).toBe(3);
    await act(async () => { await fireEvent.press(screen.getByText('已完成')); });
    expect(screen.getByTestId('roadmap-life-query')).toBeTruthy();
    expect(screen.queryByTestId('roadmap-proxy')).toBeNull();
  });

  it('許願板：票數最多、最新、已排入計畫', async () => {
    await wrap(<WishesScreen />);
    await waitFor(() => expect(screen.getByTestId('wishes-list')).toBeTruthy());
    const order = () => screen.getAllByTestId(/^wish-\d+$/).map((n) => n.props.testID);
    expect(order()).toEqual(['wish-203', 'wish-201', 'wish-202']);
    await act(async () => { await fireEvent.press(screen.getByText('最新')); });
    expect(order()).toEqual(['wish-202', 'wish-201', 'wish-203']);
    await act(async () => { await fireEvent.press(screen.getByText('已排入計畫')); });
    expect(order()).toEqual(['wish-201']);
  });

  it('許願板沒設定網址時顯示還沒開放', async () => {
    mockExtra.supportPublicUrl = undefined;
    mockStore.clear();
    await wrap(<WishesScreen />);
    await waitFor(() => expect(screen.getByText('許願板還沒開放，之後會在這裡顯示大家的願望與票數。')).toBeTruthy());
  });
});
