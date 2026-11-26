import { applyOp, emptyMaterialized, HlcClock, type Materialized, type Op } from '@home/shared';
import { captureError } from '../src/data/errorLog';
import { __resetDiag, attachDiagStorage, clearDiag, diag, diagEntries, DIAG_ALIAS_KEY, DIAG_LOG_KEY, flushDiag, setDiagNameSource } from '../src/data/diagLog';
import { buildSections, finalText, finalTitle, namesFor, submitFeedback, FEEDBACK_MINE_KEY, FEEDBACK_SENT_KEY } from '../src/data/feedback';
import { mutations, type Mutation } from '../src/data/mutations';
import { isSecretKey } from '../src/data/secretKeys';
import type { SyncState } from '../src/data/sync';

const BYOK = 'sk-ant-api03-NOLEAKUNIT0123456789abcdef'; // check-secrets: allow
const TOKEN = 'relaytoken_0123456789abcdefghijklmnopqrstuvwxyz'; // check-secrets: allow

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});
jest.mock('expo-image-manipulator', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.2.3', extra: { feedbackUrl: 'https://script.google.com/macros/s/TEST/exec' } } } }));
const mockStore = new Map<string, unknown>();
jest.mock('../src/data/persist', () => ({
  persist: {
    read: async (k: string) => (mockStore.has(k) ? JSON.parse(JSON.stringify(mockStore.get(k))) : null),
    write: async (k: string, v: unknown) => { if (v === null) mockStore.delete(k); else mockStore.set(k, v); },
  },
}));

/** 加密區的替身：記錄寫入內容 */
function fakeVault() {
  const data = new Map<string, unknown>();
  return { data, read: async <T,>(k: string) => (data.has(k) ? (JSON.parse(JSON.stringify(data.get(k))) as T) : null), write: async (k: string, v: unknown) => { data.set(k, v); } };
}

function device(name: string, m: Materialized = emptyMaterialized()) {
  let seq = 0;
  let t = 1_700_000_000_000;
  const clock = new HlcClock(name, undefined, () => (t += 10));
  return {
    m,
    get s(): SyncState { return { entities: m.entities }; },
    run(mu: Mutation | string) {
      if (typeof mu === 'string') throw new Error(mu);
      mu.ops.forEach((d, i) => applyOp(m, { ...d, id: `${name}-${seq + 1}-${i}`, device: name, seq: ++seq, hlc: clock.tick(), author: `member-${name}` } as Op));
    },
  };
}

beforeEach(() => {
  __resetDiag({ now: () => Date.parse('2026-11-26T12:00:00Z') });
  mockStore.clear();
  jest.useRealTimers();
});

describe('診斷日誌', () => {
  it('寫入時就模糊化：名稱換代號、網址只留主機、金鑰與金額遮蔽、UUID 截斷', () => {
    setDiagNameSource(() => [{ name: '黑松沙士', kind: '物品' }]);
    const e = diag('error', 'error', `讀不到 黑松沙士 https://relay.example.com/h/0b9c2f1e-1111-4222-8333-444455556666/ops?token=${TOKEN} ${BYOK} NT$ 99 0b9c2f1e-1111-4222-8333-444455556666`);
    expect(e.msg).toBe('讀不到 物品#1 relay.example.com [已遮蔽:apiKey] [已遮蔽:amount] 0b9c…');
    expect(Object.keys(e).sort()).toEqual(['at', 'cat', 'level', 'msg']);
    expect(e.at).toBe('2026-11-26T12:00:00Z');
  });
  it('訊息最多 500 字', () => {
    expect([...diag('app', 'info', '字'.repeat(900)).msg].length).toBe(500);
  });
  it('錯誤紀錄（console.warn／error、全域錯誤、error boundary）自動進日誌', () => {
    captureError('warn', '小心', new Error('爆了'));
    expect(diagEntries().at(-1)).toMatchObject({ cat: 'error', level: 'warn' });
    expect(diagEntries().at(-1)!.msg).toContain('Error: 爆了');
  });
  it('加密區還沒準備好時放記憶體；接上後合併並寫入 diag.log 與 diag.aliases（只有雜湊與代號）', async () => {
    setDiagNameSource(() => [{ name: '爸爸', kind: '成員' }]);
    diag('nav', 'info', '/household 爸爸');
    const v = fakeVault();
    v.data.set(DIAG_LOG_KEY, [{ at: '2026-11-26T11:00:00Z', level: 'info', cat: 'app', msg: '之前的' }, { at: '2020-01-01T00:00:00Z', level: 'info', cat: 'app', msg: '太舊' }]);
    await attachDiagStorage(v);
    const log = v.data.get(DIAG_LOG_KEY) as Array<{ msg: string }>;
    expect(log.map((e) => e.msg)).toEqual(['之前的', '/household 成員#1']);
    const aliases = JSON.stringify(v.data.get(DIAG_ALIAS_KEY));
    expect(aliases).toContain('成員#1');
    expect(aliases).not.toContain('爸爸');
    expect(isSecretKey(DIAG_LOG_KEY) && isSecretKey(DIAG_ALIAS_KEY)).toBe(true);
  });
  it('寫入合併 2 秒一次；flushDiag 立即寫', async () => {
    jest.useFakeTimers();
    const v = fakeVault();
    await attachDiagStorage(v);
    const writes = jest.spyOn(v, 'write');
    diag('app', 'info', 'a');
    diag('app', 'info', 'b');
    expect(writes).not.toHaveBeenCalled();
    jest.advanceTimersByTime(2000);
    await Promise.resolve();
    expect(writes).toHaveBeenCalledTimes(1);
    diag('app', 'info', 'c');
    await flushDiag();
    expect((v.data.get(DIAG_LOG_KEY) as unknown[]).length).toBe(3);
  });
  it('重開 App 後代號不變（對照表讀回）', async () => {
    const v = fakeVault();
    setDiagNameSource(() => [{ name: '儲藏室', kind: '位置' }, { name: '廚房', kind: '位置' }]);
    await attachDiagStorage(v);
    diag('app', 'info', '廚房');
    await flushDiag();
    __resetDiag({ now: () => Date.parse('2026-11-26T12:00:00Z') });
    setDiagNameSource(() => [{ name: '儲藏室', kind: '位置' }, { name: '廚房', kind: '位置' }]);
    await attachDiagStorage(v);
    expect(diag('app', 'info', '儲藏室 廚房').msg).toBe('位置#2 位置#1');
  });
  it('清除日誌', async () => {
    const v = fakeVault();
    await attachDiagStorage(v);
    diag('app', 'info', 'x');
    await clearDiag();
    expect(diagEntries()).toEqual([]);
    expect(v.data.get(DIAG_LOG_KEY)).toEqual([]);
  });
});

describe('回報內容不外洩（模擬一輪使用）', () => {
  it('建家庭、記帳（含個人帳）、加物品、同步、設定自備金鑰後，回報不含物品名、成員名、金鑰、權杖、金額', async () => {
    const a = device('A');
    a.run(mutations.createHousehold({ name: '甜蜜的家', memberId: 'member-A', displayName: '爸爸', modules: ['inventory', 'ledger'], spaces: ['廚房', '儲藏室'], items: [], devices: { 'dev-A': 'pub' } }));
    a.run(mutations.createConsumable({ name: '黑松沙士', baseUnit: '瓶', conversions: [], safetyStock: 2, trackExpiry: false, defaultLocationId: null, tags: [], initial: { quantity: 1, unit: '瓶', expiryDate: null, locationId: null } }));
    a.run(mutations.addEntry({ type: 'Expense', amount: 320, date: '2026-11-26', category: 'daily', paymentMethod: 'Cash', note: '全聯採買', source: 'Manual', sourceRefId: null }, null));
    const sealed = new Map<string, unknown>();
    a.run(mutations.addEntry({ type: 'Expense', amount: 150, date: '2026-11-26', category: 'dining', paymentMethod: 'Cash', note: '巷口咖啡', source: 'Manual', sourceRefId: null }, 'member-A', (f) => { const id = `sealed-${sealed.size}`; sealed.set(id, f); return id; }));
    const openPersonal = (s: string) => (sealed.get(s) as never) ?? null;
    setDiagNameSource(() => namesFor(a.s, 'member-A', openPersonal, ['阿嬤家']));
    const v = fakeVault();
    await attachDiagStorage(v);

    // 一輪使用中可能出現在日誌的東西
    diag('nav', 'info', '/item/:id');
    diag('sync', 'warn', `同步失敗・中繼・HTTP 401・http://192.168.1.20:8787/households/x/ops?token=${TOKEN}・1.2s`);
    captureError('error', `TypeError: 讀不到 黑松沙士 的庫存（儲藏室），爸爸 在 甜蜜的家 記了 NT$ 320 全聯採買 與 150 元 巷口咖啡，天氣地點 阿嬤家`);
    captureError('warn', `線上模型失敗 Authorization: Bearer ${BYOK} key=${BYOK}`);

    const sections = buildSections({ description: '爸爸 新增 黑松沙士 後，記帳 NT$ 320 就閃退', steps: '打開 甜蜜的家 → 儲藏室', includeLogs: true, screen: '/item/0b9c2f1e-1111-4222-8333-444455556666' });
    const text = `${finalTitle('爸爸 閃退')}\n${finalText(sections, [])}`;
    const stored = JSON.stringify([...v.data.values()]);
    for (const out of [text, stored]) {
      for (const bad of ['黑松沙士', '爸爸', '甜蜜的家', '儲藏室', '全聯採買', '巷口咖啡', '阿嬤家', BYOK, TOKEN, 'NT$ 320', '150 元', '192.168.1.20', '/households/x/ops', '0b9c2f1e-1111']) {
        expect(out).not.toContain(bad);
      }
    }
    expect(text).toContain('物品#1');
    expect(text).toContain('成員#1');
    expect(text).toContain('家用網路');
  });
});

describe('送出到 Apps Script', () => {
  const okFetch = (issue: number) => jest.fn(async () => ({ json: async () => ({ ok: true, issue }) })) as unknown as typeof fetch;
  it('送出 text/plain JSON、client 是雜湊、記進我的回報與限流', async () => {
    const f = okFetch(42);
    const r = await submitFeedback({ title: '[回報] x', body: '## 發生什麼事\nx' }, { fetch: f, now: Date.parse('2026-11-26T12:00:00Z') });
    expect(r).toEqual({ ok: true, issue: 42 });
    const [url, init] = (f as unknown as jest.Mock).mock.calls[0];
    expect(url).toBe('https://script.google.com/macros/s/TEST/exec');
    expect(init.headers['Content-Type']).toMatch(/^text\/plain/);
    const body = JSON.parse(init.body);
    expect(body.client).toMatch(/^[0-9a-f]{64}$/);
    expect(body.appVersion).toBe('1.2.3');
    expect(mockStore.get(FEEDBACK_MINE_KEY)).toEqual([{ issue: 42, at: '2026-11-26T12:00:00.000Z', title: '[回報] x' }]);
    expect(mockStore.get(FEEDBACK_SENT_KEY)).toHaveLength(1);
  });
  it('24 小時內第 6 次在本機就擋下', async () => {
    const now = Date.parse('2026-11-26T12:00:00Z');
    mockStore.set(FEEDBACK_SENT_KEY, [1, 2, 3, 4, 5].map((h) => now - h * 3600_000));
    const f = okFetch(1);
    const r = await submitFeedback({ title: 't', body: 'b' }, { fetch: f, now });
    expect(r.ok).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });
  it('服務回傳錯誤或連不上：提示改用分享', async () => {
    const bad = jest.fn(async () => ({ json: async () => ({ ok: false, error: '今天的回報已達上限，請明天再試' }) })) as unknown as typeof fetch;
    expect(await submitFeedback({ title: 't', body: 'b' }, { fetch: bad })).toEqual({ ok: false, error: '今天的回報已達上限，請明天再試' });
    const down = jest.fn(async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    expect(await submitFeedback({ title: 't', body: 'b' }, { fetch: down })).toEqual({ ok: false, error: '連不上回報服務，請改用分享或複製' });
    expect(mockStore.get(FEEDBACK_MINE_KEY)).toBeUndefined();
  });
});
