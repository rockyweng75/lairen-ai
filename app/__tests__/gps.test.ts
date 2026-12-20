import { GPS_LOCATION_ID } from '@home/shared';
import { enableGps, GPS_KEY, loadGps, setLocator, turnOffGps, updateGps, type Locator, type Permission } from '../src/data/gps';
import { LIFE_SETTINGS_KEY, loadLifeSettings, saveLifeSettings } from '../src/modules/life/data';
import { diagEntries } from '../src/data/diagLog';
import { persist } from '../src/data/persist';

const MIN = 60_000;
const KAOHSIUNG = { lat: 22.627345, lon: 120.301712 };

function fake(opts: { perm?: Permission; request?: Permission; point?: { lat: number; lon: number } | 'hang' | 'error' } = {}): Locator & { calls: number } {
  const l = {
    calls: 0,
    permission: async () => opts.perm ?? 'granted',
    request: async () => opts.request ?? 'granted',
    current: () => {
      l.calls++;
      const p = opts.point ?? KAOHSIUNG;
      if (p === 'hang') return new Promise<never>(() => undefined);
      if (p === 'error') return Promise.reject(new Error('no fix'));
      return Promise.resolve(p);
    },
  };
  return l;
}

beforeEach(async () => {
  await persist.write(GPS_KEY, null);
  await persist.write(LIFE_SETTINGS_KEY, null);
});

describe('天氣目前位置（#92）：App 端', () => {
  it('同意 → 定位一次，目前位置排在地點第一個；存回設定時不寫進 life.settings', async () => {
    setLocator(fake());
    const r = await enableGps(0);
    expect(r.ok).toBe(true);
    expect(r.state).toMatchObject({ enabled: true, district: '高雄市新興區', fix: { lat: 22.627, lon: 120.302 } });
    const s = await loadLifeSettings();
    expect(s.locations[0]).toEqual({ id: GPS_LOCATION_ID, label: '目前位置', district: '高雄市新興區' });
    expect(s.locations[1].id).toBe('home');
    await saveLifeSettings(s);
    const raw = await persist.read<{ locations: Array<{ id: string }> }>(LIFE_SETTINGS_KEY);
    expect(raw?.locations.map((l) => l.id)).toEqual(['home']);
  });

  it('拒絕權限 → 維持手動地點、只記下問過了', async () => {
    setLocator(fake({ perm: 'undetermined', request: 'denied' }));
    const r = await enableGps(0);
    expect(r).toEqual({ ok: false, state: { enabled: false, asked: true } });
    expect((await loadLifeSettings()).locations.map((l) => l.id)).toEqual(['home']);
  });

  it('30 分鐘內不重新定位', async () => {
    const l = fake();
    setLocator(l);
    await enableGps(0);
    expect((await updateGps(10 * MIN)).located).toBe(false);
    expect(l.calls).toBe(1);
    expect((await updateGps(31 * MIN)).located).toBe(true);
    expect(l.calls).toBe(2);
  });

  it('定位逾時（5 秒）或之後沒有權限 → 沿用上次位置並標示', async () => {
    setLocator(fake());
    await enableGps(0);
    setLocator(fake({ point: 'hang' }));
    const t = await updateGps(40 * MIN);
    expect(t.state).toMatchObject({ district: '高雄市新興區', failure: 'timeout' });
    expect(t.changed).toBe(false);
    setLocator(fake({ perm: 'denied' }));
    const d = await updateGps(80 * MIN);
    expect(d.state).toMatchObject({ district: '高雄市新興區', failure: 'denied' });
    expect((await loadLifeSettings()).locations[0].district).toBe('高雄市新興區');
  }, 15_000);

  it('移動超過 3 公里才換鄉鎮區（changed＝要重查天氣）', async () => {
    setLocator(fake());
    await enableGps(0);
    setLocator(fake({ point: { lat: 22.64, lon: 120.30 } }));
    expect((await updateGps(31 * MIN)).changed).toBe(false);
    setLocator(fake({ point: { lat: 22.73, lon: 120.31 } }));
    const r = await updateGps(62 * MIN);
    expect(r.changed).toBe(true);
    expect(r.state.district).toBe('高雄市楠梓區');
  });

  it('關閉即刪除座標，連同那個鄉鎮區的天氣快取（手動地點在用的不刪）', async () => {
    setLocator(fake());
    await enableGps(0);
    await persist.write('life.cache.weather.高雄市新興區', '{"x":1}');
    await persist.write('life.cache.weather.臺北市大安區', '{"x":1}');
    await turnOffGps(['臺北市大安區']);
    expect(await loadGps()).toEqual({ enabled: false, asked: true });
    expect(JSON.stringify(await persist.read(GPS_KEY))).not.toMatch(/22\.|120\.|新興/);
    expect(await persist.read('life.cache.weather.高雄市新興區')).toBeNull();
    expect(await persist.read('life.cache.weather.臺北市大安區')).not.toBeNull();
  });

  it('診斷日誌只記「定位成功／失敗」，不含座標或鄉鎮區', async () => {
    setLocator(fake());
    await enableGps(0);
    const text = JSON.stringify(diagEntries());
    expect(text).toContain('定位成功');
    expect(text).not.toMatch(/22\.6|120\.3|新興區/);
  });
});
