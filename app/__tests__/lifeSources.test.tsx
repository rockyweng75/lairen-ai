import { fireEvent, render, screen } from '@testing-library/react-native';
import { sourceRows, type SourceInput } from '../src/modules/life/sources';
import { SourcesSection } from '../src/modules/life/components/settings/SourcesSection';
import { ThemeProvider } from '../src/theme';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));

const base: SourceInput = { keys: {}, modes: {}, entitlement: null, subscriptionReady: false, usage: {}, paused: {}, today: '2026-11-20' };
const row = (rows: ReturnType<typeof sourceRows>, id: string) => rows.find((r) => r.id === id)!;

describe('生活資訊設定・資料來源清單', () => {
  it('#93 用家人分享的金鑰：狀態寫「家人分享的金鑰」／「家人分享的授權碼」', () => {
    const rows = sourceRows({ ...base, keys: { tdx: { clientId: 'a', clientSecret: 'b' }, cwa: 'c' }, sharedBy: { tdx: 'dad', cwa: 'dad' } });
    expect(row(rows, 'tdx').status).toEqual({ label: '家人分享的金鑰', tone: 'ok' });
    expect(row(rows, 'cwaAlert').status).toEqual({ label: '家人分享的授權碼', tone: 'ok' });
    expect(row(sourceRows({ ...base, keys: { tdx: { clientId: 'a', clientSecret: 'b' } } }), 'tdx').status.label).toBe('自己的金鑰');
  });

  it('每個來源一列；同平台合併（天氣＋空品、TDX 時刻表＋公車），用量與上限相加', () => {
    const rows = sourceRows({ ...base, usage: { weather: 3, airQuality: 1, tdxTimetable: 2, tdxBus: 5 } });
    expect(rows.map((r) => r.id)).toEqual(['openMeteo', 'cwaAlert', 'tdx', 'oil', 'invoice', 'calendar', 'suspension', 'recall']);
    expect(row(rows, 'openMeteo')).toMatchObject({ name: '天氣與空品', kind: 'paid', used: 4, budget: 160, status: { label: '免費方案', tone: 'ok' } });
    expect(row(rows, 'oil').status).toEqual({ label: '免費', tone: 'ok' });
    expect(row(rows, 'tdx')).toMatchObject({ name: 'TDX 車班', used: 7, budget: 320, sources: ['tdxTimetable', 'tdxBus'] });
  });

  it('狀態：氣象署選用／已設定、TDX 依模式、暫停中、尚未支援', () => {
    expect(row(sourceRows(base), 'cwaAlert').status).toEqual({ label: '選用', tone: 'neutral' });
    expect(row(sourceRows({ ...base, keys: { cwa: 'CWA-1' } }), 'cwaAlert').status.label).toBe('已設定授權碼');
    expect(row(sourceRows(base), 'tdx')).toMatchObject({ kind: 'paid', platform: 'tdx', status: { label: '需要金鑰', tone: 'warning' } });
    expect(row(sourceRows({ ...base, keys: { tdx: { clientId: 'a', clientSecret: 'b' } } }), 'tdx').status.label).toBe('自己的金鑰');
    expect(row(sourceRows({ ...base, modes: { tdx: 'subscription' } }), 'tdx').status.label).toBe('尚未訂閱');
    const ent = { v: 2 as const, id: 'u', plan: 'opendata' as const, platforms: { tdx: ['rail', 'bus'] }, exp: null, code: 'c', at: 0 };
    expect(row(sourceRows({ ...base, modes: { tdx: 'subscription' }, entitlement: ent }), 'tdx').status).toEqual({ label: '平台尚未開通', tone: 'pending' });
    expect(row(sourceRows({ ...base, modes: { tdx: 'subscription' }, entitlement: { ...ent, exp: '2026-11-01' } }), 'tdx').status.label).toBe('訂閱已過期');
    expect(row(sourceRows({ ...base, modes: { tdx: 'subscription' }, entitlement: ent, subscriptionReady: true }), 'tdx').status.label).toBe('已訂閱');
    // 天氣與空品：使用者自己選
    expect(row(sourceRows({ ...base, modes: { openMeteo: 'byok' } }), 'openMeteo').status.label).toBe('需要金鑰');
    expect(row(sourceRows({ ...base, modes: { openMeteo: 'byok' }, keys: { openMeteo: 'k' } }), 'openMeteo').status.label).toBe('自己的金鑰');
    expect(row(sourceRows({ ...base, modes: { openMeteo: 'subscription' } }), 'openMeteo').status.label).toBe('尚未訂閱');
    expect(row(sourceRows({ ...base, paused: { oil: 1 } }), 'oil')).toMatchObject({ status: { label: '暫停中' }, note: expect.stringContaining('暫停 15 分鐘') });
    expect(row(sourceRows(base), 'recall')).toMatchObject({ kind: 'unsupported', status: { label: '暫停' }, note: expect.stringContaining('壓縮檔') });
  });

  it('清單點一下打開明細', async () => {
    const onOpen = jest.fn();
    await render(<ThemeProvider scheme="light"><SourcesSection rows={sourceRows({ ...base, usage: { oil: 1 } })} onOpen={onOpen} /></ThemeProvider>);
    expect(screen.getByText(/今天 1／7/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('source-tdx'));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'tdx' }));
  });
});
