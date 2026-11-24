import { act, render, screen } from '@testing-library/react-native';
import { AppState, Text } from 'react-native';
import { followToday, msUntilNextTaipeiDay, useToday } from '../src/data/today';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));

describe('會換日的今天', () => {
  it('距離下一個台北午夜', () => {
    // 台北 2026-11-22 23:59:00
    expect(msUntilNextTaipeiDay(Date.parse('2026-11-22T23:59:00+08:00'))).toBe(60_500);
    // 台北 00:00:00 剛換日：到隔天午夜
    expect(msUntilNextTaipeiDay(Date.parse('2026-11-23T00:00:00+08:00'))).toBe(86_400_500);
  });

  it('停在舊的今天／本月才跟著移動，使用者選的其他日期不動', () => {
    expect(followToday('2026-11-20', '2026-11-20', '2026-11-22')).toBe('2026-11-22');
    expect(followToday('2026-11-18', '2026-11-20', '2026-11-22')).toBe('2026-11-18');
    expect(followToday('2026-11', '2026-11-30', '2026-12-01')).toBe('2026-12');
    expect(followToday('2026-10', '2026-11-30', '2026-12-01')).toBe('2026-10');
  });

  it('週五打開、App 在背景到週日：回到前景時換成週日', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-20T10:00:00+08:00')); // 週五
    let listener: ((s: string) => void) | null = null;
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, cb) => { listener = cb as (s: string) => void; return { remove: () => {} } as never; });
    function Show() { return <Text testID="today">{useToday()}</Text>; }
    await render(<Show />);
    expect(screen.getByTestId('today').props.children).toBe('2026-11-20');
    jest.setSystemTime(new Date('2026-11-22T09:00:00+08:00')); // 週日（計時器在背景沒跑）
    await act(async () => { listener?.('active'); });
    expect(screen.getByTestId('today').props.children).toBe('2026-11-22');
    // 一直開著跨過午夜也會換日
    await act(async () => { jest.advanceTimersByTime(15 * 3600_000 + 1000); }); // 09:00 → 隔天 00:00:01
    expect(screen.getByTestId('today').props.children).toBe('2026-11-23');
    spy.mockRestore();
    jest.useRealTimers();
  });
});
