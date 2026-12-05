import type { LevelTone, ModuleKey, NotifyCategory, RecordType, Trend, WeatherKind } from '@home/shared';
import type { IconName } from '../components/Icon';
import type { Theme } from '../theme';

/** 各種資料類別對應的線條圖示（統一在這裡，畫面只用名稱） */
export const LEDGER_ICON: Record<string, IconName> = {
  dining: 'dining', daily: 'daily', home: 'home', transport: 'car', utility: 'utility', fun: 'fun', other: 'other',
  salary: 'salary', sell: 'sell', otherInc: 'wallet', savings: 'piggy',
  housing: 'home', telecom: 'phone', insurance: 'insurance', tax: 'tax', education: 'goal',
};
export const PAY_ICON: Record<string, IconName> = { Cash: 'cash', CreditCard: 'card', MobilePay: 'mobilePay', Bank: 'bank', Other: 'wallet' };
export const MODULE_ICON: Record<ModuleKey, IconName> = { inventory: 'items', ledger: 'wallet', plans: 'calendar', vehicle: 'car', life: 'weather', pet: 'pet', smarthome: 'utility', network: 'wifi' };
export const NOTIFY_ICON: Record<NotifyCategory, IconName> = { Stock: 'lowStock', Expiry: 'expiry', Maintenance: 'service', Todo: 'todo', Budget: 'budget', Vehicle: 'car', Loan: 'family', Bill: 'tax' };
export const RECORD_ICON: Record<RecordType, IconName> = { Fuel: 'fuel', Charge: 'charge', Service: 'service', Repair: 'repair', Tax: 'tax', Insurance: 'insurance', Parking: 'parking' };

// ── issue 102 生活資訊：圖示＋數值 ──

export const WEATHER_ICON: Record<WeatherKind, IconName> = {
  clear: 'clear', partly: 'partly', cloudy: 'cloudy', fog: 'fog', drizzle: 'drizzle', rain: 'rain', heavyRain: 'heavyRain', snow: 'snow', thunder: 'thunder', unknown: 'weather',
};
export const TREND_ICON: Record<Trend, IconName> = { up: 'rise', down: 'fall', flat: 'flat' };

/** 生活資訊指標的圖示（天氣卡下方一排、其他卡片的圖示方塊） */
export const LIFE_STAT_ICON = {
  rain: 'umbrella', uv: 'uv', air: 'air', wind: 'wind', humidity: 'humidity', temp: 'temp',
  oil: 'fuel', rail: 'train', suspension: 'dayOff', invoice: 'receipt', recall: 'warning', week: 'calendar',
} as const satisfies Record<string, IconName>;

/** 等級顏色：前景（圖示、等級文字）與淡底；caution 本身只能當圖形色，文字與圖示用 caution-strong */
export function toneColors(t: Theme, tone: LevelTone): { fg: string; bg: string } {
  if (tone === 'danger') return { fg: t.c.danger, bg: t.c.dangerTint };
  if (tone === 'warning') return { fg: t.c.warning, bg: t.c.warningTint };
  if (tone === 'caution') return { fg: t.c.cautionStrong, bg: t.c.cautionTint };
  return { fg: t.c.info, bg: t.c.infoTint };
}
