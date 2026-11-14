/**
 * 用完再補登：依「買進」與「補登用完」推估什麼時候會用完（推估值，畫面與通知都要標示）。
 * - 用量＝最近 180 天內用掉的數量 ÷ 從那段期間第一次買進到最後一次用完的天數（至少 7 天）
 * - 剩下多久＝（目前庫存 − 上次紀錄後推估已用掉的量）÷ 每天用量
 * - 至少 2 次用完紀錄才推估；推估 7 天內用完標「快用完」
 * 丟棄（過期、損壞）不算用量。
 */
export interface UsageEvent { type: 'In' | 'Use' | 'Discard' | 'Adjust'; quantity: number; date: string }
export type UsageState = 'out' | 'soon' | 'ok' | 'unknown';
export interface UsageEstimate {
  state: UsageState;
  stock: number;
  /** 推估剩幾天（state 為 soon／ok 時） */
  days: number | null;
  /** 依據的用完紀錄次數 */
  reports: number;
  /** 還需要補登幾次才能推估 */
  need: number;
  /** 每天用量（基本單位） */
  perDay: number | null;
  lastUsedOn: string | null;
}

export const USAGE_WINDOW_DAYS = 180;
export const USAGE_SOON_DAYS = 7;
export const USAGE_MIN_REPORTS = 2;
export const USAGE_STATE_LABEL: Record<UsageState, string> = { out: '用完了', soon: '快用完', ok: '有庫存', unknown: '有庫存' };

const dayNum = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86400000);

export function estimateUsage(events: UsageEvent[], stock: number, today: string, soonDays = USAGE_SOON_DAYS): UsageEstimate {
  const t = dayNum(today);
  const ev = events.filter((e) => dayNum(e.date) >= t - USAGE_WINDOW_DAYS).sort((a, b) => a.date.localeCompare(b.date));
  const uses = ev.filter((e) => e.type === 'Use');
  const lastUsedOn = uses.length ? uses[uses.length - 1].date.slice(0, 10) : null;
  const base = { stock, days: null, reports: uses.length, perDay: null, lastUsedOn };
  if (stock <= 1e-9) return { ...base, state: 'out', need: 0 };
  if (uses.length < USAGE_MIN_REPORTS) return { ...base, state: 'unknown', need: USAGE_MIN_REPORTS - uses.length };
  const firstIn = ev.find((e) => e.type === 'In');
  const start = dayNum((firstIn ?? uses[0]).date);
  const span = Math.max(7, dayNum(uses[uses.length - 1].date) - start);
  const used = uses.reduce((n, e) => n + Math.abs(e.quantity), 0);
  const perDay = used / span;
  const last = Math.max(...events.map((e) => dayNum(e.date)));
  const remain = Math.max(0, stock - perDay * Math.max(0, t - last));
  const days = Math.round(remain / perDay);
  return { ...base, perDay, days, state: days <= soonDays ? 'soon' : 'ok', need: 0 };
}

/** 給畫面與通知用的文字（一律標示推估與依據） */
export function usageText(e: UsageEstimate, unit: string): string {
  if (e.state === 'out') return e.lastUsedOn ? `已用完（${Number(e.lastUsedOn.slice(5, 7))}/${Number(e.lastUsedOn.slice(8))} 補登）` : '已用完';
  const stock = `剩 ${Math.round(e.stock * 100) / 100} ${unit}`;
  if (e.state === 'unknown') return `${stock}・再補登 ${e.need} 次用完就能推估`;
  return `${stock}・推估約 ${e.days} 天後用完（依近 ${e.reports} 次紀錄）`;
}
