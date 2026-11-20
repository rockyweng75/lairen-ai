import type React from 'react';
import { buildWidgetTree } from 'react-native-android-widget/src/api/build-widget-tree';
import { WIDGET_NAMES, type WidgetData } from '../src/data/widgets';
import { renderWidget } from '../src/widgets/render';
import { widgetTaskHandler } from '../src/widgets/taskHandler';

jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000001' }));
jest.mock('react-native-android-widget', () => ({ ...jest.requireActual('react-native-android-widget'), requestWidgetUpdate: jest.fn(async () => {}) }));
jest.mock('../src/data/localStore', () => ({ commitLocal: jest.fn(), currentWidgetData: jest.fn() }));

const data = {
  ready: true, summary: { expiring: 1, restock: 2, toBuy: 1, maintenance: 0 }, hasVehicle: false,
  shopping: [{ id: 'a', name: '鮮奶', quantityText: '2 瓶', checked: false, runningOut: true }], checkedCount: 0,
  carriers: [{ memberId: 'm', name: '媽媽', code: '/ABC1234' }],
} as unknown as WidgetData;

type Tree = { type: string; props: Record<string, unknown>; children?: Tree[] };
const texts = (t: Tree): string[] => [...(t.type === 'TextWidget' ? [String(t.props.text)] : []), ...(t.children ?? []).flatMap(texts)];

describe('桌面小工具繪製', () => {
  it.each(WIDGET_NAMES)('%s 深淺色都能產生原生畫面樹', async (name) => {
    const r = (await renderWidget(name, data, 1)) as { light: React.JSX.Element; dark: React.JSX.Element };
    expect(buildWidgetTree(r.light).type).toBeTruthy();
    expect(buildWidgetTree(r.dark).type).toBeTruthy();
  });

  it('背景工作失敗時在小工具上顯示原因，而不是一直空白', async () => {
    const { currentWidgetData } = jest.requireMock('../src/data/localStore') as { currentWidgetData: jest.Mock };
    currentWidgetData.mockRejectedValueOnce(new Error('資料庫無法開啟'));
    const renderWidgetFn = jest.fn();
    await widgetTaskHandler({ widgetInfo: { widgetName: 'TodaySummary', widgetId: 1, width: 300, height: 120, screenInfo: {} as never }, widgetAction: 'WIDGET_ADDED', renderWidget: renderWidgetFn });
    expect(renderWidgetFn).toHaveBeenCalledTimes(1);
    const tree = buildWidgetTree(renderWidgetFn.mock.calls[0][0].light) as unknown as Tree;
    expect(texts(tree)).toEqual(['小工具暫時無法顯示', '資料庫無法開啟']);
  });
});
