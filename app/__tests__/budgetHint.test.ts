import { budgetRowHint } from '../src/modules/ledger/data';

describe('預算頁分類說明（issue 245）', () => {
  it('本月已有支出時顯示本月已花，不說「沒有支出」', () => {
    const h = budgetRowHint(860, 0);
    expect(h.spent).toBe('本月已花 NT$ 860');
    expect(h.ref).toBe('前 3 個月沒有支出');
  });
  it('有建議值時註明依據是前 3 個月平均', () => {
    expect(budgetRowHint(0, 1500)).toEqual({ spent: null, ref: '建議 NT$ 1,500（前 3 個月平均）' });
  });
});
