import { DEFAULT_LIFE_SETTINGS, signUnlockCode, unlockKeyPair } from '@home/shared';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { subscriptionUrl: 'https://sub.example.com/' } } } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));

import { loadEntitlement, loadSubscriptionUsage, recordSubscriptionUsage, redeemUnlockCode } from '../src/data/entitlement';
import { meteoAccessFor, tdxAccessFor } from '../src/modules/life/components/useLife';

const kp = unlockKeyPair(new Uint8Array(32).fill(3));
const today = '2026-11-20';
const code = signUnlockCode({ v: 2, id: 'c1', plan: 'opendata', platforms: { tdx: ['rail', 'bus'] }, exp: '2027-01-31' }, kp.privateKey);
const keys = { tdx: { clientId: 'id', clientSecret: 's' } };

describe('付費平台：自己的金鑰（免費）或訂閱線上平台', () => {
  it('解鎖碼驗證後加密存在裝置；無效的碼顯示原因', async () => {
    expect(await redeemUnlockCode('TDX1-壞掉', today, kp.publicKey)).toEqual({ ok: false, message: '解鎖碼格式不正確，請確認有完整貼上' });
    expect(await loadEntitlement()).toBeNull();
    const r = await redeemUnlockCode(` ${code} `, today, kp.publicKey);
    expect(r.ok).toBe(true);
    expect(await loadEntitlement()).toMatchObject({ id: 'c1', code, exp: '2027-01-31', platforms: { tdx: ['rail', 'bus'] } });
  });

  it('自己的金鑰免費；訂閱要解鎖，解鎖後走訂閱代理（網址帶平台路徑）', async () => {
    expect(tdxAccessFor({ ...DEFAULT_LIFE_SETTINGS }, keys, null, today).rail).toEqual({ kind: 'byok', keys: keys.tdx });
    const sub = { ...DEFAULT_LIFE_SETTINGS, accessModes: { tdx: 'subscription' as const } };
    expect(tdxAccessFor(sub, keys, null, today)).toEqual({ rail: { blocked: 'locked' }, bus: { blocked: 'locked' } });
    const ent = await loadEntitlement();
    expect(tdxAccessFor(sub, {}, ent, today).bus).toEqual({ kind: 'subscription', baseUrl: 'https://sub.example.com/tdx', code });
    // 過期就鎖回去
    expect(tdxAccessFor(sub, {}, ent, '2027-02-01').rail).toEqual({ blocked: 'locked' });
    // 舊版設定 tdxMode: 'provider' 視為訂閱
    expect(tdxAccessFor({ ...DEFAULT_LIFE_SETTINGS, tdxMode: 'provider' }, keys, null, today).rail).toEqual({ blocked: 'locked' });
  });

  it('天氣與空品：預設免費方案；自己的金鑰沒填不查；訂閱依解鎖的功能', async () => {
    expect(meteoAccessFor({ ...DEFAULT_LIFE_SETTINGS }, {}, null, today)).toEqual({ weather: { kind: 'free' }, air: { kind: 'free' } });
    const byok = { ...DEFAULT_LIFE_SETTINGS, accessModes: { openMeteo: 'byok' as const } };
    expect(meteoAccessFor(byok, {}, null, today).weather).toEqual({ blocked: 'needKey' });
    expect(meteoAccessFor(byok, { openMeteo: 'k' }, null, today).air).toEqual({ kind: 'byok', apiKey: 'k' });
    const r = await redeemUnlockCode(signUnlockCode({ v: 2, id: 'm', plan: 'opendata', platforms: { openMeteo: ['weather'] }, exp: null }, kp.privateKey), today, kp.publicKey);
    const ent = r.ok ? r.entitlement : null;
    const sub = meteoAccessFor({ ...DEFAULT_LIFE_SETTINGS, accessModes: { openMeteo: 'subscription' } }, {}, ent, today);
    expect(sub.weather).toMatchObject({ kind: 'subscription', baseUrl: 'https://sub.example.com/openMeteo' });
    expect(sub.air).toEqual({ blocked: 'locked' });
  });

  it('訂閱用量依平台按月累計（同時寫入不互相覆蓋）', async () => {
    await Promise.all([recordSubscriptionUsage('tdx', '2026-11', 1000), recordSubscriptionUsage('tdx', '2026-11', 500), recordSubscriptionUsage('tdx', '2026-11', 250)]);
    expect(await loadSubscriptionUsage()).toEqual({ tdx: { month: '2026-11', calls: 3, bytes: 1750 } });
  });
});

describe('訂閱網址設定', () => {
  it('打包後的 null（變成 {}）、空字串、非 https 都視為未設定', () => {
    for (const v of [{}, '', '  ', 'http://sub.example.com', null, 123]) {
      jest.resetModules();
      jest.doMock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { subscriptionUrl: v } } } }));
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { subscriptionUrl } = require('../src/data/entitlement') as typeof import('../src/data/entitlement');
      expect(subscriptionUrl()).toBeNull();
    }
  });
});
