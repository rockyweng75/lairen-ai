import { aiTaskRoute, GUIDES, onboardingTasksPatchSchema } from '@home/shared';
import fs from 'fs';
import path from 'path';

jest.mock('../src/data/onlineModel', () => ({
  loadOnline: jest.fn(async () => ({ enabled: true, provider: 'claude', apiKey: 'sk-ant-SECRET-OWN', model: 'm', baseUrl: '' })),
  loadSharedOnline: jest.fn(async () => ({ enabled: true, provider: 'gemini', apiKey: 'AIzaSECRET-SHARED', model: 'm', baseUrl: '', boundHost: 'x', sharedBy: 'dad' })),
  onlineReady: (s: { enabled?: boolean; apiKey?: string } | null) => !!s && !!s.enabled && !!s.apiKey,
}));
jest.mock('../src/modules/life/data', () => ({
  loadEffectiveLifeKeys: jest.fn(async () => ({ keys: {}, own: { cwa: 'CWA-SECRET', tdx: { clientId: 'id', clientSecret: 'TDX-SECRET' } }, sharedBy: { openMeteo: 'mom' } })),
}));
const ks = { householdId: 'h', in: [], waiting: [{ shareId: 's', service: 'ai', owner: 'dad' }, { shareId: 't', service: 'unlock', owner: 'dad' }], optOut: false, out: {}, salt: 'x' };
jest.mock('../src/data/keyShare', () => ({
  loadKeyShare: jest.fn(async () => ks),
  onKeyShareChange: () => () => {},
  onOwnKeyChange: () => () => {},
  mySharedServices: () => [],
}));

// eslint-disable-next-line import/first
import { loadKeyFlags } from '../src/features/useGuides';

const APP = path.join(__dirname, '../src/app');
/** expo-router 路徑 → 檔案（略過 (tabs) 等群組資料夾） */
function routeExists(href: string): boolean {
  const segs = href.split('?')[0].split('/').filter(Boolean);
  const walk = (dir: string, rest: string[]): boolean => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of entries) if (e.isDirectory() && /^\(.+\)$/.test(e.name) && walk(path.join(dir, e.name), rest)) return true;
    if (!rest.length) return fs.existsSync(path.join(dir, 'index.tsx'));
    const [head, ...tail] = rest;
    if (!tail.length && fs.existsSync(path.join(dir, `${head}.tsx`))) return true;
    if (fs.existsSync(path.join(dir, head)) && fs.statSync(path.join(dir, head)).isDirectory()) return walk(path.join(dir, head), tail);
    const dyn = entries.find((e) => /^\[.+\](\.tsx)?$/.test(e.name));
    if (!dyn) return false;
    return dyn.isDirectory() ? walk(path.join(dir, dyn.name), tail) : !tail.length;
  };
  return walk(APP, segs);
}

describe('#144 使用教學', () => {
  it('每篇的「前往設定」與教學頁都對應存在的路由', () => {
    for (const g of GUIDES) expect([g.id, routeExists(g.settingsHref)]).toEqual([g.id, true]);
    expect(routeExists('/guides')).toBe(true);
    expect(routeExists(`/guides/${GUIDES[0].id}`)).toBe(true);
    expect(routeExists(aiTaskRoute({ kind: 'waiting', by: '爸爸' }))).toBe(true);
    expect(routeExists('/no-such-page')).toBe(false);
  });

  it('設定狀態只回布林與分享者，不含金鑰內容', async () => {
    const f = await loadKeyFlags();
    expect(f).toEqual({
      ownOnline: 'claude',
      sharedOnline: { provider: 'gemini', by: 'dad' },
      ownLife: { cwa: true, tdx: true, openMeteo: false },
      lifeSharedBy: { openMeteo: 'mom' },
      waiting: { ai: 'dad' },
    });
    expect(JSON.stringify(f)).not.toMatch(/SECRET/);
  });

  it('關閉「使用家人分享的金鑰」時不列等待分享', async () => {
    ks.optOut = true;
    try { expect((await loadKeyFlags()).waiting).toEqual({}); } finally { ks.optOut = false; }
  });

  it('「設定 AI 助手」不會寫進同步的 onboarding 紀錄', () => {
    expect(onboardingTasksPatchSchema.safeParse({ done: ['ai'] }).success).toBe(false);
  });
});
