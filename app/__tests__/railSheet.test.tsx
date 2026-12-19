import { fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '../src/theme';
import { RailSheet } from '../src/modules/life/components/RailSheet';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));

describe('新增常用路線（台鐵全部車站）', () => {
  it('搜尋站名選起站，自動跳到迄站，再從縣市選迄站後儲存', async () => {
    const onSave = jest.fn();
    await render(<ThemeProvider scheme="light"><RailSheet visible hasTdxKey={false} onClose={() => {}} onSave={onSave} /></ThemeProvider>);
    await fireEvent.changeText(screen.getByTestId('rail-search'), '汐止');
    await fireEvent.press(screen.getByTestId('station-汐止'));
    // 選好起站自動換迄站：從縣市找新竹
    await fireEvent.press(screen.getByTestId('rail-county-新竹市'));
    await fireEvent.press(screen.getByTestId('station-新竹'));
    await fireEvent.press(screen.getByTestId('rail-save'));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ kind: 'TRA', from: '0960', to: '1210' }));
  });

  it('對調起訖站；起訖相同時提示', async () => {
    const onSave = jest.fn();
    await render(<ThemeProvider scheme="light"><RailSheet visible hasTdxKey={false} onClose={() => {}} onSave={onSave} /></ThemeProvider>);
    await fireEvent.changeText(screen.getByTestId('rail-search'), '台北');
    await fireEvent.press(screen.getByTestId('station-臺北'));
    await fireEvent.changeText(screen.getByTestId('rail-search'), '南港');
    await fireEvent.press(screen.getByTestId('station-南港'));
    await fireEvent.press(screen.getByTestId('rail-swap'));
    await fireEvent.press(screen.getByTestId('rail-save'));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ from: '0980', to: '1000' }));
    expect(screen.getByText(/時刻表需要 TDX 金鑰/)).toBeTruthy();
  });

  it('高鐵 12 站可選', async () => {
    await render(<ThemeProvider scheme="light"><RailSheet visible hasTdxKey={false} onClose={() => {}} onSave={() => {}} /></ThemeProvider>);
    await fireEvent(screen.getByTestId('rail-kind'), 'onChange', 'THSR');
    expect(screen.getByTestId('station-左營')).toBeTruthy();
  });
});
