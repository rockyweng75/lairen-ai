import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  alertFor, autoLimit, createLifeFetcher, currentHour, DISASTER_SUPPLIES, estimateFuelCost, every3h, fetchBusEta, fetchRail, forecastUrl, lifeTips, LIFE_SOURCES,
  memoryLifeStore, mergeOilHistory, normalizeDate, parseCpcHistory, historyToPrices, oilChanges, oilChangeText, lastOilChange, oilHistory, nextDepartures, oilFetchDue, oilView, oilWindowStart, parseBusEta, parseCpcPrices, parseCwaAlerts, parseForecast,
  parseThsrTimetable, parseTraTimetable, pollBuses, refreshLife, refreshOil, retryAfterMs, shortages, suggestLeave, taipeiDate, tdxToken, weatherPushes, weatherText,
  type LifeEvent, type LifeFetch, type LifeSettings, type StockLike,
} from '../src';

const fx = (n: string) => readFileSync(join(__dirname, 'fixtures/life', n), 'utf8');
const ms = (s: string) => Date.parse(`${s}:00+08:00`);

/** 假 fetch：依網址回樣本；可指定狀態碼 */
function fakeFetch(over: (url: string) => { status: number; body?: string; headers?: Record<string, string> } | null = () => null) {
  const calls: string[] = [];
  const fn: LifeFetch = async (url) => {
    calls.push(url);
    const o = over(url);
    const body = o?.body ?? (
      url.includes('open-meteo') ? fx('open-meteo-forecast.json')
      : url.includes('openid-connect') ? fx('tdx-token.json')
      : url.includes('/TRA/') ? fx('tdx-tra-od.json')
      : url.includes('/THSR/') ? fx('tdx-thsr-od.json')
      : url.includes('/Bus/') ? fx('tdx-bus-eta.json')
      : url.includes('Historical') ? fx(url.endsWith('prodid=4') ? 'cpc-history-diesel.xml' : 'cpc-history-95.xml')
      : url.includes('cpc.com.tw') ? fx('cpc-sixtypeoillistprice.json')
      : url.includes('cwa.gov.tw') ? fx('cwa-w-c0033-001.json')
      : '{}');
    const headers = o?.headers ?? {};
    return { status: o?.status ?? 200, headers: { get: (k: string) => headers[k.toLowerCase()] ?? null }, text: async () => body };
  };
  return { fn, calls };
}

function clock(start: string) {
  let t = ms(start);
  return { now: () => t, set: (s: string) => { t = ms(s); }, add: (m: number) => { t += m; } };
}

