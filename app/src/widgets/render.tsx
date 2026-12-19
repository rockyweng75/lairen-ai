import type { WidgetRepresentation } from 'react-native-android-widget';
import { persist } from '../data/persist';
import { pickCarrier, type WidgetData, type WidgetName } from '../data/widgets';
import { widgetPalette } from './theme';
import { CarrierWidget, LockedWidget, MarketWidget, NoHousehold, ScanWidget, ShoppingWidget, TodayWidget } from './views';
import { MODULE_UI } from '../modules/ui';

/** 每個小工具各自記住目前顯示哪位成員的載具（只存在這台裝置） */
export const carrierKey = (widgetId: number) => `widget.carrier.${widgetId}`;

export async function renderWidget(name: WidgetName, data: WidgetData, widgetId: number, _height?: number): Promise<WidgetRepresentation> {
  const draw = (scheme: 'light' | 'dark') => {
    const p = widgetPalette[scheme];
    if (name === 'ScanShortcut') return <ScanWidget p={p} />;
    if (!data.ready) return <NoHousehold p={p} />;
    // 模組提供的小工具（issue 248）：模組自己處理停用與上鎖，倉管上鎖不影響
    const ModuleView = MODULE_UI.find((m) => m.widgetViews?.[name])?.widgetViews?.[name];
    if (ModuleView) return <ModuleView data={data.modules?.[name]} p={p} />;
    if (data.locked && name !== 'CarrierBarcode') return <LockedWidget p={p} />;
    switch (name) {
      case 'TodaySummary': return <TodayWidget data={data} p={p} />;
      case 'ShoppingList': return <ShoppingWidget data={data} p={p} />;
      case 'MarketMode': return <MarketWidget data={data} p={p} carrier={carrier} />;
      case 'CarrierBarcode': return <CarrierWidget p={p} carrier={carrier} />;
      default: return <NoHousehold p={p} />;
    }
  };
  const chosen = name === 'MarketMode' || name === 'CarrierBarcode' ? await persist.read<string>(carrierKey(widgetId)) : null;
  const carrier = pickCarrier(data.carriers, chosen);
  return { light: draw('light'), dark: draw('dark') };
}
