import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  backoffMs, createLifeAutoRefresh, createLifeFetcher, LIFE_FETCH_TIMEOUT_MS, LIFE_FOREGROUND_DEBOUNCE_MS, LIFE_MAX_CONCURRENT, LIFE_SOURCES,
  memoryLifeStore, parseCalendarCsv, parseCalendarCsvChunked, parseForecast, refreshLife,
  type LifeFetch, type LifeJobDone, type LifeSettings,
} from '../src';

/**
 * #87：逾時、逐一通知、同時上限、啟動不請求、回前景去抖動（假時鐘＋假 fetch）
 */
const fx = (n: string) => readFileSync(join(__dirname, 'fixtures/life', n), 'utf8');
const T0 = Date.parse('2026-11-19T08:00:00+08:00');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(T0);
});
afterEach(() => { vi.useRealTimers(); });

type Plan = { delay?: number; hang?: boolean; status?: number; body?: string };
/** 假 fetch：每個網址可指定延遲（假時鐘）或永遠不回；記錄同時進行數與是否收到 abort */
function slowFetch(plan: (url: string) => Plan = () => ({})) {
  const calls: string[] = [];
  const aborted: string[] = [];
  let active = 0;
  let peak = 0;
  const fn: LifeFetch = (url, init) => {
    calls.push(url);
    active++;
    peak = Math.max(peak, active);
    const p = plan(url);
    const body = p.body ?? (url.includes('open-meteo') ? fx('open-meteo-forecast.json') : url.includes('cpc.com.tw') ? fx('cpc-sixtypeoillistprice.json') : '{}');
    return new Promise((resolve, reject) => {
      const done = () => { active--; };
      init?.signal?.addEventListener('abort', () => { aborted.push(url); done(); reject(new Error('aborted')); });
      if (p.hang) return;
      setTimeout(() => { done(); resolve({ status: p.status ?? 200, headers: { get: () => null }, text: async () => body }); }, p.delay ?? 0);
    });
  };
  return { fn, calls, aborted, peak: () => peak };
}

const weatherReq = (key = 'weather.x', extra: Partial<{ timeoutMs: number; source: 'weather' | 'calendar' }> = {}) =>
  ({ key, source: extra.source ?? ('weather' as const), url: `https://api.open-meteo.com/${key}`, ttl: 3600_000, parse: parseForecast, ...(extra.timeoutMs ? { timeoutMs: extra.timeoutMs } : {}) });

describe('#87 逾時（AbortController）', () => {
  it('預設 10 秒逾時：中止請求、回 error/timeout，並走既有退避', async () => {
    const { fn, aborted } = slowFetch(() => ({ hang: true }));
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore() });
    const p = f.request(weatherReq());
    await vi.advanceTimersByTimeAsync(LIFE_FETCH_TIMEOUT_MS - 1);
    let settled = false;
    void p.then(() => { settled = true; });
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const r = await p;
    expect(r.status).toBe('error');
    expect(r.error).toBe('timeout');
    expect(aborted).toHaveLength(1);
    // 退避：30 秒內再要也不送（paused）
    const again = await f.request({ ...weatherReq(), mode: 'manual' });
    expect(again.status).toBe('paused');
    expect((await f.usage()).weather).toBe(1);
    // 退避過後才再送
    await vi.advanceTimersByTimeAsync(backoffMs(1));
    void f.request({ ...weatherReq(), mode: 'manual' });
    await vi.advanceTimersByTimeAsync(0);
    expect((await f.usage()).weather).toBe(2);
  });

  it('fetch 不理會 signal 也照樣在逾時結束', async () => {
    const fn: LifeFetch = () => new Promise(() => { /* 永遠不回、也不聽 abort */ });
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore() });
    const p = f.request(weatherReq());
    await vi.advanceTimersByTimeAsync(LIFE_FETCH_TIMEOUT_MS);
    expect((await p).error).toBe('timeout');
  });

  it('連續 3 次逾時暫停 15 分鐘（與其他失敗相同）', async () => {
    const { fn } = slowFetch(() => ({ hang: true }));
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore() });
    for (let i = 0; i < 3; i++) {
      const p = f.request({ ...weatherReq(), ttl: 0 });
      await vi.advanceTimersByTimeAsync(LIFE_FETCH_TIMEOUT_MS);
      expect((await p).error).toBe('timeout');
      await vi.advanceTimersByTimeAsync(backoffMs(i + 1) + 1);
    }
    expect(await f.pausedUntil('weather')).not.toBeNull();
  });

  it('大檔可覆寫：辦公日曆來源 20 秒；請求層級的 timeoutMs 最優先', async () => {
    expect(LIFE_SOURCES.calendar.timeoutMs).toBe(20_000);
    const { fn } = slowFetch(() => ({ delay: 15_000, body: '20260101,四,2,開國紀念日' }));
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore() });
    const cal = f.request({ key: 'calendar.2026', source: 'calendar', url: 'https://x/cal.csv', ttl: 0, parse: parseCalendarCsv });
    const short = f.request({ ...weatherReq('w2', { timeoutMs: 5_000 }) });
    await vi.advanceTimersByTimeAsync(15_000);
    expect((await cal).status).toBe('fresh');
    expect((await short).error).toBe('timeout');
  });

  it('逾時與下載內容一起算（連線很快但內容一直下載不完）', async () => {
    const fn: LifeFetch = async () => ({ status: 200, headers: { get: () => null }, text: () => new Promise(() => {}) });
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore() });
    const p = f.request(weatherReq());
    await vi.advanceTimersByTimeAsync(LIFE_FETCH_TIMEOUT_MS);
    expect((await p).error).toBe('timeout');
  });
});

