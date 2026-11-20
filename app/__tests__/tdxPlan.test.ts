import { DEFAULT_LIFE_SETTINGS, signUnlockCode, unlockKeyPair } from '@home/shared';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { tdxProviderUrl: 'https://tdx.example.com/' } } } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));

import { loadEntitlement, loadProviderUsage, recordProviderUsage, redeemUnlockCode } from '../src/data/entitlement';
import { tdxAccessFor } from '../src/features/useLife';

const kp = unlockKeyPair(new Uint8Array(32).fill(3));
const today = '2026-11-20';
const code = signUnlockCode({ v: 1, id: 'c1', plan: 'tdx', features: ['rail', 'bus'], exp: '2027-01-31' }, kp.privateKey);
const keys = { tdx: { clientId: 'id', clientSecret: 's' } };

describe('TDX 車班付費解鎖', () => {
  it('解鎖碼驗證後存在裝置；無效的碼顯示原因', async () => {
    expect(await redeemUnlockCode('TDX1-壞掉', today, kp.publicKey)).toEqual({ ok: false, message: '解鎖碼格式不正確，請確認有完整貼上' });
    expect(await loadEntitlement()).toBeNull();
    const r = await redeemUnlockCode(` ${code} `, today, kp.publicKey);
    expect(r.ok).toBe(true);
    expect(await loadEntitlement()).toMatchObject({ id: 'c1', code, exp: '2027-01-31' });
  });

  it('自己的金鑰免費；供應商服務要解鎖，解鎖後走代理', async () => {
    const byok = tdxAccessFor({ ...DEFAULT_LIFE_SETTINGS }, keys, null, today);
    expect(byok.rail).toEqual({ kind: 'byok', keys: keys.tdx });
    const locked = tdxAccessFor({ ...DEFAULT_LIFE_SETTINGS, tdxMode: 'provider' }, keys, null, today);
    expect(locked).toEqual({ rail: { blocked: 'locked' }, bus: { blocked: 'locked' } });
    const ent = await loadEntitlement();
    const paid = tdxAccessFor({ ...DEFAULT_LIFE_SETTINGS, tdxMode: 'provider' }, {}, ent, today);
    expect(paid.bus).toEqual({ kind: 'provider', baseUrl: 'https://tdx.example.com', code });
    // 過期就鎖回去
    expect(tdxAccessFor({ ...DEFAULT_LIFE_SETTINGS, tdxMode: 'provider' }, {}, ent, '2027-02-01').rail).toEqual({ blocked: 'locked' });
  });

  it('供應商服務用量按月累計（同時寫入不互相覆蓋）', async () => {
    await Promise.all([recordProviderUsage('2026-11', 1000), recordProviderUsage('2026-11', 500), recordProviderUsage('2026-11', 250)]);
    expect(await loadProviderUsage()).toEqual({ month: '2026-11', calls: 3, bytes: 1750 });
  });
});
