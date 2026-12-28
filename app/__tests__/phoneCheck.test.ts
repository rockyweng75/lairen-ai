/** #289 手機設定小幫手（App 端）：助手回覆、引擎、語氣、原生動作、復原、權限、正常值 */
import { DEFAULT_PERSONA, emptyMaterialized, ruleParse, type PhoneState } from '@home/shared';

const mockStore = new Map<string, unknown>();
jest.mock('../src/data/persist', () => ({
  persist: {
    read: async (k: string) => (mockStore.has(k) ? JSON.parse(JSON.stringify(mockStore.get(k))) : null),
    write: async (k: string, v: unknown) => { if (v === null) mockStore.delete(k); else mockStore.set(k, v); },
  },
}));
const mockCalls: Array<[string, ...unknown[]]> = [];
const mockNative = { fail: new Set<string>() };
jest.mock('../modules/expo-phone-settings/src', () => ({
  phoneSettingsNative: {
    getState: async () => ({ ringVolume: 0, canWriteSettings: false, canDnd: true }),
    setVolume: async (...a: unknown[]) => { mockCalls.push(['setVolume', ...a]); return !mockNative.fail.has('setVolume'); },
    setDnd: async (...a: unknown[]) => { mockCalls.push(['setDnd', ...a]); return !mockNative.fail.has('setDnd'); },
    setBrightness: async (...a: unknown[]) => { mockCalls.push(['setBrightness', ...a]); return !mockNative.fail.has('setBrightness'); },
    setAutoRotate: async (...a: unknown[]) => { mockCalls.push(['setAutoRotate', ...a]); return true; },
    setTorch: async (...a: unknown[]) => { mockCalls.push(['setTorch', ...a]); return true; },
    showInputPicker: async () => { mockCalls.push(['showInputPicker']); return true; },
    openPanel: (k: string) => { mockCalls.push(['openPanel', k]); return true; },
  },
}));

import { respond, understand, type LocalModel } from '../src/data/assistant';
import { decorateReply } from '../src/data/persona';
import { applyPhoneFixes, loadDeclined, loadPhoneNormal, openPhonePanel, PHONE_NORMAL_KEY, savePhoneNormal, settlePermission } from '../src/data/phoneSettings';
import { normalLines } from '../src/features/PhoneSettingsSection';

const today = '2026-12-28';
const s = { entities: emptyMaterialized().entities };

beforeEach(() => { mockStore.clear(); mockCalls.length = 0; mockNative.fail.clear(); });

describe('#289 助手回覆', () => {
  it('依症狀回覆並附健檢卡（不寫入、不產生確認卡）', () => {
    const r = respond(s, ruleParse('手機怎麼都沒聲音', { today }), today);
    expect(r).toMatchObject({ text: '幫你檢查跟聲音有關的設定：', phoneCheck: { scope: 'sound' } });
    expect(r.card).toBeUndefined();
    expect(respond(s, ruleParse('手機怪怪的', { today }), today)).toMatchObject({ text: '幫你檢查手機的設定：', phoneCheck: { scope: 'all' } });
  });
  it('一律用內建規則：不呼叫本機模型或線上模型', async () => {
    const local: LocalModel = { available: jest.fn(async () => true), generate: jest.fn(async () => ({ text: '{"intent":"unknown"}', error: null })) };
    const online = { config: { provider: 'gemini', model: 'x', key: 'k', on: true } as never, call: jest.fn(async () => '{"intent":"unknown"}') };
    const u = await understand('為什麼手機沒有聲音', s, today, 'auto', local, 8000, online);
    expect(u).toMatchObject({ engine: 'rules', intent: { intent: 'phone_check', phoneScope: 'sound' } });
    expect(local.generate).not.toHaveBeenCalled();
    expect(online.call).not.toHaveBeenCalled();
  });
  it('不用管家口吻', () => {
    const intent = ruleParse('螢幕好暗', { today });
    expect(decorateReply(DEFAULT_PERSONA, intent, { text: '幫你檢查跟螢幕有關的設定：' }, null, 0)).toEqual({ text: '幫你檢查跟螢幕有關的設定：', line: null });
  });
});

describe('#289 直接調與復原', () => {
  const before: PhoneState = { ringVolume: 0, mediaVolume: 0.5, ringerMode: 'silent', dnd: true, brightness: 0.05, autoBrightness: false, torch: true };
  it('依序執行，提示列用完成式，復原退回調整前的值', async () => {
    const r = await applyPhoneFixes([{ type: 'volume', ring: 0.7, media: 0.5, ringerMode: 'normal', to: 0.7 }, { type: 'dnd', on: false }, { type: 'brightness', value: 'auto' }], before);
    expect(mockCalls).toEqual([['setVolume', 0.7, 0.5, 'normal'], ['setDnd', false], ['setBrightness', 0, true]]);
    expect(r.toast).toBe('已調回音量 70%、關掉勿擾、調回自動亮度');
    expect(r.undo).toEqual([{ type: 'volume', ring: 0, media: 0.5, ringerMode: 'silent', to: 0 }, { type: 'dnd', on: true }, { type: 'brightness', value: 0.05 }]);
  });
  it('失敗的動作不算進提示列與復原', async () => {
    mockNative.fail.add('setDnd');
    const r = await applyPhoneFixes([{ type: 'dnd', on: false }, { type: 'torch', on: false }], before);
    expect(r.toast).toBe('已關掉手電筒');
    expect(r.undo).toEqual([{ type: 'torch', on: true }]);
  });
  it('輸入法只跳出選單，沒有提示列也沒有復原', async () => {
    const r = await applyPhoneFixes([{ type: 'keyboard' }], before);
    expect(mockCalls).toEqual([['showInputPicker']]);
    expect(r).toEqual({ done: [{ type: 'keyboard' }], undo: [], toast: '' });
  });
  it('開系統設定頁', () => {
    expect(openPhonePanel('internet')).toBe(true);
    expect(mockCalls).toEqual([['openPanel', 'internet']]);
  });
});

describe('#289 權限與正常值（只存在這台裝置）', () => {
  it('權限頁回來沒打開：記下已拒絕，之後改引導；打開了就清掉', async () => {
    expect(await settlePermission('writeSettings', { canWriteSettings: false })).toBe(false);
    expect([...(await loadDeclined())]).toEqual(['writeSettings']);
    expect(await settlePermission('writeSettings', { canWriteSettings: true })).toBe(true);
    expect([...(await loadDeclined())]).toEqual([]);
  });
  it('正常值：沒設定用預設；存檔前驗證；可以清除', async () => {
    expect(await loadPhoneNormal()).toEqual({ ringVolume: 0.7, mediaVolume: 0.7, brightness: 'auto', autoRotate: false, fontScale: null });
    await savePhoneNormal({ ringVolume: 0.9, mediaVolume: 0.01, brightness: 0.5, autoRotate: true, fontScale: 1.3 });
    expect(mockStore.get(PHONE_NORMAL_KEY)).toEqual({ ringVolume: 0.9, mediaVolume: 0.3, brightness: 0.5, autoRotate: true, fontScale: 1.3 });
    expect(normalLines(await loadPhoneNormal()).map((l) => l.value)).toEqual(['鈴聲 90%・媒體 30%', '50%', '130%', '平常開著']);
    await savePhoneNormal(null);
    expect(mockStore.has(PHONE_NORMAL_KEY)).toBe(false);
    expect(normalLines(await loadPhoneNormal())[2].value).toBe('不檢查（記下現在的設定後才查）');
  });
});