describe('回應解析（錄好的樣本）', () => {
  it('Open-Meteo：逐時、7 天、目前與逐 3 小時', () => {
    const f = parseForecast(fx('open-meteo-forecast.json'));
    expect(f.daily).toHaveLength(7);
    expect(f.hourly).toHaveLength(168);
    expect(f.daily[2]).toMatchObject({ date: '2026-11-21', rainProb: 70, code: 61 });
    expect(currentHour(f, ms('2026-11-19T08:05'))!.time).toBe('2026-11-19T08:00');
    expect(every3h(f, ms('2026-11-19T08:05')).map((h) => h.time.slice(11, 13))).toEqual(['08', '11', '14', '17', '20', '23']);
    expect(weatherText(2)).toBe('多雲');
    expect(weatherText(65)).toBe('大雨');
    expect(() => parseForecast('{"error":true,"reason":"Latitude must be in range"}')).toThrow();
    expect(forecastUrl(25.03, 121.54)).toContain('timezone=Asia%2FTaipei');
  });
  it('TDX 台鐵／高鐵時刻表、下一班與建議出門時間', () => {
    const tra = parseTraTimetable(fx('tdx-tra-od.json'), '1000', '1210');
    expect(tra.map((d) => `${d.dep} ${d.type} ${d.trainNo}`)).toEqual(['07:12 區間 1131', '08:24 自強 117', '08:41 區間快 2015', '12:24 自強 153']);
    expect(nextDepartures(tra, '08:30', 2).map((d) => d.trainNo)).toEqual(['2015', '153']);
    expect(suggestLeave(tra, '14:00')).toEqual({ train: tra[3], leave: '12:04' });
    expect(suggestLeave(tra, '07:00')).toBeNull();
    const thsr = parseThsrTimetable(fx('tdx-thsr-od.json'));
    expect(thsr.map((d) => `${d.dep}-${d.arr}`)).toEqual(['07:46-08:33', '08:11-09:00']);
  });
  it('TDX 公車到站：分鐘、即將進站、未發車、末班已過', () => {
    expect(parseBusEta(fx('tdx-bus-eta.json')).map((b) => `${b.route} ${b.label}`)).toEqual(['237 即將進站', '0東 3 分', '和平幹線 08:30 發車', '棕7 末班車已過']);
  });
  it('中油牌價：只取汽柴油零售 92／95／98／超柴，生效日', () => {
    expect(parseCpcPrices(fx('cpc-sixtypeoillistprice.json'))).toEqual({ effective: '2026-11-23', prices: { '98': 31.3, '95': 29.3, '92': 27.8, diesel: 26.6 } });
    expect(() => parseCpcPrices('[]')).toThrow();
    // 中油實際回傳（2026-11-20）：牌價生效日期是沒有分隔的民國日期
    const real = JSON.stringify([
      { 型別名稱: '汽柴油零售', 產品名稱: '98無鉛汽油', 參考牌價_金額: 34.7, 牌價生效日期: '1151116' },
      { 型別名稱: '汽柴油零售', 產品名稱: '95無鉛汽油', 參考牌價_金額: 32.7, 牌價生效日期: '1151116' },
      { 型別名稱: '汽柴油零售', 產品名稱: '超級柴油', 參考牌價_金額: 28.9, 牌價生效日期: '1151116' },
    ]);
    expect(parseCpcPrices(real)).toEqual({ effective: '2026-11-16', prices: { '98': 34.7, '95': 32.7, diesel: 28.9 } });
    expect(normalizeDate('20261116')).toBe('2026-11-16');
    expect(normalizeDate('115/11/16')).toBe('2026-11-16');
  });
  it('氣象署特報（選用）：寬鬆找出縣市與現象', () => {
    const a = parseCwaAlerts(fx('cwa-w-c0033-001.json'));
    expect(a).toEqual([{ county: '臺北市', phenomena: ['豪雨'] }]);
    expect(alertFor(a, '臺北市')).toBe('臺北市 豪雨特報');
    expect(alertFor(a, '新北市')).toBeNull();
  });
});

