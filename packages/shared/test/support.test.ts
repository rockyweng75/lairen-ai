import { describe, expect, it } from 'vitest';
import {
  FUNDING_GOALS, ROADMAP, SUPPORT_REFRESH_MS, SUPPORT_RETRY_MS, SUPPORT_TIERS, goalViews, nearestTier, parseSupportPublic, roadmapFor, shouldRefreshSupport, sortWishes, topWish,
  type Wish,
} from '../src/support';

const wish = (issue: number, votes: number, state: Wish['state'] = 'wish', createdAt = `2026-12-${String(issue).padStart(2, '0')}T00:00:00Z`): Wish => ({ issue, title: `願望${issue}`, votes, state, createdAt });

describe('自由贊助價格選項', () => {
  it('對應到最接近的選項，一樣近取較低', () => {
    expect(nearestTier(0)).toBe(30);
    expect(nearestTier(-5)).toBe(30);
    expect(nearestTier(Number.NaN)).toBe(30);
    expect(nearestTier(44)).toBe(30);
    expect(nearestTier(45)).toBe(30);
    expect(nearestTier(46)).toBe(60);
    expect(nearestTier(250)).toBe(200);
    expect(nearestTier(260)).toBe(300);
    expect(nearestTier(99999)).toBe(3000);
    expect(SUPPORT_TIERS.every((t) => nearestTier(t) === t)).toBe(true);
  });
  it('選項不超過 Google Play 一個商品 100 個', () => {
    expect(SUPPORT_TIERS.length).toBeLessThanOrEqual(100);
    expect([...SUPPORT_TIERS].sort((a, b) => a - b)).toEqual([...SUPPORT_TIERS]);
  });
});

describe('公開 JSON 解析', () => {
  const ok = {
    v: 1, updatedAt: '2026-12-11T00:00:00Z',
    wishes: [wish(1, 3), { issue: 2, title: '', votes: 1, state: 'wish', createdAt: '2026-12-01' }, { issue: 3, title: 'x', votes: -1, state: 'wish', createdAt: '2026-12-01' }, { issue: 4, title: 'y', votes: 1, state: 'bogus', createdAt: '2026-12-01' }, { issue: 5, title: 'a\u0000b'.padEnd(200, 'c'), votes: 2.7, state: 'planned', createdAt: '2026-12-01', note: '下個月' }],
    goals: { relay: { raised: 100, target: 1000 }, platforms: { raised: 1, target: 0 }, evil: { raised: 1, target: 1 } },
    issues: { 10: { state: 'fixed', version: '1.0.3' }, x: { state: 'open' }, 11: { state: 'weird' } },
  };
  it('壞掉的項目略過，其餘保留', () => {
    const p = parseSupportPublic(ok)!;
    expect(p.wishes.map((w) => w.issue)).toEqual([1, 5]);
    expect(p.wishes[1]).toMatchObject({ votes: 2, state: 'planned', note: '下個月' });
    expect(p.wishes[1].title.length).toBe(80);
    expect(p.wishes[1].title.includes('\u0000')).toBe(false);
    expect(p.goals).toEqual({ relay: { raised: 100, target: 1000 } });
    expect(p.issues).toEqual({ 10: { state: 'fixed', version: '1.0.3' } });
  });
  it('版本或時間不對回傳 null', () => {
    expect(parseSupportPublic(null)).toBeNull();
    expect(parseSupportPublic({ ...ok, v: 2 })).toBeNull();
    expect(parseSupportPublic({ ...ok, updatedAt: 'x' })).toBeNull();
    expect(parseSupportPublic('[]')).toBeNull();
  });
  it('缺欄位時給空集合；最多 200 筆', () => {
    const p = parseSupportPublic({ v: 1, updatedAt: '2026-12-11T00:00:00Z', wishes: Array.from({ length: 300 }, (_, i) => wish(i + 1, 1, 'wish', '2026-12-01T00:00:00Z')) })!;
    expect(p.wishes.length).toBe(200);
    expect(p.goals).toEqual({});
    expect(p.issues).toEqual({});
  });
});

