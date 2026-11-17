import { requestWidgetUpdate } from 'react-native-android-widget';
import { WIDGET_NAMES, type WidgetData } from '../data/widgets';
import { renderWidget } from './render';

/** App 內資料變動後重畫桌面上的小工具（沒有加入的小工具會略過） */
export function refreshWidgets(data: WidgetData): void {
  for (const widgetName of WIDGET_NAMES) {
    requestWidgetUpdate({ widgetName, renderWidget: (info) => renderWidget(widgetName, data, info.widgetId, info.height) }).catch(() => {});
  }
}
