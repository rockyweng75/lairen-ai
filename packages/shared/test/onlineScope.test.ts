import { describe, expect, it } from 'vitest';
import { scrubOnlineRequest, secretStrings, SCRUB_MARK } from '../src/ai/onlineScope';

const system = '你是助手。\n家裡登記的物品：衛生紙、電鑽組、露營帳篷。item 或 asset 盡量用這些名稱。';

describe('線上模型送出前過濾（§8，#112）', () => {
  it('家人分享的金鑰、自備金鑰出現在使用者的話或附加內容都遮掉', () => {
    const r = scrubOnlineRequest({ system: `${system}\nTDX-SHARED-SECRET-123`, text: '我的金鑰是 AIzaFAMILYSHAREDKEY0001 幫我記' }, { secrets: ['AIzaFAMILYSHAREDKEY0001', 'TDX-SHARED-SECRET-123'], circle: [] });
    expect(r.req.text).toBe(`我的金鑰是 ${SCRUB_MARK.secret} 幫我記`);
    expect(r.req.system).not.toContain('TDX-SHARED-SECRET-123');
    expect(r.removed).toEqual(['secret']);
  });
  it('親友圈資料從附加內容移除；自家同名或包含它的物品保留；使用者自己的話照送', () => {
    const r = scrubOnlineRequest({ system: `${system}\n王家的高壓清洗機`, text: '跟王家借的高壓清洗機' }, { secrets: [], circle: ['王家', '高壓清洗機', '電鑽', '露營帳篷'], allow: ['衛生紙', '電鑽組', '露營帳篷'] });
    expect(r.req.system).toContain('電鑽組');
    expect(r.req.system).toContain('露營帳篷');
    expect(r.req.system).not.toContain('王家');
    expect(r.req.system).not.toContain('高壓清洗機');
    expect(r.req.text).toBe('跟王家借的高壓清洗機');
    expect(r.removed).toEqual(['circle']);
  });
  it('目前位置：座標一律遮、鄉鎮區從附加內容移除；一般數字不受影響', () => {
    const r = scrubOnlineRequest({ system: `${system}\n目前位置 25.033, 121.565（臺北市大安區）`, text: '我在 25.0330,121.5650 附近，買了 3.5 公斤米 2026.12.01' }, { secrets: [], circle: [], coords: [{ lat: 25.033, lon: 121.565 }], places: ['臺北市大安區'] });
    expect(r.req.system).not.toMatch(/25\.033|121\.565|大安區/);
    expect(r.req.text).toBe(`我在 ${SCRUB_MARK.location} 附近，買了 3.5 公斤米 2026.12.01`);
    expect(r.removed).toEqual(['location']);
  });
  it('什麼都沒有時原樣送出', () => {
    const req = { system, text: '衛生紙剩兩包', json: true, maxTokens: 256 };
    expect(scrubOnlineRequest(req, { secrets: ['short'], circle: ['x'] })).toEqual({ req, removed: [] });
  });
  it('secretStrings 只收機密欄位（不收模型名稱、網址）', () => {
    const v = { provider: 'gemini', model: 'gemini-2.5-flash-lite', apiKey: 'AIzaOWNKEY12345678', baseUrl: 'https://example.com/v1', tdx: { clientId: 'client-id-0001', clientSecret: 'tdx-secret-0001' }, ring: { epoch: 1, keys: { 1: 'CIRCLE-KEY-AAAA' } } };
    expect(secretStrings(v).sort()).toEqual(['AIzaOWNKEY12345678', 'CIRCLE-KEY-AAAA', 'client-id-0001', 'tdx-secret-0001'].sort());
  });
});
