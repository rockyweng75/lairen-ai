import { readFileSync } from 'fs';
import { join } from 'path';
import { lifeErrorText, lifeFetcher, setLifeEnabled } from '../src/modules/life/data';
import { afterInteractions, kindState, lifeAuto, lifeJobs, markLifeReady, onLifeProgress, whenLifeReady } from '../src/modules/life/refresh';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));

/**
 * #87 App 端：啟動與首次設定期間不發生活資訊請求；準備好後補跑一次，各來源逐一回報進度。
 */
const fx = (n: string) => readFileSync(join(__dirname, '../../packages/shared/test/fixtures/life', n), 'utf8');

async function until(cond: () => boolean, ms = 2000) {
  for (const end = Date.now() + ms; !cond(); ) {
    if (Date.now() > end) throw new Error('等太久');
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('#87 生活資訊更新排程（App）', () => {
  const calls: string[] = [];
  beforeAll(() => {
    (globalThis as { fetch: unknown }).fetch = jest.fn(async (url: string) => {
      calls.push(url);
      const body = url.includes('open-meteo') ? fx('open-meteo-forecast.json') : url.includes('cpc.com.tw') ? fx('cpc-sixtypeoillistprice.json') : '{}';
      return { status: 200, headers: { get: () => null }, text: async () => body };
    });
  });

  it('還沒 ready：自動更新與直接請求都不送出（含辦公日曆）；ready 後補跑一次並逐一回報進度', async () => {
    setLifeEnabled(true);
    expect(await lifeAuto.trigger('open')).toBe(false);
    expect(await lifeAuto.trigger('foreground')).toBe(false);
    const direct = await lifeFetcher.request({ key: 'calendar.meta', source: 'calendar', url: 'https://data.gov.tw/x', ttl: 0, parse: (t) => t });
    expect(direct.status).toBe('deferred');
    expect(calls).toHaveLength(0);

    let waited = false;
    void whenLifeReady().then(() => { waited = true; });
    const seen: string[][] = [];
    const off = onLifeProgress(() => seen.push(Object.entries(lifeJobs()).map(([id, j]) => `${id}=${j.state}`)));
    markLifeReady(true);
    // 等這一輪跑完（開始後、沒有「更新中」的來源）
    await until(() => Object.keys(lifeJobs()).length > 0 && !Object.values(lifeJobs()).some((j) => j.state === 'loading'));
    off();
    expect(waited).toBe(true);
    expect(lifeAuto.runs).toHaveLength(1);
    expect(calls.some((u) => new URL(u).hostname === 'api.open-meteo.com')).toBe(true);
    // 第一次通知：全部「更新中」；之後每個來源各通知一次
    expect(seen[0].every((x) => x.endsWith('=loading'))).toBe(true);
    expect(seen.length).toBe(seen[0].length + 1);
    expect(kindState(lifeJobs(), 'weather')?.state).toBe('ok');

    // 30 秒內回前景不再更新
    expect(await lifeAuto.trigger('foreground')).toBe(false);
    expect(lifeAuto.runs).toHaveLength(1);
  });

  it('模組停用時自動更新不跑', async () => {
    setLifeEnabled(false);
    const n = calls.length;
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
    expect(await lifeAuto.trigger('foreground')).toBe(false);
    expect(calls).toHaveLength(n);
    jest.restoreAllMocks();
  });

  it('逾時的文字', () => {
    expect(lifeErrorText('timeout')).toBe('資料來源回應太慢，稍後自動再試');
  });

  it('afterInteractions：先等下一個畫格再等閒置；可取消', () => {
    const g = globalThis as { requestAnimationFrame?: unknown; requestIdleCallback?: unknown; cancelIdleCallback?: unknown };
    const saved = { raf: g.requestAnimationFrame, ric: g.requestIdleCallback, cic: g.cancelIdleCallback };
    const frames: Array<() => void> = [];
    const idles: Array<() => void> = [];
    g.requestAnimationFrame = (f: () => void) => frames.push(f);
    g.requestIdleCallback = (f: () => void) => idles.push(f);
    g.cancelIdleCallback = () => {};
    try {
      const cb = jest.fn();
      afterInteractions(cb);
      expect(idles).toHaveLength(0);
      frames.shift()!();
      expect(cb).not.toHaveBeenCalled();
      idles.shift()!();
      expect(cb).toHaveBeenCalledTimes(1);
      const cb2 = jest.fn();
      const cancel = afterInteractions(cb2);
      frames.shift()!();
      cancel();
      idles.shift()!();
      expect(cb2).not.toHaveBeenCalled();
    } finally {
      g.requestAnimationFrame = saved.raf;
      g.requestIdleCallback = saved.ric;
      g.cancelIdleCallback = saved.cic;
    }
  });
});
