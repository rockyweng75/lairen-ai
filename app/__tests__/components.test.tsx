import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { BottomSheet, Button, SwipeGroup, SwipeRow, ToastProvider, useToast, TOAST_DURATION_MS } from '../src/components';
import { ThemeProvider } from '../src/theme';
import { colors } from '../src/theme/tokens';

const wrap = (ui: React.ReactElement, scheme: 'light' | 'dark' = 'light') => render(<ThemeProvider scheme={scheme}>{ui}</ThemeProvider>);
const flat = (style: unknown) => Object.assign({}, ...([style].flat(Infinity) as object[]).filter(Boolean));

describe('Button', () => {
  it.each(['light', 'dark'] as const)('primary 用模組主色與 on-accent（%s）', async (scheme) => {
    await wrap(<Button label="儲存" testID="b" />, scheme);
    const style = flat(screen.getByTestId('b').props.style);
    expect(style.backgroundColor).toBe(colors[scheme].inventory);
    expect(style.height).toBe(52);
  });

  it('disabled 透明度 45% 且不觸發', async () => {
    const onPress = jest.fn();
    await wrap(<Button label="儲存" disabled onPress={onPress} testID="b" />);
    await fireEvent.press(screen.getByTestId('b'));
    expect(onPress).not.toHaveBeenCalled();
    expect(flat(screen.getByTestId('b').props.style).opacity).toBe(0.45);
  });

  it('danger 用 danger 底', async () => {
    await wrap(<Button label="確認刪除" variant="danger" testID="b" />);
    expect(flat(screen.getByTestId('b').props.style).backgroundColor).toBe(colors.light.danger);
  });
});

describe('Toast', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  function Trigger({ undo }: { undo?: () => Promise<void> }) {
    const toast = useToast();
    return (
      <>
        <Text onPress={() => toast.show({ message: '已移除 媽媽', onUndo: undo })}>一</Text>
        <Text onPress={() => toast.show({ message: '已入庫 2 項' })}>二</Text>
      </>
    );
  }

  it('復原後顯示「已復原」，4.5 秒後消失', async () => {
    const undo = jest.fn().mockResolvedValue(undefined);
    await wrap(<ToastProvider><Trigger undo={undo} /></ToastProvider>);
    await fireEvent.press(screen.getByText('一'));
    expect(screen.getByText('已移除 媽媽')).toBeTruthy();
    await fireEvent.press(screen.getByText('復原'));
    expect(undo).toHaveBeenCalled();
    expect(screen.getByText('已復原')).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(TOAST_DURATION_MS + 10);
    });
    expect(screen.queryByTestId('toast')).toBeNull();
  });

  it('另一個動作（加進採購清單）：點了執行並收起', async () => {
    const add = jest.fn();
    function T() {
      const toast = useToast();
      return <Text onPress={() => toast.show({ message: '已用掉 1 瓶鮮奶，用完了', onUndo: jest.fn(), action: { label: '加進採購清單', onPress: add } })}>三</Text>;
    }
    await wrap(<ToastProvider><T /></ToastProvider>);
    await fireEvent.press(screen.getByText('三'));
    expect(screen.getByText('復原')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('toast-action'));
    expect(add).toHaveBeenCalled();
    expect(screen.queryByText('已用掉 1 瓶鮮奶，用完了')).toBeNull();
  });

  it('新的提示取代舊的，不堆疊', async () => {
    await wrap(<ToastProvider><Trigger /></ToastProvider>);
    await fireEvent.press(screen.getByText('一'));
    await fireEvent.press(screen.getByText('二'));
    expect(screen.queryByText('已移除 媽媽')).toBeNull();
    expect(screen.getAllByTestId('toast')).toHaveLength(1);
  });
});

