import { describe, expect, it } from 'vitest';
import { CATEGORY_MODULE, DEFAULT_DELIVERY, DEFAULT_RULES, DEFAULT_SETTINGS, lentLabel, loanCandidates, NO_LOANS, NOTIFY_CATEGORIES, planDeliveries, visibleNotifications } from '../src/notifications';

const today = '2026-12-04';
const lent = { id: 'L1', circle: 'C1', itemId: 'drill', itemName: '電鑽', nick: '李家', dueDate: '2026-12-05' };
const borrowed = { id: 'R1', circle: 'C1', itemName: '帳篷', nick: '王家', dueDate: '2026-12-03' };

describe('親友圈借用提醒（#112）', () => {
  it('借出：到期前 1 天（預設）起提醒，標題寫借用家庭與物品，點開到親友圈', () => {
    const [n] = loanCandidates({ ...NO_LOANS, lent: [lent] }, today);
    expect(n).toMatchObject({ key: 'loan:out:L1:2026-12-05', category: 'Loan', title: '李家借的「電鑽」明天到期', body: '借給 李家・預計 12/5 歸還', url: '/circles/C1', action: 'openCircle', date: '2026-12-04' });
    expect(loanCandidates({ ...NO_LOANS, lent: [lent] }, '2026-12-03')).toEqual([]);
    expect(loanCandidates({ ...NO_LOANS, lent: [lent] }, '2026-12-01', 7)).toHaveLength(1);
  });
  it('借入：逾期也提醒（直到物主確認歸還、不再是借出中）', () => {
    const [n] = loanCandidates({ ...NO_LOANS, borrowed: [borrowed] }, today);
    expect(n).toMatchObject({ key: 'loan:in:R1:2026-12-03', title: '向王家借的「帳篷」已逾期 1 天', body: '預計 12/3 歸還給 王家' });
  });
  it('沒有歸還日不提醒；改了歸還日是新的一則', () => {
    expect(loanCandidates({ ...NO_LOANS, lent: [{ ...lent, dueDate: null }] }, today)).toEqual([]);
    const a = loanCandidates({ ...NO_LOANS, lent: [lent] }, today)[0].key;
    const b = loanCandidates({ ...NO_LOANS, lent: [{ ...lent, dueDate: '2026-12-04' }] }, today)[0];
    expect(b.key).not.toBe(a);
    expect(b.title).toBe('李家借的「電鑽」今天到期');
  });
  it('借用申請一收到就列在待處理', () => {
    const [n] = loanCandidates({ ...NO_LOANS, requests: [{ id: 'Q1', circle: 'C1', itemId: 'drill', itemName: '電鑽', nick: '陳家', dueDate: '2026-12-10', message: '週六去拿', at: '2026-12-04T01:00:00Z' }] }, today);
    expect(n).toMatchObject({ key: 'loan:req:Q1', title: '陳家想借「電鑽」', body: '預計 12/10 歸還・週六去拿', actionLabel: '查看申請', date: today });
  });
  it('類別歸在倉管（倉管上鎖時一起遮蔽）、預設推播、全家都看得到', () => {
    expect(NOTIFY_CATEGORIES).toContain('Loan');
    expect(CATEGORY_MODULE.Loan).toBe('inventory');
    expect(DEFAULT_DELIVERY.Loan).toBe('Push');
    const list = visibleNotifications(loanCandidates({ ...NO_LOANS, lent: [lent] }, today), DEFAULT_RULES, new Map(), { id: 'kid', role: 'Member' }, '2026-12-04T00:00:00Z');
    expect(list[0].module).toBe('inventory');
    const plan = planDeliveries(list, DEFAULT_DELIVERY, DEFAULT_SETTINGS, Date.parse('2026-12-04T09:00:00+08:00'), new Set());
    expect(plan).toHaveLength(1);
    expect(plan[0].title).toContain('電鑽');
  });
  it('物品頁文字：借給 ○○・到期日，逾期標示', () => {
    expect(lentLabel('李家', '2026-12-05', today)).toEqual({ text: '借給 李家・12/5 到期', overdue: false });
    expect(lentLabel('李家', '2026-12-01', today)).toEqual({ text: '借給 李家・已逾期 3 天（12/1 到期）', overdue: true });
    expect(lentLabel(undefined, null, today)).toEqual({ text: '借給 親友・沒有約定歸還日', overdue: false });
  });
});
