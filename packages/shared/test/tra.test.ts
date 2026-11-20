import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  carClassName, createLifeFetcher, fetchRail, fetchTraOds, memoryLifeStore, parseOdsDay, parseOdsList, refreshLife, searchStations, stationName,
  TRA_COUNTIES, TRA_STATIONS, type LifeFetch, type LifeSettings,
} from '../src';

const fx = (n: string) => readFileSync(join(__dirname, 'fixtures/life', n), 'utf8');
const DAY = '2026-11-20';
const DAY_URL = 'https://ods.railway.gov.tw/tra-ods-web/ods/download/dataResource/exceptionDataResource/8ae4c983a1ee013a01a1f552cb5962f6';

function odsFetch() {
  const calls: string[] = [];
  const fn: LifeFetch = async (url) => {
    calls.push(url);
    const body = url.endsWith('/JSON/list') ? fx('tra-ods-list.html') : url === DAY_URL ? fx('tra-ods-day.json') : '{}';
    return { status: 200, headers: { get: () => null }, text: async () => body };
  };
  return { fn, calls };
}

describe('台鐵車站清單（官方車站基本資料集）', () => {
  it('244 站、代碼不重複、每站都有縣市', () => {
    expect(TRA_STATIONS).toHaveLength(244);
    expect(new Set(TRA_STATIONS.map((s) => s.id)).size).toBe(244);
    expect(TRA_STATIONS.every((s) => s.county && TRA_COUNTIES.includes(s.county))).toBe(true);
  });
  it('站碼正確（南港 0980、松山 0990；舊版把 0990 標成南港）', () => {
    expect(stationName('TRA', '0980')).toBe('南港');
    expect(stationName('TRA', '0990')).toBe('松山');
    expect(stationName('TRA', '1000')).toBe('臺北');
    expect(stationName('TRA', '1210')).toBe('新竹');
  });
  it('搜尋站名台／臺不分，完全相同的排第一；不含虛擬站', () => {
    expect(searchStations('TRA', '台北').map((s) => s.name)).toEqual(['臺北']);
    expect(searchStations('TRA', '汐止')[0]).toMatchObject({ name: '汐止', county: '新北市' });
    expect(searchStations('TRA', '中')[0].name.includes('中')).toBe(true);
    expect(searchStations('TRA', ' ')).toEqual([]);
    expect(searchStations('THSR', '台中')).toEqual([{ id: '1040', name: '台中' }]);
  });
});

describe('台鐵官方每日時刻表解析', () => {
  it('清單頁 → 各日期的下載網址', () => {
    expect(parseOdsList(fx('tra-ods-list.html'))).toEqual({
      '2026-11-21': 'https://ods.railway.gov.tw/tra-ods-web/ods/download/dataResource/exceptionDataResource/8ae4c983a1ee013a01a1f552cba862f7',
      [DAY]: DAY_URL,
    });
    expect(() => parseOdsList('<html></html>')).toThrow();
  });
  it('車種代碼', () => {
    expect(carClassName('1131')).toBe('區間');
    expect(carClassName('1132')).toBe('區間快');
    expect(carClassName('1107')).toBe('普悠瑪');
    expect(carClassName('1101')).toBe('太魯閣');
    expect(carClassName('110G')).toBe('自強');
    expect(carClassName('1110')).toBe('莒光');
    expect(carClassName('1270')).toBeNull();
  });
  it('只算起站在迄站之前的班次（方向）、排除貨車，依發車時間排序', () => {
    const r = parseOdsDay(fx('tra-ods-day.json'), [{ from: '1000', to: '1210' }, { from: '1210', to: '1000' }]);
    const go = r['1000-1210'];
    expect(go.length).toBe(11);
    expect(go.find((d) => d.trainNo === '9999')).toBeUndefined();
    expect(go.map((d) => d.dep)).toEqual([...go.map((d) => d.dep)].sort());
    expect(go.find((d) => d.trainNo === '271')).toMatchObject({ type: '普悠瑪' });
    expect(r['1210-1000'].map((d) => d.trainNo)).toEqual(['1212']);
  });
});

describe('沒有 TDX 金鑰：台鐵用官方每日時刻表', () => {
  const settings = (rails: LifeSettings['rails']): LifeSettings => ({ locations: [], rails, buses: [], fuel: null });
  const now = Date.parse('2026-11-20T08:00:00+08:00');

  it('兩條台鐵路線只抓 2 次（清單＋當日檔），之後只讀快取', async () => {
    const { fn, calls } = odsFetch();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: () => now, enabled: () => true });
    const s = settings([{ id: 'a', kind: 'TRA', from: '1000', to: '1210' }, { id: 'b', kind: 'TRA', from: '1210', to: '1000' }]);
    await refreshLife(f, s, {}, now);
    const ods = calls.filter((u) => u.includes('railway'));
    expect(ods).toHaveLength(2);
    const a = await fetchRail(f, 'TRA', '1000', '1210', DAY, 'cacheOnly');
    expect(a.data?.length).toBe(11);
    await refreshLife(f, s, {}, now + 60_000);
    expect(calls.filter((u) => u.includes('railway'))).toHaveLength(2);
  });

  it('之後新增路線：清單用快取，只重抓當日檔一次，舊路線保留', async () => {
    const { fn, calls } = odsFetch();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: () => now });
    await fetchTraOds(f, [{ from: '1000', to: '1210' }], DAY);
    const r = await fetchTraOds(f, [{ from: '1210', to: '1000' }], DAY);
    expect(calls.filter((u) => u.endsWith('/JSON/list'))).toHaveLength(1);
    expect(calls.filter((u) => u === DAY_URL)).toHaveLength(2);
    expect(Object.keys(r.data ?? {}).sort()).toEqual(['1000-1210', '1210-1000']);
  });

  it('清單沒有今天的檔案：回報 noData，不亂抓', async () => {
    const { fn } = odsFetch();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: () => now });
    const r = await fetchRail(f, 'TRA', '1000', '1210', '2026-12-31');
    expect(r).toMatchObject({ data: null, status: 'error', error: 'noData' });
  });

  it('高鐵沒有免金鑰來源：needKey，不發請求', async () => {
    const { fn, calls } = odsFetch();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: () => now });
    expect(await fetchRail(f, 'THSR', '1000', '1040', DAY)).toMatchObject({ status: 'error', error: 'needKey' });
    expect(calls).toHaveLength(0);
  });
});