describe('#87 同時請求上限 3', () => {
  it('同時最多 3 個送出，其他排隊；逾時從真的送出才開始算', async () => {
    const { fn, calls, peak } = slowFetch(() => ({ delay: 8_000 }));
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore() });
    const ps = Array.from({ length: 7 }, (_, i) => f.request(weatherReq(`w${i}`)));
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(LIFE_MAX_CONCURRENT);
    expect(f.concurrency().queued).toBe(4);
    await vi.advanceTimersByTimeAsync(8_000);
    expect(calls).toHaveLength(6);
    await vi.advanceTimersByTimeAsync(16_000);
    const rs = await Promise.all(ps);
    // 排隊等了 16 秒的也沒有逾時（每個只花 8 秒）
    expect(rs.every((r) => r.status === 'fresh')).toBe(true);
    expect(peak()).toBe(3);
    expect(f.concurrency()).toEqual({ active: 0, peak: 3, queued: 0 });
  });

  it('卡住的請求逾時後釋出名額給排隊的請求', async () => {
    const { fn, calls } = slowFetch((u) => (u.includes('/stuck') ? { hang: true } : { delay: 100 }));
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore() });
    const stuck = ['stuck1', 'stuck2', 'stuck3'].map((k) => f.request(weatherReq(k)));
    const ok = f.request(weatherReq('fine'));
    await vi.advanceTimersByTimeAsync(LIFE_FETCH_TIMEOUT_MS);
    expect((await Promise.all(stuck)).map((r) => r.error)).toEqual(['timeout', 'timeout', 'timeout']);
    await vi.advanceTimersByTimeAsync(100);
    expect((await ok).status).toBe('fresh');
    expect(calls.at(-1)).toContain('/fine');
  });
});

describe('#87 refreshLife 逐一通知', () => {
  const settings: LifeSettings = { locations: [{ id: 'home', label: '家', district: '臺北市大安區' }], rails: [], buses: [], fuel: '95', categories: [{ id: 'air', on: true }] };

  it('天氣卡住 30 秒：其他來源先完成並各自通知，天氣 10 秒逾時後通知 timeout', async () => {
    vi.setSystemTime(Date.parse('2026-11-22T13:00:00+08:00')); // 週日下午：油價該抓
    const { fn } = slowFetch((u) => (new URL(u).hostname === 'api.open-meteo.com' ? { delay: 30_000 } : { delay: 50 }));
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore() });
    const done: Array<{ at: number; d: LifeJobDone }> = [];
    let started: string[] = [];
    const all = refreshLife(f, settings, {}, Date.now(), 'auto', {}, {
      onStart: (jobs) => { started = jobs.map((j) => j.id); },
      onResult: (d) => done.push({ at: Date.now() - Date.parse('2026-11-22T13:00:00+08:00'), d }),
    });
    expect(started).toEqual(['weather:臺北市大安區', 'air:臺北市大安區', 'oil', 'invoice', 'calendar', 'suspension']);
    await vi.advanceTimersByTimeAsync(2_000);
    const early = done.map((x) => x.d.id);
    expect(early).toContain('oil');
    expect(early).toContain('air:臺北市大安區');
    expect(early).not.toContain('weather:臺北市大安區');
    await vi.advanceTimersByTimeAsync(LIFE_FETCH_TIMEOUT_MS);
    const res = await all;
    const w = res.find((r) => r.kind === 'weather')!;
    expect(w.ok).toBe(false);
    expect(w.error).toBe('timeout');
    expect(done.find((x) => x.d.kind === 'weather')!.at).toBeLessThanOrEqual(LIFE_FETCH_TIMEOUT_MS + 2_000);
    expect(done).toHaveLength(started.length);
  });

  it('單一來源丟例外不影響其他來源完成', async () => {
    const fn: LifeFetch = async (url) => {
      if (url.includes('cpc.com.tw')) throw new Error('boom');
      return { status: 200, headers: { get: () => null }, text: async () => (url.includes('open-meteo') ? fx('open-meteo-forecast.json') : '{}') };
    };
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore() });
    const r = await refreshLife(f, settings, {}, Date.now(), 'auto', {}, { onResult: () => { throw new Error('畫面壞了'); } });
    expect(r.find((x) => x.kind === 'weather')!.ok).toBe(true);
  });
});

