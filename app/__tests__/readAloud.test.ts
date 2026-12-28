/** ＃291 看與聽（App 端）：辨識太少請重拍、照片刪除、沒有中文語音、長文切段、助手回覆與引擎 */
import { emptyMaterialized, ruleParse, DEFAULT_PERSONA } from '@home/shared';
import { Platform } from 'react-native';

const mockOcr = { text: null as string | null, calls: 0 };
jest.mock('../src/data/deviceOcr', () => ({ recognizeText: async () => { mockOcr.calls += 1; return mockOcr.text; } }));
const mockDeleted: string[] = [];
jest.mock('expo-file-system', () => ({
  File: class { uri: string; exists = true; constructor(u: string) { this.uri = u; } delete() { mockDeleted.push(this.uri); } },
}));
const mockSpeech = { voices: [] as Array<{ language: string }>, spoken: [] as Array<{ text: string; rate?: number }> };
jest.mock('expo-speech', () => ({
  maxSpeechInputLength: 4000,
  speak: (text: string, o: { rate?: number }) => { mockSpeech.spoken.push({ text, rate: o.rate }); },
  stop: async () => undefined,
  getAvailableVoicesAsync: async () => mockSpeech.voices,
}));

import { respond, understand, type LocalModel } from '../src/data/assistant';
import { decorateReply } from '../src/data/persona';
import { hasChineseVoice, readPhoto, speakParas, speechChunks } from '../src/data/readAloud';

const today = '2026-12-28';
const s = { entities: emptyMaterialized().entities };
const setOS = (os: string) => Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });

beforeEach(() => { setOS('android'); mockOcr.text = null; mockOcr.calls = 0; mockDeleted.length = 0; mockSpeech.voices = []; mockSpeech.spoken = []; });

describe('＃291 念給我聽：辨識', () => {
  it('整理成段落，辨識完刪掉照片', async () => {
    mockOcr.text = '用法：每日三次\n飯後 1 顆。\n4710088123456\n調劑日期 115.12.01';
    expect(await readPhoto('file:///cache/a.jpg')).toEqual({ ok: true, paras: ['用法：每日三次飯後 1 顆。', '調劑日期 115 年 12 月 1 日'] });
    expect(mockDeleted).toEqual(['file:///cache/a.jpg']);
  });
  it('字太少或辨識不出來：請重拍，照片一樣刪掉', async () => {
    mockOcr.text = '||| 早';
    expect(await readPhoto('file:///cache/b.jpg')).toEqual({ ok: false, reason: 'unclear' });
    mockOcr.text = null;
    expect(await readPhoto('file:///cache/c.jpg')).toEqual({ ok: false, reason: 'unclear' });
    expect(mockDeleted).toEqual(['file:///cache/b.jpg', 'file:///cache/c.jpg']);
  });
  it('放大鏡停住的畫面不刪（由畫面自己刪）', async () => {
    mockOcr.text = '繳費期限 2026-12-31';
    await readPhoto('file:///cache/d.jpg', { keep: true });
    expect(mockDeleted).toEqual([]);
  });
  it('網頁、iPhone 不支援，不辨識', async () => {
    setOS('web');
    expect(await readPhoto('blob:x')).toEqual({ ok: false, reason: 'unsupported' });
    expect(mockOcr.calls).toBe(0);
  });
});

describe('＃291 念給我聽：語音', () => {
  it('沒有中文語音時提示；讀不到語音清單不提示', async () => {
    expect(await hasChineseVoice()).toBeNull();
    mockSpeech.voices = [{ language: 'en-US' }];
    expect(await hasChineseVoice()).toBe(false);
    mockSpeech.voices = [{ language: 'en-US' }, { language: 'zh-TW' }];
    expect(await hasChineseVoice()).toBe(true);
    mockSpeech.voices = [{ language: 'cmn-Hant-TW' }];
    expect(await hasChineseVoice()).toBe(true);
  });
  it('念慢一點用較慢速度', () => {
    speakParas(['第一段。', '第二段。']);
    speakParas(['第一段。'], true);
    expect(mockSpeech.spoken).toEqual([{ text: '第一段。\n第二段。', rate: 0.95 }, { text: '第一段。', rate: 0.75 }]);
  });
  it('長文切成念得了的段', () => {
    expect(speechChunks(['一二三', '四五', '六七八九十'], 6)).toEqual(['一二三\n四五', '六七八九十']);
    expect(speechChunks(['一二三四五六七'], 3)).toEqual(['一二三', '四五六', '七']);
  });
});

describe('＃291 助手', () => {
  it('念給我聽：回覆附念給我聽卡（不寫入、不出確認卡）', () => {
    const r = respond(s, ruleParse('幫我念這張', { today }), today);
    expect(r).toMatchObject({ text: '拍一張要念的東西，我念給你聽：', readAloud: true });
    expect(r.card).toBeUndefined();
  });
  it('放大鏡：直接開畫面', () => {
    expect(respond(s, ruleParse('字太小看不到', { today }), today)).toMatchObject({ navigate: '/magnifier' });
  });
  it('一律用內建規則：不呼叫本機或線上模型', async () => {
    const local: LocalModel = { available: jest.fn(async () => true), generate: jest.fn(async () => ({ text: '{"intent":"unknown"}', error: null })) };
    const online = { config: { provider: 'gemini', model: 'x', key: 'k', on: true } as never, call: jest.fn(async () => '{"intent":"unknown"}') };
    expect(await understand('這封信在說什麼', s, today, 'auto', local, 8000, online)).toMatchObject({ engine: 'rules', intent: { intent: 'read_aloud' } });
    expect(await understand('看不清楚這張', s, today, 'auto', local, 8000, online)).toMatchObject({ engine: 'rules', intent: { intent: 'navigate', target: 'magnifier' } });
    expect(local.generate).not.toHaveBeenCalled();
    expect(online.call).not.toHaveBeenCalled();
  });
  it('不用管家口吻', () => {
    expect(decorateReply(DEFAULT_PERSONA, ruleParse('念給我聽', { today }), { text: '拍一張要念的東西，我念給你聽：' }, null, 0)).toEqual({ text: '拍一張要念的東西，我念給你聽：', line: null });
  });
});
