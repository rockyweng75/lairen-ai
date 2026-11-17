import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { commitLocal, currentWidgetData } from '../data/localStore';
import { persist } from '../data/persist';
import { nextCarrier, pickCarrier, WIDGET_NAMES, widgetToggle, type WidgetName } from '../data/widgets';
import { refreshWidgets } from './bridge.android';
import { carrierKey, renderWidget } from './render';

/**
 * 小工具背景工作：新增、Android 定期更新（30 分鐘）、縮放、點擊。
 * 資料一律讀手機上的同步快照（不連網）；勾選採購清單透過 mutations 寫入變更紀錄。
 */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps): Promise<void> {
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