describe('lifeFetcher：快取、去重、預算、退避', () => {
  const weather = (f: ReturnType<typeof createLifeFetcher>, mode: 'auto' | 'manual' | 'cacheOnly' = 'auto') =>
    f.request({ key: 'weather.x', source: 'weather', url: 'https://api.open-meteo.com/x', ttl: 3600_000, parse: parseForecast, mode });

  it('畫面讀快取時剛好開始更新：更新仍會真的發出請求（不併進只讀快取）', async () => {
    const c = clock('2026-11-19T08:00');
    const { fn, calls } = fakeFetch();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: c.now });
    const [read, fresh] = await Promise.all([weather(f, 'cacheOnly'), weather(f, 'auto')]);
    expect(read.status).toBe('stale');
    expect(fresh.status).toBe('fresh');
    expect(calls).toHaveLength(1);
  });

  it('第一次同時發出的多個請求，用量都有記到（不互相覆蓋狀態）', async () => {
    const c = clock('2026-11-19T08:00');
    const f = createLifeFetcher({ fetch: async () => { throw new Error('offline'); }, store: memoryLifeStore(), now: c.now });
    await refreshLife(f, { locations: [{ id: 'home', label: '家', district: '臺北市大安區' }], rails: [], buses: [], fuel: '95', categories: [{ id: 'air', on: true }] }, {}, c.now(), 'manual');
    const used = await f.usage();
    expect(used.weather).toBe(1);
    expect(used.airQuality).toBe(1);
  });

  it('TTL 內一律用快取；過期才重送', async () => {
    const c = clock('2026-11-19T08:00');
    const { fn, calls } = fakeFetch();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: c.now });
    expect((await weather(f)).status).toBe('fresh');
    c.add(59 * 60_000);
    expect((await weather(f)).status).toBe('cached');
    c.add(60_000);
    expect((await weather(f)).status).toBe('fresh');
    expect(calls).toHaveLength(2);
  });
  it('同一資料同時只發一個請求', async () => {
    const { fn, calls } = fakeFetch();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: () => ms('2026-11-19T08:00') });
    const r = await Promise.all([weather(f), weather(f), weather(f)]);
    expect(calls).toHaveLength(1);
    expect(r.every((x) => x.status === 'fresh')).toBe(true);
  });
  it('手動更新至少間隔 60 秒', async () => {
    const c = clock('2026-11-19T08:00');
    const { fn, calls } = fakeFetch();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: c.now });
    await f.request({ key: 'k', source: 'weather', url: 'https://api.open-meteo.com/u', ttl: 0, parse: parseForecast, mode: 'manual' });
    c.add(30_000);
    expect((await f.request({ key: 'k', source: 'weather', url: 'https://api.open-meteo.com/u', ttl: 0, parse: parseForecast, mode: 'manual' })).status).toBe('tooSoon');
    c.add(31_000);
    expect((await f.request({ key: 'k', source: 'weather', url: 'https://api.open-meteo.com/u', ttl: 0, parse: parseForecast, mode: 'manual' })).status).toBe('fresh');
    expect(calls).toHaveLength(2);
  });
  it('離線、模組停用時不發請求；cacheOnly 不發請求', async () => {
    const { fn, calls } = fakeFetch();
    let on = false;
    let enabled = true;
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: () => 0, isOnline: () => on, enabled: () => enabled });
    expect((await weather(f)).status).toBe('offline');
    enabled = false;
    on = true;
    expect((await weather(f)).status).toBe('disabled');
    enabled = true;
    expect((await weather(f, 'cacheOnly')).status).toBe('stale');
    expect(calls).toHaveLength(0);
  });
  it('達自動上限（80%）停止自動更新，只允許手動；到預算上限全部停止；隔天歸零', async () => {
    const c = clock('2026-11-19T08:00');
    const { fn, calls } = fakeFetch();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: c.now, budgets: { weather: 5 } });
    expect(autoLimit(5)).toBe(4);
    for (let i = 0; i < 6; i++) { await f.request({ key: `k${i}`, source: 'weather', url: 'https://api.open-meteo.com/u', ttl: 0, parse: parseForecast }); }
    expect(calls).toHaveLength(4);
    expect((await f.request({ key: 'm', source: 'weather', url: 'https://api.open-meteo.com/u', ttl: 0, parse: parseForecast, mode: 'manual' })).status).toBe('fresh');
    expect((await f.request({ key: 'm2', source: 'weather', url: 'https://api.open-meteo.com/u', ttl: 0, parse: parseForecast, mode: 'manual' })).status).toBe('budget');
    expect((await f.usage()).weather).toBe(5);
    c.set('2026-11-20T00:01');
    expect((await f.request({ key: 'k9', source: 'weather', url: 'https://api.open-meteo.com/u', ttl: 0, parse: parseForecast })).status).toBe('fresh');
    expect((await f.usage()).weather).toBe(1);
  });
  it('429 依 Retry-After 退避；5xx 指數退避；連續 3 次失敗暫停 15 分鐘', async () => {
    const c = clock('2026-11-19T08:00');
    let mode: 'ok' | '429' | '503' = '429';
    const { fn, calls } = fakeFetch(() => (mode === '429' ? { status: 429, headers: { 'retry-after': '120' } } : mode === '503' ? { status: 503 } : null));
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: c.now });
    const r1 = await weather(f);
    expect(r1).toMatchObject({ status: 'error', error: 'http-429' });
    c.add(60_000);
    expect((await weather(f)).status).toBe('paused');
    c.add(61_000);
    mode = '503';
    expect((await weather(f)).error).toBe('http-503');
    // 第 2 次失敗：退避 60 秒
    c.add(59_000);
    expect((await weather(f)).status).toBe('paused');
    c.add(2_000);
    expect((await weather(f)).error).toBe('http-503');
    expect(await f.pausedUntil('weather')).toBe(c.now() + 15 * 60_000);
    c.add(14 * 60_000);
    expect((await weather(f)).status).toBe('paused');
    c.add(60_000);
    mode = 'ok';
    expect((await weather(f)).status).toBe('fresh');
    expect(await f.pausedUntil('weather')).toBeNull();
    expect(calls).toHaveLength(4);
    expect(retryAfterMs('Thu, 19 Nov 2026 00:02:00 GMT', Date.parse('2026-11-19T00:00:00Z'))).toBe(120_000);
  });
  it('失敗時回傳上次的結果與時間（離線顯示上次結果）', async () => {
    const c = clock('2026-11-19T08:00');
    let fail = false;
    const { fn } = fakeFetch(() => (fail ? { status: 500 } : null));
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: c.now });
    await weather(f);
    c.add(2 * 3600_000);
    fail = true;
    const r = await weather(f);
    expect(r.status).toBe('error');
    expect(r.data?.daily).toHaveLength(7);
    expect(r.at).toBe(ms('2026-11-19T08:00'));
  });
  it('網路錯誤（網頁版 CORS）回 network', async () => {
    const f = createLifeFetcher({ fetch: async () => { throw new TypeError('Failed to fetch'); }, store: memoryLifeStore(), now: () => 0 });
    expect((await weather(f)).error).toBe('network');
  });
});

