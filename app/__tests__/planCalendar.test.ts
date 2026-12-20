import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyOp, emptyMaterialized, HlcClock, layoutWeek, monthGrid, refreshCalendar, refreshLife, DEFAULT_LIFE_SETTINGS, type Op } from '@home/shared';
import { lifeFetcher, setLifeEnabled, setLifeNetworkReady } from '../src/modules/life/data';
import { calEntries, readOfficeData } from '../src/modules/plans/calendar';
import { itemsInRange } from '../src/modules/plans/data';
import { mutations, type Mutation } from '../src/data/mutations';
import type { SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

const fx = (n: string) => readFileSync(join(__dirname, '../../packages/shared/test/fixtures/life', n), 'utf8');

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  const clock = new HlcClock('d', undefined, () => Date.now());
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run(mu: Mutation | string) {
      if (typeof mu === 'string') throw new Error(mu);
      mu.ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'm' } as Op));
      return mu;
    },
  };
}
const plan = { kind: 'Event' as const, startDate: '2026-12-04', endDate: null, allDay: true, startTime: null, repeat: 'None' as const, remind: 'None' as const, assignees: [] as string[] };

describe('家庭計劃月曆（#83）', () => {
  it('多天行程只算一筆、依來源分色；跨週切段', () => {
    const d = device();
    d.run(mutations.savePlan(null, { ...plan, title: '墾丁旅行', endDate: '2026-12-07' }));
    d.run(mutations.savePlan(null, { ...plan, kind: 'Todo', title: '繳電費', startDate: '2026-12-05' }));
    d.run(mutations.savePlan(null, { ...plan, kind: 'Todo', title: '採購', startDate: '2026-12-05', source: { module: 'inventory', kind: 'shopping', id: null, label: '採購清單' } }));
    const grid = monthGrid('2026-12');
    const entries = calEntries(itemsInRange(d.s, grid[0][0], grid[5][6], null));
    expect(entries.map((e) => `${e.title}:${e.start}~${e.end}:${e.tone}`).sort()).toEqual(['墾丁旅行:2026-12-04~2026-12-07:event', '採購:2026-12-05~2026-12-05:inventory', '繳電費:2026-12-05~2026-12-05:todo']);
    const w0 = layoutWeek(grid[0], entries);
    expect(w0.segments.find((s) => s.entry.title === '墾丁旅行')).toMatchObject({ col: 5, span: 2, continuesAfter: true });
    expect(w0.more[6]).toBe(1); // 12/5：旅行＋2 筆待辦 → 顯示 2 筆、+1
    expect(layoutWeek(grid[1], entries).segments[0]).toMatchObject({ col: 0, span: 2, continuesBefore: true });
  });

  it('不開生活資訊模組仍會抓辦公日曆（其他來源不查），快取後同年不再抓', async () => {
    const calls: string[] = [];
    (globalThis as { fetch: unknown }).fetch = jest.fn(async (url: string) => {
      calls.push(url);
      const body = url.includes('data.gov.tw') ? fx('datagov-14718.json') : url.includes('FileConversion') ? fx('dgpa-calendar-115.csv') : '{}';
      return { status: 200, headers: { get: () => null }, text: async () => body };
    });
    setLifeEnabled(false);
    const now = Date.parse('2026-06-01T09:00:00+08:00');
    // #87：App 啟動與首次設定期間連辦公日曆也不抓；首頁畫好之後才抓
    await refreshCalendar(lifeFetcher, now);
    expect(calls).toEqual([]);
    setLifeNetworkReady(true);
    await refreshLife(lifeFetcher, DEFAULT_LIFE_SETTINGS, {}, now);
    expect(calls.filter((u) => !/data\.gov\.tw|FileConversion/.test(u))).toEqual([]);
    expect(calls.filter((u) => u.includes('FileConversion'))).toHaveLength(1);
    await refreshCalendar(lifeFetcher, now + 86400_000);
    await refreshCalendar(lifeFetcher, now + 30 * 86400_000);
    expect(calls.filter((u) => u.includes('FileConversion'))).toHaveLength(1);
    const office = await readOfficeData(now);
    expect(office.calendar.find((x) => x.date === '2026-10-10')).toEqual({ date: '2026-10-10', holiday: true, note: '國慶日' });
  });
});