describe('#87 啟動與首次設定期間不發請求', () => {
  it('ready() 為 false：回 deferred，不送、不算預算；ready 後照常', async () => {
    let ready = false;
    const { fn, calls } = slowFetch();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), ready: () => ready, alwaysOn: ['calendar'] });
    const settings: LifeSettings = { locations: [{ id: 'home', label: '家', district: '臺北市大安區' }], rails: [], buses: [], fuel: '95' };
    const r = await refreshLife(f, settings, {}, Date.now());
    expect(calls).toHaveLength(0);
    expect(r.find((x) => x.kind === 'weather')!.status).toBe('deferred');
    // 不受模組開關影響的辦公日曆也不送
    expect((await f.request({ key: 'calendar.meta', source: 'calendar', url: 'https://x', ttl: 0, parse: (t) => t })).status).toBe('deferred');
    expect(await f.usage()).toEqual({});
    ready = true;
    const p = f.request(weatherReq());
    await vi.advanceTimersByTimeAsync(0);
    expect((await p).status).toBe('fresh');
    expect(calls).toHaveLength(1);
  });

  it('自動更新排程：ready 前觸發只記下，ready 後補跑一次；模組停用不跑', async () => {
    let on = true;
    const run = vi.fn(async () => {});
    const auto = createLifeAutoRefresh({ now: () => Date.now(), run, enabled: () => on });
    expect(await auto.trigger('open')).toBe(false);
    expect(await auto.trigger('foreground')).toBe(false);
    expect(run).not.toHaveBeenCalled();
    auto.setReady(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    on = false;
    await vi.advanceTimersByTimeAsync(LIFE_FOREGROUND_DEBOUNCE_MS);
    expect(await auto.trigger('foreground')).toBe(false);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('#87 回前景去抖動 30 秒', () => {
  it('30 秒內多次回前景只更新一次；過了 30 秒才再更新；正在跑時併進同一輪', async () => {
    let finish: () => void = () => {};
    const run = vi.fn(() => new Promise<void>((r) => { finish = r; }));
    const auto = createLifeAutoRefresh({ now: () => Date.now(), run });
    auto.setReady(true);
    const first = auto.trigger('open');
    const joined = auto.trigger('foreground');
    finish();
    expect(await first).toBe(true);
    expect(await joined).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await auto.trigger('foreground')).toBe(false);
    await vi.advanceTimersByTimeAsync(19_999);
    expect(await auto.trigger('foreground')).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const p = auto.trigger('foreground');
    finish();
    expect(await p).toBe(true);
    expect(run).toHaveBeenCalledTimes(2);
    expect(auto.runs.map((x) => x.reason)).toEqual(['open', 'foreground']);
  });
});

describe('#87 大檔分段解析', () => {
  it('分段解析結果與一次解析相同；每 chunk 行讓出一次', async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => `2026${String((i % 12) + 1).padStart(2, '0')}${String((i % 28) + 1).padStart(2, '0')},一,${i % 7 ? 0 : 2},`);
    const text = ['西元日期,星期,是否放假,備註', ...rows].join('\n');
    const yields = vi.fn(async () => {});
    const chunked = await parseCalendarCsvChunked(text, 500, yields);
    expect(chunked).toEqual(parseCalendarCsv(text));
    expect(yields).toHaveBeenCalledTimes(2);
    // 實際一年的檔案不到一段：不多等
    const small = vi.fn(async () => {});
    expect(await parseCalendarCsvChunked(fx('dgpa-calendar-115.csv'), 500, small)).toEqual(parseCalendarCsv(fx('dgpa-calendar-115.csv')));
    expect(small).not.toHaveBeenCalled();
  });
});