describe('讀取時機', () => {
  const now = Date.parse('2026-12-11T12:00:00Z');
  it('成功後一天內不讀、失敗後 6 小時內不重試', () => {
    expect(shouldRefreshSupport({}, now)).toBe(true);
    expect(shouldRefreshSupport({ fetchedAt: now - SUPPORT_REFRESH_MS + 1 }, now)).toBe(false);
    expect(shouldRefreshSupport({ fetchedAt: now - SUPPORT_REFRESH_MS }, now)).toBe(true);
    expect(shouldRefreshSupport({ fetchedAt: now - SUPPORT_REFRESH_MS * 2, failedAt: now - 1000 }, now)).toBe(false);
    expect(shouldRefreshSupport({ failedAt: now - SUPPORT_RETRY_MS }, now)).toBe(true);
  });
});

describe('許願板排序', () => {
  const list = [wish(1, 5), wish(2, 9, 'planned'), wish(3, 5), wish(4, 20, 'declined'), wish(5, 1, 'evaluating'), wish(6, 30, 'done')];
  it('票數最多：同票新的在前，不含暫不考慮與已完成', () => {
    expect(sortWishes(list, 'votes').map((w) => w.issue)).toEqual([2, 3, 1, 5]);
  });
  it('最新：全部依建立時間', () => {
    expect(sortWishes(list, 'newest').map((w) => w.issue)).toEqual([6, 5, 4, 3, 2, 1]);
  });
  it('已排入計畫：評估中、已排入、已完成', () => {
    expect(sortWishes(list, 'planned').map((w) => w.issue)).toEqual([6, 2, 5]);
  });
  it('每月評估挑許願中票數最多的', () => {
    expect(topWish(list)?.issue).toBe(3);
    expect(topWish([wish(1, 3, 'planned')])).toBeNull();
  });
});

describe('集資目標', () => {
  it('依序三項；沒公布時顯示尚未公布', () => {
    expect(FUNDING_GOALS.map((g) => g.id)).toEqual(['relay', 'platforms', 'features']);
    const v = goalViews(null);
    expect(v.every((g) => g.percent === null && g.label === '目標金額尚未公布')).toBe(true);
  });
  it('進度百分比最多 100，更多功能附上票數最高的願望', () => {
    const data = parseSupportPublic({ v: 1, updatedAt: '2026-12-11T00:00:00Z', wishes: [wish(1, 3)], goals: { relay: { raised: 1500, target: 30000 }, platforms: { raised: 90000, target: 60000 } } })!;
    const v = goalViews(data);
    expect(v[0].label).toBe('NT$ 1,500／NT$ 30,000・5%');
    expect(v[1].percent).toBe(100);
    expect(v[2].label).toBe('目標金額尚未公布');
    expect(v[2].goal.description).toContain('目前最高：願望1');
  });
});

describe('未來計畫', () => {
  it('每個項目 id 不重複，集資後進行的三項對應集資目標', () => {
    expect(new Set(ROADMAP.map((i) => i.id)).size).toBe(ROADMAP.length);
    expect(ROADMAP.filter((i) => i.state === 'funding').map((i) => i.goal)).toEqual(['relay', 'platforms', 'features']);
  });
  it('分頁：接下來依進行中→規劃中→集資後進行，並帶票數', () => {
    const items = [
      { id: 'a', title: 'A', description: '', state: 'funding' as const },
      { id: 'b', title: 'B', description: '', state: 'doing' as const, wish: 7 },
      { id: 'c', title: 'C', description: '', state: 'next' as const, wish: 8 },
      { id: 'd', title: 'D', description: '', state: 'done' as const },
    ];
    const data = parseSupportPublic({ v: 1, updatedAt: '2026-12-11T00:00:00Z', wishes: [wish(7, 4)] })!;
    const up = roadmapFor('upcoming', data, items);
    expect(up.map((i) => [i.id, i.votes])).toEqual([['b', 4], ['c', null], ['a', null]]);
    expect(roadmapFor('done', null, items).map((i) => i.id)).toEqual(['d']);
    expect(roadmapFor('upcoming', null).length).toBeGreaterThan(0);
  });
});