describe('TDX 權杖快取與過期', () => {
  const keys = { clientId: 'id', clientSecret: 'secret' };
  it('權杖快取到過期前；過期才重新換；換了 client 也重換', async () => {
    const c = clock('2026-11-19T08:00');
    const { fn, calls } = fakeFetch();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: c.now });
    expect(await tdxToken(f, keys, c.now())).toBe('eyJ.sample.token');
    c.add(23 * 3600_000);
    await tdxToken(f, keys, c.now());
    expect(calls.filter((u) => u.includes('openid')).length).toBe(1);
    c.add(3600_000);
    await tdxToken(f, keys, c.now());
    expect(calls.filter((u) => u.includes('openid')).length).toBe(2);
    await tdxToken(f, { clientId: 'other', clientSecret: 'x' }, c.now());
    expect(calls.filter((u) => u.includes('openid')).length).toBe(3);
  });
  it('公車到站收到 401 換一次權杖再試；權杖帶在 Authorization', async () => {
    const c = clock('2026-11-19T08:00');
    let first = true;
    const headers: string[] = [];
    const { fn, calls } = fakeFetch((url) => {
      if (url.includes('/Bus/') && first) { first = false; return { status: 401 }; }
      return null;
    });
    const wrapped: LifeFetch = (url, init) => { if (init?.headers?.authorization) headers.push(init.headers.authorization); return fn(url, init); };
    const f = createLifeFetcher({ fetch: wrapped, store: memoryLifeStore(), now: c.now });
    const r = await fetchBusEta(f, keys, 'Taipei', '1001', c.now());
    expect(r.status).toBe('fresh');
    expect(calls.filter((u) => u.includes('openid')).length).toBe(2);
    expect(headers[0]).toBe('Bearer eyJ.sample.token');
    expect(calls.find((u) => u.includes('/Bus/'))).toContain('$select=RouteName,Direction,EstimateTime,StopStatus,NextBusTime');
  });
  it('沒有 BYOK 不查公車到站', async () => {
    const { fn, calls } = fakeFetch();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: () => 0 });
    expect(await pollBuses(f, { locations: [], rails: [], buses: [{ id: 'b', city: 'Taipei', stationId: '1', name: '和平復興路口' }], fuel: null }, {}, 0)).toEqual({});
    expect(calls).toHaveLength(0);
  });
  it('時刻表：沒有 TDX 金鑰不打 TDX（TDX 不帶權杖回 401），有金鑰時帶權杖', async () => {
    const seen: Array<{ url: string; headers?: Record<string, string> }> = [];
    const { fn } = fakeFetch();
    const f = createLifeFetcher({ fetch: (u, i) => { seen.push({ url: u, headers: i?.headers }); return fn(u, i); }, store: memoryLifeStore(), now: () => 0 });
    for (const kind of ['TRA', 'THSR'] as const) {
      const none = await fetchRail(f, kind, '1000', kind === 'TRA' ? '1210' : '1040', '2026-11-19');
      expect(none).toMatchObject({ status: 'error', error: 'needKey', data: null });
    }
    expect(seen).toHaveLength(0);
    const ok = await fetchRail(f, 'TRA', '1000', '1210', '2026-11-19', 'auto', { clientId: 'id', clientSecret: 's' }, 0);
    expect(ok.status).toBe('fresh');
    const rail = seen.find((x) => x.url.includes('/TRA/'));
    expect(rail?.headers?.authorization).toMatch(/^Bearer /);
  });
});

