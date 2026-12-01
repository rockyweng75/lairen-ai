import type { ModuleKey, NotifyCategory, RecordType } from '@home/shared';
import type { IconName } from '../components/Icon';

/** 各種資料類別對應的線條圖示（統一在這裡，畫面只用名稱） */
export const LEDGER_ICON: Record<string, IconName> = {
  dining: 'dining', daily: 'daily', home: 'home', transport: 'car', utility: 'utility', fun: 'fun', other: 'other',
  salary: 'salary', sell: 'sell', otherInc: 'wallet', savings: 'piggy',
};
export const PAY_ICON: Record<string, IconName> = { Cash: 'cash', CreditCard: 'card', MobilePay: 'mobilePay', Bank: 'bank', Other: 'wallet' };
export const MODULE_ICON: Record<ModuleKey, IconName> = { inventory: 'items', ledger: 'wallet', plans: 'calendar', vehicle: 'car', life: 'weather', smarthome: 'utility', network: 'wifi' };
export const NOTIFY_ICON: Record<NotifyCategory, IconName> = { Stock: 'lowStock', Expiry: 'expiry', Maintenance: 'service', Todo: 'todo', Budget: 'budget', Vehicle: 'car', Loan: 'family' };
export const RECORD_ICON: Record<RecordType, IconName> = { Fuel: 'fuel', Charge: 'charge', Service: 'service', Repair: 'repair', Tax: 'tax', Insurance: 'insurance', Parking: 'parking' };
