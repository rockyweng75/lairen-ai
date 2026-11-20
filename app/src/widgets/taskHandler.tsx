import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { commitLocal, currentWidgetData } from '../data/localStore';
import { persist } from '../data/persist';
import { nextCarrier, pickCarrier, WIDGET_NAMES, widgetToggle, type WidgetName } from '../data/widgets';
import { refreshWidgets } from './bridge.android';
import { carrierKey, renderWidget } from './render';
import { widgetPalette } from './theme';
import { WidgetError } from './views';

/**
 * 小工具背景工作：新增、Android 定期更新（30 分鐘）、縮放、點擊。
 * 資料一律讀手機上的同步快照（不連網）；勾選採購清單透過 mutations 寫入變更紀錄。
 */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps): Promise<void> {
  try {
    await handle(props);
  } catch (e) {
    // 失敗時不要一直空白：在小工具上顯示原因
    if (props.widgetAction === 'WIDGET_DELETED') return;
    const message = e instanceof Error ? e.message : String(e);
    console.error('[widget]', props.widgetInfo.widgetName, message);
    props.renderWidget({ light: <WidgetError p={widgetPalette.light} message={message} />, dark: <WidgetError p={widgetPalette.dark} message={message} /> });
  }
}

async function handle(props: WidgetTaskHandlerProps): Promise<void> {
  const { widgetInfo, widgetAction, clickAction, clickActionData } = props;
  const name = widgetInfo.widgetName as WidgetName;
  if (!WIDGET_NAMES.includes(name)) return;
  if (widgetAction === 'WIDGET_DELETED') {
    await persist.write(carrierKey(widgetInfo.widgetId), null);
    return;
  }
  if (widgetAction === 'WIDGET_CLICK' && clickAction === 'TOGGLE' && typeof clickActionData?.id === 'string') {
    const id = clickActionData.id;
    await commitLocal((s) => widgetToggle(s, id));
    const data = await currentWidgetData();
    props.renderWidget(await renderWidget(name, data, widgetInfo.widgetId));
    // 採購清單與賣場模式都顯示清單，一起更新
    refreshWidgets(data);
    return;
  }
  const data = await currentWidgetData();
  if (widgetAction === 'WIDGET_CLICK' && clickAction === 'NEXT_CARRIER') {
    const cur = pickCarrier(data.carriers, await persist.read<string>(carrierKey(widgetInfo.widgetId)));
    const next = nextCarrier(data.carriers, cur?.memberId ?? null);
    if (next) await persist.write(carrierKey(widgetInfo.widgetId), next.memberId);
  }
  props.renderWidget(await renderWidget(name, data, widgetInfo.widgetId));
}