describe('油價抓取時程', () => {
  const log = (attempts: string[], success: string | null = null) => ({ attempts: attempts.map(ms), lastSuccess: success ? ms(success) : null });
  it('油價週從週日 12:30 開始', () => {
    expect(taipeiDate(oilWindowStart(ms('2026-11-22T12:29')))).toBe('2026-11-15');
    expect(taipeiDate(oilWindowStart(ms('2026-11-22T12:30')))).toBe('2026-11-22');
    expect(taipeiDate(oilWindowStart(ms('2026-11-25T09:00')))).toBe('2026-11-22');
  });
  it('週日 12:30 前不抓、12:30 後抓一次、拿到後整週不重抓', () => {
    const got = log(['2026-11-15T13:00'], '2026-11-15T13:00');
    expect(oilFetchDue(ms('2026-11-22T12:00'), got)).toBe(false);
    expect(oilFetchDue(ms('2026-11-22T12:31'), got)).toBe(true);
    const ok = log(['2026-11-22T12:31'], '2026-11-22T12:31');
    for (const t of ['2026-11-22T20:00', '2026-11-23T08:00', '2026-11-26T08:00', '2026-11-29T12:00']) expect(oilFetchDue(ms(t), ok)).toBe(false);
  });
  it('週日失敗不再重試，週一補抓一次；仍失敗整週不再抓（每週最多 2 次）', () => {
    const failSun = log(['2026-11-22T12:31']);
    expect(oilFetchDue(ms('2026-11-22T18:00'), failSun)).toBe(false);
    expect(oilFetchDue(ms('2026-11-23T08:00'), failSun)).toBe(true);
    const failBoth = log(['2026-11-22T12:31', '2026-11-23T08:00']);
    expect(oilFetchDue(ms('2026-11-24T08:00'), failBoth)).toBe(false);
  });
  it('週日沒開 App：週一補抓一次', () => {
    expect(oilFetchDue(ms('2026-11-23T07:00'), log([], '2026-11-15T13:00'))).toBe(true);
    expect(oilFetchDue(ms('2026-11-23T09:00'), log(['2026-11-23T07:00']))).toBe(false);
  });
  it('refreshOil：拿到後累積週歷史、算漲跌、漲價提醒週日晚上前加油', async () => {
    const c = clock('2026-11-22T13:00');
    const { fn, calls } = fakeFetch();
    const store = memoryLifeStore();
    const f = createLifeFetcher({ fetch: fn, store, now: c.now });
    await f.writeCache('oil.history', [{ effective: '2026-11-16', prices: { '92': 27.6, '95': 29.1, '98': 31.1, diesel: 26.6 } }]);
    expect((await refreshOil(f, c.now())).fetched).toBe(true);
    c.add(3600_000);
    expect((await refreshOil(f, c.now())).fetched).toBe(false);
    expect(calls).toHaveLength(1);
    const hist = (await f.cached<Array<{ effective: string }>>('oil.history'))!.data;
    const v = oilView(hist as never, '2026-11-22')!;
    expect(v.upcoming).toBe(true);
    expect(v.diff).toEqual({ '92': 0.2, '95': 0.2, '98': 0.2, diesel: 0 });
    expect(v.fillUpBefore).toBe(true);
    expect(v.thisWeek?.prices['95']).toBe(29.1);
    expect(estimateFuelCost(v, '95', 30, '2026-11-22')).toBe(873);
    expect(estimateFuelCost(v, '95', 30, '2026-11-23')).toBe(879);
    // 週一生效後不再提醒
    expect(oilView(hist as never, '2026-11-23')!.fillUpBefore).toBe(false);
  });
  it('週歷史最多 26 週、同一生效日合併（新抓到的蓋過）', () => {
    let h: Array<{ effective: string; prices: Record<string, number> }> = [];
    for (let i = 0; i < 30; i++) h = mergeOilHistory(h, { effective: `2026-${String(Math.floor(i / 28) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`, prices: { '95': 29 + i / 10 } }) as never;
    expect(h).toHaveLength(26);
    h = mergeOilHistory(h, { effective: h[25].effective, prices: { '95': 1 } } as never) as never;
    expect(h).toHaveLength(26);
    expect(h[25].prices['95']).toBe(1);
    h = mergeOilHistory(h, { effective: h[25].effective, prices: { diesel: 2 } } as never) as never;
    expect(h[25].prices).toEqual({ '95': 1, diesel: 2 });
  });
});

