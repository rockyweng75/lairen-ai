import type { WidgetRepresentation } from 'react-native-android-widget';
import { persist } from '../data/persist';
import { pickCarrier, type WidgetData, type WidgetName } from '../data/widgets';
import { widgetPalette } from './theme';
import { CarrierWidget, LockedWidget, MarketWidget, NoHousehold, PetWidget, ScanWidget, ShoppingWidget, TodayWidget } from './views';

/** 每個小工具各自記住目前顯示哪位成員的載具（只存在這台裝置） */
export const carrierKey = (widgetId: number) => `widget.carrier.${widgetId}`;

export async function renderWidget(name: WidgetName, data: WidgetData, widgetId: number, _height?: number): Promise<WidgetRepresentation> {
  const draw = (scheme: 'light' | 'dark') => {
    const p = widgetPalette[scheme];
    if (name === 'ScanShortcut') return <ScanWidget p={p} />;
    if (!data.ready) return <NoHousehold p={p} />;
    if (name === 'PetStatus') return <PetWidget data={data} p={p} />;
    if (data.locked && name !== 'CarrierBarcode') return <LockedWidget p={p} />;
    switch (name) {
      case 'TodaySummary': return <TodayWidget data={data} p={p} />;
      case 'ShoppingList': return <ShoppingWidget data={data} p={p} />;
      case 'MarketMode': return <MarketWidget data={data} p={p} carrier={carrier} />;
      case 'CarrierBarcode': return <CarrierWidget p={p} carrier={carrier} />;
    }
  };
  const chosen = name === 'MarketMode' || name === 'CarrierBarcode' ? await persist.read<string>(carrierKey(widgetId)) : null;
  const carrier = pickCarrier(data.carriers, chosen);
  return { light: draw('light'), dark: draw('dark') };
}
