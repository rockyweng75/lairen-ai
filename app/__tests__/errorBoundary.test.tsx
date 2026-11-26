import { fireEvent, render, screen } from '@testing-library/react-native';
import { __resetDiag, diagEntries } from '../src/data/diagLog';
import { RootErrorBoundary } from '../src/features/RootErrorBoundary';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ router: { replace: (...a: unknown[]) => mockReplace(...a) } }));

describe('畫面錯誤（error boundary，#86）', () => {
  beforeEach(() => { __resetDiag(); mockReplace.mockReset(); });
  it('記進診斷日誌（已遮蔽）、不在畫面顯示錯誤原文；「回報這個問題」帶到回報畫面並重試', async () => {
    const retry = jest.fn(async () => undefined);
    await render(<RootErrorBoundary error={new Error('爆了 sk-ant-api03-SECRETSECRET0123')} retry={retry} />); // check-secrets: allow
    const last = diagEntries().at(-1)!;
    expect(last).toMatchObject({ cat: 'error', level: 'error' });
    expect(last.msg).toContain('畫面錯誤');
    expect(last.msg).not.toContain('SECRETSECRET');
    expect(screen.queryByText(/爆了/)).toBeNull();
    await fireEvent.press(screen.getByTestId('error-boundary-report'));
    expect(mockReplace).toHaveBeenCalledWith('/feedback?from=error');
    expect(retry).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('error-boundary-retry'));
    expect(retry).toHaveBeenCalledTimes(2);
  });
});
