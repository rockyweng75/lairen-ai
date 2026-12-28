/** ＃292 可疑權限健檢（App 端）：沒有模組時、讀狀態、「我認得」只存裝置、助手回覆與引擎 */
import { DEFAULT_PERSONA, emptyMaterialized, ruleParse } from '@home/shared';
import { Linking, Platform } from 'react-native';

const mockStore = new Map<string, unknown>();
jest.mock('../src/data/persist', () => ({
  persist: {
    read: async (k: string) => (mockStore.has(k) ? JSON.parse(JSON.stringify(mockStore.get(k))) : null),
    write: async (k: string, v: unknown) => { if (v === null) mockStore.delete(k); else mockStore.set(k, v); },
  },
}));
const mockOpened: string[] = [];
const mockNative = { present: true };
jest.mock('../modules/expo-phone-settings/src', () => ({
  get phoneSettingsNative() {
    return mockNative.present ? {
      getSecurityState: async () => ({ accessibility: [{ pkg: 'com.evil.video', label: 'AI 影片', installer: null, system: false, cert: 'ab'.repeat(16) }], adb: false }),
      openAppInfo: (p: string) => { mockOpened.push(`app:${p}`); return true; },
      openPanel: (k: string) => { mockOpened.push(`panel:${k}`); return true; },
    } : null;
  },
}));

import { respond, understand, type LocalModel } from '../src/data/assistant';
import { decorateReply } from '../src/data/persona';
import { isLatestCard } from '../src/features/ChatMessageView';
import { call165, loadKnown, markKnown, openAppInfo, openSecurityPanel, readSecurityState, SECURITY_KNOWN_KEY, securitySupported, unmarkKnown } from '../src/data/phoneSecurity';

const today = '2026-12-28';
const s = { entities: emptyMaterialized().entities };
const setOS = (os: string) => Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });

beforeEach(() => { setOS('android'); mockNative.present = true; mockStore.clear(); mockOpened.length = 0; });

describe('＃292 讀狀態', () => {
  it('Android 有模組才支援；網頁、iPhone、舊版 APK 不支援', async () => {
    expect(securitySupported()).toBe(true);
    expect((await readSecurityState())?.accessibility?.[0].pkg).toBe('com.evil.video');
    setOS('web');
    expect(securitySupported()).toBe(false);
    expect(await readSecurityState()).toBeNull();
    setOS('android');
    mockNative.present = false;
    expect(securitySupported()).toBe(false);
    expect(openAppInfo('a.b')).toBe(false);
  });
  it('開應用程式資訊、系統設定頁、165 撥號畫面', async () => {
    expect(openAppInfo('com.evil.video')).toBe(true);
    expect(openSecurityPanel('developer')).toBe(true);
    expect(mockOpened).toEqual(['app:com.evil.video', 'panel:developer']);
    const spy = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
    await call165();
    expect(spy).toHaveBeenCalledWith('tel:165');
  });
});

describe('＃292 我認得（只存這台裝置）', () => {
  it('加入、取消；清單空了就刪掉', async () => {
    const app = { pkg: 'com.tool.reader', label: '閱讀助手', installer: 'com.android.vending', system: false, cert: 'CD'.repeat(16) };
    expect(await markKnown(app)).toEqual([{ pkg: 'com.tool.reader', cert: 'CD'.repeat(16), label: '閱讀助手' }]);
    expect(await loadKnown()).toEqual([{ pkg: 'com.tool.reader', cert: 'cd'.repeat(16), label: '閱讀助手' }]);
    expect(await unmarkKnown('com.tool.reader')).toEqual([]);
    expect(mockStore.has(SECURITY_KNOWN_KEY)).toBe(false);
  });
  it('壞資料丟掉', async () => {
    mockStore.set(SECURITY_KNOWN_KEY, [{ pkg: 'ok.pkg' }, { nope: 1 }, 'x']);
    expect(await loadKnown()).toEqual([{ pkg: 'ok.pkg', cert: null, label: 'ok.pkg' }]);
  });
});

describe('＃292 助手', () => {
  it('回覆附健檢卡（不寫入、不出確認卡）', () => {
    const r = respond(s, ruleParse('我的手機有沒有被監控', { today }), today);
    expect(r).toMatchObject({ text: '幫你檢查有沒有 App 拿了危險的權限：', securityCheck: true });
    expect(r.card).toBeUndefined();
    expect(respond(s, ruleParse('手機怪怪的', { today }), today).securityCheck).toBeUndefined();
  });
  it('一律用內建規則：不呼叫本機或線上模型', async () => {
    const local: LocalModel = { available: jest.fn(async () => true), generate: jest.fn(async () => ({ text: '{"intent":"unknown"}', error: null })) };
    const online = { config: { provider: 'gemini', model: 'x', key: 'k', on: true } as never, call: jest.fn(async () => '{"intent":"unknown"}') };
    expect(await understand('手機是不是中毒了', s, today, 'auto', local, 8000, online)).toMatchObject({ engine: 'rules', intent: { intent: 'phone_security' } });
    expect(local.generate).not.toHaveBeenCalled();
    expect(online.call).not.toHaveBeenCalled();
  });
  it('不用管家口吻', () => {
    expect(decorateReply(DEFAULT_PERSONA, ruleParse('有沒有木馬', { today }), { text: '幫你檢查有沒有 App 拿了危險的權限：' }, null, 0)).toEqual({ text: '幫你檢查有沒有 App 拿了危險的權限：', line: null });
  });
});

describe('對話紀錄裡的健檢卡', () => {
  it('只有最新那一則顯示（舊的不再讀手機狀態）', () => {
    const m = (id: string, extra: object = {}) => ({ id, role: 'assistant' as const, text: '', at: '', ...extra });
    const msgs = [m('a', { securityCheck: true }), m('b', { phoneCheck: { scope: 'all' as const } }), m('c', { securityCheck: true }), m('d')];
    expect(isLatestCard(msgs, msgs[0], 'securityCheck')).toBe(false);
    expect(isLatestCard(msgs, msgs[2], 'securityCheck')).toBe(true);
    expect(isLatestCard(msgs, msgs[1], 'phoneCheck')).toBe(true);
    expect(isLatestCard(msgs, msgs[3], 'readAloud')).toBe(false);
  });
});