describe('提醒規則', () => {
  const f = parseForecast(fx('open-meteo-forecast.json'));
  const items: StockLike[] = [
    { id: 'i1', name: '電池', stock: 0, safetyStock: 4 },
    { id: 'i2', name: '礦泉水', stock: 12, safetyStock: 6 },
    { id: 'i3', name: '泡麵', stock: 1, safetyStock: 2 },
    { id: 'i4', name: '化妝水', stock: 0, safetyStock: 1 },
  ];
  const events: LifeEvent[] = [
    { id: 'p1', kind: 'shopping', title: '週六採購・6 項', date: '2026-11-21', time: '10:00' },
    { id: 'p2', kind: 'plan', title: '接小孩', date: '2026-11-19', time: '18:00' },
    { id: 'b1', kind: 'booking', title: '家用車', date: '2026-11-24', time: null },
  ];
  it('降雨 ≥ 60% 的安排 → 改到下一個不下雨的日子；< 60% 不提醒', () => {
    const tips = lifeTips({ forecast: f, today: '2026-11-19', events, items });
    const rain = tips.filter((t) => t.kind === 'rain');
    expect(rain.map((t) => t.id)).toEqual(['rain:shopping:p1:2026-11-21', 'rain:booking:b1:2026-11-24']);
    expect(rain[0]).toMatchObject({ title: '週六降雨 70%', actionLabel: '改到週日', action: { type: 'reschedule', suggest: '2026-11-22' } });
  });
  it('大雨或強風 → 防災物品不足加進採購清單（關鍵字比對，「化妝水」不算水）', () => {
    expect(shortages(items, DISASTER_SUPPLIES).map((s) => s.name)).toEqual(['泡麵', '電池', '手電筒', '行動電源']);
    const storm = lifeTips({ forecast: f, today: '2026-11-19', events: [], items }).find((t) => t.kind === 'storm')!;
    expect(storm.title).toBe('週二可能有大雨');
    expect(storm.action).toMatchObject({ type: 'addShopping' });
  });
  it('晴天低濕 → 曬棉被加待辦', () => {
    const q = lifeTips({ forecast: f, today: '2026-11-19', events: [], items }).find((t) => t.kind === 'quilt')!;
    expect(q).toMatchObject({ title: '週日適合曬棉被', action: { type: 'addTodo', title: '曬棉被', date: '2026-11-22' } });
  });
  it('特報（BYOK）優先作為標題', () => {
    const t = lifeTips({ forecast: f, today: '2026-11-19', events: [], items, alert: '臺北市 豪雨特報' }).find((x) => x.kind === 'storm')!;
    expect(t.title).toBe('臺北市 豪雨特報');
  });
  it('漲價提醒；寒流高溫', () => {
    const oil = oilView([{ effective: '2026-11-16', prices: { '95': 29.1 } }, { effective: '2026-11-23', prices: { '95': 29.3 } }], '2026-11-22');
    const t = lifeTips({ forecast: null, today: '2026-11-22', events: [], items: [], oil, fuel: '95' });
    expect(t).toEqual([expect.objectContaining({ kind: 'oilUp', title: '下週油價漲 0.2 元', body: '95 週一起 29.3 元，週日晚上前加油' })]);
    const cold = { ...f, daily: f.daily.map((d, i) => (i === 1 ? { ...d, min: 8 } : d)) };
    expect(lifeTips({ forecast: cold, today: '2026-11-19', events: [], items }).some((x) => x.kind === 'cold' && x.title === '明天低溫 8°')).toBe(true);
  });
  it('推播由早上的預報計算：今天有安排且降雨 ≥ 60%；今天明天大雨強風', () => {
    expect(weatherPushes(f, '2026-11-19', events)).toEqual([]);
    expect(weatherPushes(f, '2026-11-21', events)).toEqual([{ key: 'life.rain.2026-11-21', title: '今天降雨 70%', body: '記得帶傘：週六採購・6 項' }]);
    expect(weatherPushes(f, '2026-11-23', []).map((p) => p.key)).toEqual(['life.storm.2026-11-24']);
  });
});