describe('SwipeRow', () => {
  const actions = (edit: jest.Mock, del: jest.Mock) => [{ label: '編輯', onPress: edit }, { label: '刪除', onPress: del }] as [any, any];
  it('點卡片觸發 onPress；動作按鈕呼叫對應動作', async () => {
    const onPress = jest.fn();
    const edit = jest.fn();
    const del = jest.fn();
    await wrap(<SwipeRow id="a" testID="row" onPress={onPress} actions={actions(edit, del)}><Text>衛生紙</Text></SwipeRow>);
    await fireEvent.press(screen.getByTestId('row-card'));
    expect(onPress).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('row-action-1', { includeHiddenElements: true }));
    expect(del).toHaveBeenCalled();
  });

  it('Tab 到動作按鈕自動展開；展開時點卡片只收合不進入', async () => {
    const onPress = jest.fn();
    await wrap(<SwipeGroup><SwipeRow id="a" testID="row" onPress={onPress} actions={actions(jest.fn(), jest.fn())}><Text>衛生紙</Text></SwipeRow></SwipeGroup>);
    await fireEvent(screen.getByTestId('row-action-0', { includeHiddenElements: true }), 'focus');
    await fireEvent.press(screen.getByTestId('row-card'));
    expect(onPress).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('row-card'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('三個動作：各自觸發，最右一個預設 danger 底、寬度 216', async () => {
    const add = jest.fn();
    const edit = jest.fn();
    const del = jest.fn();
    await wrap(<SwipeRow id="a" testID="row" actions={[{ label: '加採購', onPress: add, color: colors.light.inventory }, { label: '編輯', onPress: edit }, { label: '刪除', onPress: del }]}><Text>衛生紙</Text></SwipeRow>);
    for (const [i, fn] of [[0, add], [1, edit], [2, del]] as const) {
      await fireEvent.press(screen.getByTestId(`row-action-${i}`, { includeHiddenElements: true }));
      expect(fn).toHaveBeenCalledTimes(1);
    }
    expect(flat(screen.getByTestId('row-action-0', { includeHiddenElements: true }).props.style).backgroundColor).toBe(colors.light.inventory);
    expect(flat(screen.getByTestId('row-action-1', { includeHiddenElements: true }).props.style).backgroundColor).toBe(colors.light.info);
    expect(flat(screen.getByTestId('row-action-2', { includeHiddenElements: true }).props.style).backgroundColor).toBe(colors.light.danger);
  });

  it('同一群組只展開一列', async () => {
    const pa = jest.fn();
    const pb = jest.fn();
    await wrap(
      <SwipeGroup>
        <SwipeRow id="a" testID="a" onPress={pa} actions={actions(jest.fn(), jest.fn())}><Text>A</Text></SwipeRow>
        <SwipeRow id="b" testID="b" onPress={pb} actions={actions(jest.fn(), jest.fn())}><Text>B</Text></SwipeRow>
      </SwipeGroup>,
    );
    await fireEvent(screen.getByTestId('a-action-0', { includeHiddenElements: true }), 'focus');
    await fireEvent(screen.getByTestId('b-action-0', { includeHiddenElements: true }), 'focus');
    // a 已被收合：點 a 直接進入
    await fireEvent.press(screen.getByTestId('a-card'));
    expect(pa).toHaveBeenCalledTimes(1);
  });
});

describe('BottomSheet', () => {
  it('顯示標題與內容，點遮罩關閉', async () => {
    const onClose = jest.fn();
    await wrap(
      <BottomSheet visible title="完成採購・2 項" onClose={onClose} footer={<Button label="入庫" />}>
        <Text>內容</Text>
      </BottomSheet>,
    );
    expect(screen.getByText('完成採購・2 項')).toBeTruthy();
    expect(screen.getByText('內容')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('sheet-scrim', { includeHiddenElements: true }));
    expect(onClose).toHaveBeenCalled();
  });

  it('不可見時不渲染', async () => {
    await wrap(<BottomSheet visible={false} title="標題" onClose={() => {}}><Text>內容</Text></BottomSheet>);
    expect(screen.queryByText('標題')).toBeNull();
  });
});
