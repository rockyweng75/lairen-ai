import { describe, expect, it } from 'vitest';
import { filterTips, LIFE_CARDS, lifeCardOn, lifeCards, mainLifeCards, moveLifeCard, toggleLifeCard, type LifeTip } from '../src';

const ids = (c: { id: string }[]) => c.map((x) => x.id);

describe('今天頁卡片自訂', () => {
  it('沒設定：預設順序，常用車班預設關', () => {
    const c = lifeCards(undefined);
    expect(ids(c)).toEqual(LIFE_CARDS.map((x) => x.id));
    expect(lifeCardOn(c, 'weather')).toBe(true);
    expect(lifeCardOn(c, 'rail')).toBe(false);
  });

  it('保留使用者順序，丟掉不認得的，新卡片插回預設位置', () => {
    const c = lifeCards([{ id: 'oil', on: true }, { id: 'weather', on: true }, { id: 'nope' as never, on: true }, { id: 'oil', on: false }]);
    const main = mainLifeCards(c);
    expect(main.slice(0, 2)).toEqual(['suspension', 'oil']);
    expect(main).toContain('week');
    expect(main.length).toBe(LIFE_CARDS.filter((x) => !x.partOf).length);
    // 逐 3 小時、空品緊跟在天氣後面
    const i = ids(c).indexOf('weather');
    expect(ids(c).slice(i, i + 3)).toEqual(['weather', 'hourly', 'air']);
  });

  it('關掉天氣時，附屬的逐 3 小時與空品也不顯示；再打開恢復原本開關', () => {
    let c = toggleLifeCard(lifeCards(null), 'air', false);
    c = toggleLifeCard(c, 'weather', false);
    expect(lifeCardOn(c, 'hourly')).toBe(false);
    c = toggleLifeCard(c, 'weather', true);
    expect(lifeCardOn(c, 'hourly')).toBe(true);
    expect(lifeCardOn(c, 'air')).toBe(false);
  });

  it('上移、下移；附屬卡片跟著走；到頂不動', () => {
    const base = lifeCards(null);
    const up = moveLifeCard(base, 'weather', -1);
    expect(mainLifeCards(up).slice(0, 2)).toEqual(['weather', 'suspension']);
    expect(ids(up).slice(0, 3)).toEqual(['weather', 'hourly', 'air']);
    expect(mainLifeCards(moveLifeCard(up, 'weather', -1))).toEqual(mainLifeCards(up));
    const down = moveLifeCard(base, 'week', 1);
    expect(mainLifeCards(down)).toEqual(mainLifeCards(base));
  });

  it('提醒分組篩選：冷熱一起關', () => {
    const tip = (kind: LifeTip['kind']): LifeTip => ({ id: kind, kind, title: '', body: '', actionLabel: null, action: { type: 'none' } });
    const all = [tip('rain'), tip('cold'), tip('hot'), tip('holiday')];
    expect(ids(filterTips(all, ['temp']))).toEqual(['rain', 'holiday']);
    expect(filterTips(all, [])).toBe(all);
  });
});
