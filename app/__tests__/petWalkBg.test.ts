/** issue 284 背景散步：散步狀態存在裝置、App 重開後接續、回到前景判斷自動結束、結束時算步數 */
const mockStore = new Map<string, unknown>();
jest.mock('../src/data/persist', () => ({
  persist: {
    read: async (k: string) => (mockStore.has(k) ? JSON.parse(JSON.stringify(mockStore.get(k))) : null),
    write: async (k: string, v: unknown) => { if (v === null) mockStore.delete(k); else mockStore.set(k, v); },
  },
}));
const mockSensor = { count: 1000, bootAt: 1_000_000, health: null as null | { steps: number | null; meters: number | null; lastStepAt: number | null } };
jest.mock('../modules/expo-walk-sensor/src', () => ({
  walkSensorNative: {
    hasStepCounter: () => true,
    readStepCounter: async () => ({ count: mockSensor.count, bootAt: mockSensor.bootAt }),
    healthStatus: () => 'available',
    healthGranted: async () => mockSensor.health !== null,
    requestHealth: async () => false,
    healthRead: async () => mockSensor.health,
  },
}));

import { addWalkBall, beginWalk, checkWalk, endWalk, loadWalk, onWalk, saveWalk } from '../src/modules/pet/walk';

const T0 = Date.parse('2026-12-26T01:00:00Z');
const MIN = 60_000;

beforeEach(() => { mockStore.clear(); mockSensor.count = 1000; mockSensor.health = null; });

describe('背景散步狀態（issue 284）', () => {
  it('開始時記下累計值並存在裝置；重新讀取（App 重開）可以接續；撿球計入', async () => {
    const seen: unknown[] = [];
    const off = onWalk((s) => seen.push(s));
    const s = await beginWalk(T0);
    expect(s).toMatchObject({ start: T0, base: 1000, balls: 0 });
    expect(await loadWalk()).toEqual(s);
    await addWalkBall();
    expect((await loadWalk())!.balls).toBe(1);
    await saveWalk(null);
    expect(await loadWalk()).toBeNull();
    expect(seen.at(-1)).toBeNull();
    off();
  });

  it('回到前景讀一次計步器：有走就繼續；1 小時沒新步數就自動結束在最後有步數的時間', async () => {
    let s = await beginWalk(T0);
    mockSensor.count = 3000;
    let r = await checkWalk(s, T0 + 30 * MIN);
    expect(r.autoEnd).toBeNull();
    s = r.s;
    expect(s.lastStepAt).toBe(T0 + 30 * MIN);
    r = await checkWalk(s, T0 + 100 * MIN);
    expect(r.autoEnd).toBe(T0 + 30 * MIN);
  });

  it('結束：計步器相減、沒有 Health Connect 時距離用步數×0.7 估算', async () => {
    const s = await beginWalk(T0);
    mockSensor.count = 3000;
    const r = await endWalk(s, Date.now());
    expect(r.steps).toBe(2000);
    expect(r.meters).toBe(1400);
    expect(r.estimated).toBe(true);
  });

  it('有 Health Connect：步數取大、距離用 Health Connect 的', async () => {
    const s = await beginWalk(T0);
    mockSensor.count = 3000;
    mockSensor.health = { steps: 2500, meters: 1900, lastStepAt: null };
    const r = await endWalk(s, Date.now());
    expect(r).toMatchObject({ steps: 2500, meters: 1900, estimated: false, partial: false });
  });
});