describe('請求次數（假時鐘模擬一週典型使用）', () => {
  /**
   * 每天：開 App 5 次（07:30、12:10、18:00、21:00、22:30）、車班頁開 10 分鐘（08:00–08:10，每 30 秒輪詢）、
   * 桌面小工具每 30 分鐘更新（只讀快取）。設定：2 個地點（不同鄉鎮區）、2 條台鐵／高鐵路線、1 個公車站牌。
   */
  async function simulate(withKeys: boolean) {
    const c = clock('2026-11-16T00:00'); // 週一
    const { fn } = fakeFetch();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: c.now });
    const settings: LifeSettings = {
      locations: [{ id: 'home', label: '家', district: '臺北市大安區' }, { id: 'work', label: '公司', district: '新竹市東區' }],
      rails: [{ id: 'r1', kind: 'TRA', from: '1000', to: '1210' }, { id: 'r2', kind: 'THSR', from: '1000', to: '1040' }],
      buses: [{ id: 'b1', city: 'Taipei', stationId: '1001', name: '和平復興路口' }], fuel: '95',
    };
    const keys = withKeys ? { tdx: { clientId: 'id', clientSecret: 's' } } : {};
    const perDay: Array<Record<string, number>> = [];
    for (let d = 0; d < 7; d++) {
      const date = taipeiDate(c.now());
      const before = f.log.length;
      const events: Array<[string, () => Promise<unknown>]> = [];
      for (const t of ['07:30', '12:10', '18:00', '21:00', '22:30']) events.push([t, () => refreshLife(f, settings, keys, c.now())]);
      for (let i = 0; i <= 20; i++) {
        const mm = String(i * 30 / 60 | 0).padStart(2, '0');
        events.push([`08:${mm}:${i % 2 ? '30' : '00'}`, () => pollBuses(f, settings, keys, c.now())]);
      }
      for (let h = 0; h < 24; h++) for (const m of ['00', '30']) events.push([`${String(h).padStart(2, '0')}:${m}`, async () => {
        // 小工具只讀快取
        const n = f.log.length;
        await f.request({ key: 'weather.臺北市大安區', source: 'weather', url: '', ttl: 0, parse: parseForecast, mode: 'cacheOnly' });
        if (f.log.length !== n) throw new Error('小工具不應發請求');
      }]);
      events.sort((a, b) => a[0].localeCompare(b[0]));
      for (const [t, run] of events) {
        const [hh, mi, ss] = t.split(':');
        c.set(`${date}T${hh}:${mi}`);
        if (ss) c.add(Number(ss) * 1000);
        await run();
      }
      const counts: Record<string, number> = {};
      for (const e of f.log.slice(before)) counts[e.source] = (counts[e.source] ?? 0) + 1;
      perDay.push(counts);
      c.set(`${date}T23:59`);
      c.add(60_000);
    }
    return perDay;
  }

  it('免金鑰：每天各來源在預算內（TDX ≤ 20／天、油價 ≤ 2／週、天氣每地點每小時 ≤ 1）', async () => {
    const days = await simulate(false);
    // 列出數字（週一到週日）
    console.log('免金鑰每日請求數', JSON.stringify(days));
    for (const d of days) {
      // TDX 時刻表沒有金鑰不查
      expect(d.tdxTimetable ?? 0).toBe(0);
      expect(d.weather).toBe(10); // 2 地點 × 5 次開 App（間隔都超過 1 小時）
      expect(d.tdxBus ?? 0).toBe(0);
    }
    const oil = days.reduce((a, d) => a + (d.oil ?? 0), 0);
    expect(oil).toBeLessThanOrEqual(2);
    expect(days[6].oil).toBe(1); // 週日 12:30 後第一次開 App
  });
  it('有 BYOK：公車到站只在車班頁開著時每 30 秒 1 次（10 分鐘 = 21 次），權杖一天換 1 次', async () => {
    const days = await simulate(true);
    console.log('BYOK 每日請求數', JSON.stringify(days));
    for (const d of days) {
      expect(d.tdxBus).toBe(21);
      expect(d.tdxToken ?? 0).toBeLessThanOrEqual(1);
      expect(d.tdxBus).toBeLessThanOrEqual(LIFE_SOURCES.tdxBus.dailyBudget);
    }
  });
});

