import { formatNtd, ledgerCategory, shiftMonth } from '@home/shared';
import { budgetsFor, entryViews, expenseByCategory } from './data';
import type { SyncState } from '../../data/sync';

/**
 * 分析類問題要送給線上模型的彙總：只有共用帳近 3 個月的分類支出與本月預算，
 * 不含個別帳目、備註、商店或個人帳。送出前會先給使用者看。
 */
export function analysisSummary(s: SyncState, today: string): string {
  const month = today.slice(0, 7);
  const months = [shiftMonth(month, -2), shiftMonth(month, -1), month];
  const entries = entryViews(s, null, () => null).filter((e) => !e.ownerUserId);
  const lines: string[] = [];
  for (const m of months) {
    const by = expenseByCategory(entries, m);
    const total = Object.values(by).reduce((n, x) => n + x, 0);
    const parts = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${ledgerCategory(k).name} ${formatNtd(v)}`);
    lines.push(`${m}${m === month ? `（到 ${today.slice(8)} 日）` : ''}：支出 ${formatNtd(total)}${parts.length ? `；${parts.join('、')}` : ''}`);
  }
  const budgets = Object.entries(budgetsFor(s, month));
  if (budgets.length) lines.push(`本月預算：${budgets.map(([k, v]) => `${ledgerCategory(k).name} ${formatNtd(v)}`).join('、')}`);
  return lines.join('\n');
}
