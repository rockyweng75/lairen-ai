import { describe, expect, it } from 'vitest';
import { cardAllowed, categoryOn, lifeCategories, lifeSections, moveCategory, toggleCategory } from '../src/life/categories';
import { createLifeFetcher, memoryLifeStore } from '../src/life/fetcher';
import { pollBuses, refreshLife, type LifeSettings } from '../src/life/refresh';

const base: LifeSettings = { locations: [{ id: 'home', label: '家', district: '臺北市大安區' }], rails: [{ id: 'r1', kind: 'TRA', from: '1000', to: '1210' }], buses: [], fuel: '95' };

describe('#64 生活資訊分類', () => {
  it('預設：天氣、節氣、油價、發票、停班停課開；空品、車班關', () => {
    const c = lifeCategories(undefined, { tdxReady: true });
    expect(c.filter((x) => x.on).map((x) => x.id)).toEqual(['weather', 'almanac', 'oil', 'invoice', 'suspension']);
    // 舊版已設常用車班且有金鑰：車班跟著開
    expect(categoryOn(lifeCategories(undefined, { tdxReady: true, hasRails: true }), 'rail')).toBe(true);
  });
  it('需要金鑰的車班沒有金鑰時鎖定，開不起來', () => {
    const c = lifeCategories([{ id: 'rail', on: true }], { tdxReady: false });
    expect(c.find((x) => x.id === 'rail')).toMatchObject({ on: false, locked: true });
    expect(toggleCategory(c, 'rail', true).find((x) => x.id === 'rail')?.on).toBe(false);
    expect(categoryOn(lifeCategories(toggleCategory(lifeCategories(undefined, { tdxReady: true }), 'rail', true), { tdxReady: true }), 'rail')).toBe(true);
  });
  it('排序與分類列：今天＋開啟且有頁面的分類＋設定', () => {
    let prefs = toggleCategory(lifeCategories(undefined, { tdxReady: false }), 'weather', false);
    prefs = moveCategory(lifeCategories(prefs, { tdxReady: false }), 'invoice', -1);
    const cats = lifeCategories(prefs, { tdxReady: false });
    expect(lifeSections(cats).map((s) => s.label)).toEqual(['今天', '節氣', '發票', '油價', '停班停課', '設定']);
  });
  it('車班不放在分類列（開著也一樣，從今天頁車班卡進入）', () => {
    const cats = lifeCategories([{ id: 'rail', on: true }], { tdxReady: true });
    expect(categoryOn(cats, 'rail')).toBe(true);
    expect(lifeSections(cats).some((s) => s.label === '車班')).toBe(false);
  });
  it('卡片：關掉天氣就不顯示天氣卡；停班停課是安全資訊一律顯示；和你家有關不受影響', () => {
    const cats = lifeCategories([{ id: 'weather', on: false }, { id: 'suspension', on: false }], { tdxReady: false });
    expect(cardAllowed(cats, 'weather')).toBe(false);
    expect(cardAllowed(cats, 'week')).toBe(false);
    expect(cardAllowed(cats, 'suspension')).toBe(true);
    expect(cardAllowed(cats, 'tips')).toBe(true);
  });
  it('關閉的分類不發任何請求（只剩辦公日曆與停班停課）', async () => {
    const urls: string[] = [];
    const f = createLifeFetcher({ fetch: async (u: string) => { urls.push(u); throw new Error('offline'); }, store: memoryLifeStore(), now: () => 0 });
    const off: LifeSettings = { ...base, categories: (['weather', 'almanac', 'air', 'oil', 'invoice', 'suspension', 'rail'] as const).map((id) => ({ id, on: false })) };
    const jobs = await refreshLife(f, off, { tdx: { clientId: 'id', clientSecret: 's' } }, Date.parse('2026-12-10T00:00:00Z'), 'manual');
    expect(jobs.map((j) => j.kind).sort()).toEqual(['calendar', 'suspension']);
    expect(urls.some((u) => /open-meteo|tdx|cpc|invoice/.test(u))).toBe(false);
    expect(await pollBuses(f, { ...off, buses: [{ id: 'b', name: '站', city: 'Taipei', stationId: 's1', routes: [] }] as never }, {}, 0, 'manual', { clientId: 'id', clientSecret: 's' })).toEqual({});
  });
  it('開著的分類照常排程', async () => {
    const f = createLifeFetcher({ fetch: async () => { throw new Error('offline'); }, store: memoryLifeStore(), now: () => 0 });
    const on: LifeSettings = { ...base, categories: [{ id: 'air', on: true }, { id: 'rail', on: true }] };
    const jobs = await refreshLife(f, on, { tdx: { clientId: 'id', clientSecret: 's' } }, Date.parse('2026-12-10T00:00:00Z'), 'manual');
    expect(jobs.map((j) => j.kind).sort()).toEqual(['air', 'calendar', 'invoice', 'oil', 'rail', 'suspension', 'weather']);
  });
});
