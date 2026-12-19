import { DEFAULT_PET_PARTS, petThumbSvg } from '@home/shared';
import type React from 'react';
import { petColors } from '../src/theme/tokens';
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

/** 小工具選單預覽圖的範例資料；設定 WIDGET_TREES 時輸出畫面樹給 scripts/widget-previews.js 截圖 */
const PREVIEW = {
  ready: true, summary: { expiring: 2, restock: 3, toBuy: 5, maintenance: 1 }, hasVehicle: true,
  shopping: [
    { id: 'a', name: '鮮奶', quantityText: '2 瓶', checked: false, runningOut: true },
    { id: 'b', name: '衛生紙', quantityText: '1 串', checked: true, runningOut: false },
    { id: 'c', name: '雞蛋', quantityText: '1 盒', checked: false, runningOut: false },
    { id: 'd', name: '洗碗精', quantityText: '1 瓶', checked: false, runningOut: false },
  ],
  checkedCount: 1, carriers: [{ memberId: 'm', name: '媽媽', code: '/ABC1234' }],
  modules: { PetStatus: { kind: 'alive', name: '小藍', text: '心情很好', svg: petThumbSvg(DEFAULT_PET_PARTS, { full: 90, mood: 90, clean: 90, face: 'happy', stage: 1 }, petColors, 'w', 'open', true) } },
} as unknown as WidgetData;

it('預覽圖畫面樹', async () => {
  const out: Record<string, unknown> = {};
  for (const n of WIDGET_NAMES) out[n] = buildWidgetTree(((await renderWidget(n, PREVIEW, 1)) as { light: React.JSX.Element }).light);
  if (process.env.WIDGET_TREES) require('fs').writeFileSync(process.env.WIDGET_TREES, JSON.stringify(out));
  expect(Object.keys(out)).toEqual([...WIDGET_NAMES]);
});