describe('油價漲跌（中油歷史牌價補齊）', () => {
  it('解析中油歷史牌價（實際回應樣本）並合併成每週牌價', () => {
    const p95 = parseCpcHistory(fx('cpc-history-95.xml'));
    expect(p95.at(-1)).toEqual({ effective: '2026-11-23', price: 32.7 });
    expect(p95.find((x) => x.effective === '2026-09-14')).toEqual({ effective: '2026-09-14', price: 32.7 });
    const hist = historyToPrices({ '95': p95, diesel: parseCpcHistory(fx('cpc-history-diesel.xml')) });
    expect(hist.at(-1)).toEqual({ effective: '2026-11-23', prices: { '95': 32.7, diesel: 29.9 } });
    expect(() => parseCpcHistory('<DataSet/>')).toThrow();
  });

  it('一句話說明漲跌：漲、跌、不調整；不調整時看得到上次調整', () => {
    const hist = [
      { effective: '2026-11-09', prices: { '95': 32.5, diesel: 30.0 } },
      { effective: '2026-11-16', prices: { '95': 32.7, diesel: 29.9 } },
    ];
    const v = oilView(hist, '2026-11-17');
    expect(oilChanges(v, '95')).toEqual({ gasoline: { fuel: '95', diff: 0.2, direction: 'up' }, diesel: { fuel: 'diesel', diff: -0.1, direction: 'down' } });
    expect(oilChangeText(oilChanges(v, '95'))).toBe('汽油漲 0.2 元、柴油跌 0.1 元');
    // 常用柴油時汽油以 95 代表
    expect(oilChanges(v, 'diesel').gasoline?.fuel).toBe('95');
    const flat = [...hist, { effective: '2026-11-23', prices: { '95': 32.7, diesel: 29.9 } }];
    expect(oilChangeText(oilChanges(oilView(flat, '2026-11-22'), '95'))).toBe('不調整');
    expect(lastOilChange(flat, '95')).toEqual({ effective: '2026-11-16', diff: 0.2 });
    // 只有一週：還不知道漲跌
    expect(oilChangeText(oilChanges(oilView(hist.slice(0, 1), '2026-11-10'), '95'))).toBeNull();
  });

  it('新安裝：抓到本週牌價後補抓四種油品歷史一次，馬上看得出漲跌；之後不再補抓', async () => {
    const c = clock('2026-11-22T13:00'); // 週日 12:30 後
    const { fn, calls } = fakeFetch();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: c.now });
    await refreshOil(f, c.now());
    expect(calls.filter((u) => u.includes('Historical'))).toHaveLength(4);
    const v = oilView(await oilHistory(f), '2026-11-22');
    expect(v?.diff['95']).toBeDefined();
    c.add(86400_000);
    await refreshOil(f, c.now());
    expect(calls.filter((u) => u.includes('Historical'))).toHaveLength(4);
  });

  it('歷史端點失敗：7 天後才再試', async () => {
    const c = clock('2026-11-22T13:00');
    const { fn, calls } = fakeFetch((u) => (u.includes('Historical') ? { status: 500 } : null));
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: c.now });
    await refreshOil(f, c.now());
    const n = calls.filter((u) => u.includes('Historical')).length;
    expect(n).toBeGreaterThan(0);
    for (let d = 1; d < 7; d++) { c.add(86400_000); await refreshOil(f, c.now()); }
    expect(calls.filter((u) => u.includes('Historical')).length).toBe(n);
    c.add(86400_000 + 16 * 60_000); // 超過 7 天且過了失敗暫停
    await refreshOil(f, c.now());
    expect(calls.filter((u) => u.includes('Historical')).length).toBeGreaterThan(n);
  });
});
