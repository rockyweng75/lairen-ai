import { describe, expect, it } from 'vitest';
import { buildOnlineRequest, onlineErrorMessage, readOnlineResponse, validateOnlineConfig } from '../src/ai/online';
import { parsePhotoJson } from '../src/ai/vision';

const img = { mimeType: 'image/jpeg', base64: 'AAAA' };
describe('線上模型', () => {
  it('Gemini：金鑰放在標頭、圖片在前、要求 JSON', () => {
    const r = buildOnlineRequest({ provider: 'gemini', apiKey: ' k ', model: 'gemini-3.8-flash' }, { system: 's', text: 't', image: img, json: true });
    expect(r.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
    expect(r.headers['x-goog-api-key']).toBe('k');
    const b = JSON.parse(r.body);
    expect(b.contents[0].parts[0]).toEqual({ inline_data: { mime_type: 'image/jpeg', data: 'AAAA' } });
    expect(b.generationConfig.responseMimeType).toBe('application/json');
    expect(r.url).not.toContain('k');
  });
  it('Claude：版本標頭與瀏覽器直連標頭', () => {
    const r = buildOnlineRequest({ provider: 'claude', apiKey: 'k', model: 'claude-haiku-5-5' }, { system: 's', text: 't' });
    expect(r.url).toBe('https://api.anthropic.com/v1/messages');
    expect(r.headers).toMatchObject({ 'x-api-key': 'k', 'anthropic-version': '2023-06-01' });
    expect(JSON.parse(r.body)).toMatchObject({ model: 'claude-haiku-5-5', system: 's', messages: [{ role: 'user', content: [{ type: 'text', text: 't' }] }] });
  });
  it('OpenAI 與相容服務：Chat Completions；本機服務可不填金鑰', () => {
    const o = buildOnlineRequest({ provider: 'openai', apiKey: 'k', model: 'm' }, { system: 's', text: 't', image: img });
    expect(o.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(JSON.parse(o.body).messages[1].content[1].image_url.url).toBe('data:image/jpeg;base64,AAAA');
    const c = buildOnlineRequest({ provider: 'compatible', apiKey: '', model: 'qwen', baseUrl: 'http://192.168.1.5:1234/v1/' }, { system: 's', text: 't' });
    expect(c.url).toBe('http://192.168.1.5:1234/v1/chat/completions');
    expect(c.headers.Authorization).toBeUndefined();
    expect(validateOnlineConfig({ provider: 'compatible', apiKey: '', model: 'qwen', baseUrl: 'ftp://x' })).toBe('網址需以 http:// 或 https:// 開頭');
    expect(validateOnlineConfig({ provider: 'gemini', apiKey: '', model: 'x' })).toBe('請輸入 API 金鑰');
  });
  it('讀回應與錯誤訊息', () => {
    expect(readOnlineResponse('gemini', { candidates: [{ content: { parts: [{ text: 'a' }, { text: 'b' }] } }] })).toBe('ab');
    expect(readOnlineResponse('claude', { content: [{ type: 'text', text: 'x' }] })).toBe('x');
    expect(readOnlineResponse('openai', { choices: [{ message: { content: 'y' } }] })).toBe('y');
    expect(onlineErrorMessage(401, 'gemini')).toContain('拒絕了金鑰');
    expect(onlineErrorMessage(429, 'openai')).toContain('額度');
  });
});

describe('照片辨識', () => {
  it('收據：品項、總額、日期', () => {
    const r = parsePhotoJson('```json\n{"kind":"receipt","store":"全聯","date":"2026-11-15","total":"1,288","items":[{"name":"洗衣精","quantity":1,"unit":"瓶","amount":199},{"name":"","amount":5}],"expiryDate":null,"product":null}\n```');
    expect(r).toMatchObject({ ok: true, result: { kind: 'receipt', store: '全聯', total: 1288, items: [{ name: '洗衣精', amount: 199 }] } });
  });
  it('效期：沒有日期就失敗；不合法的 kind 失敗', () => {
    expect(parsePhotoJson('{"kind":"expiry","expiryDate":"2027-03-31","product":"鮮奶"}')).toMatchObject({ ok: true, result: { expiryDate: '2027-03-31', product: '鮮奶' } });
    expect(parsePhotoJson('{"kind":"expiry","expiryDate":"明年"}')).toEqual({ ok: false, reason: '沒有讀到有效期限' });
    expect(parsePhotoJson('{"kind":"cat"}')).toMatchObject({ ok: false });
  });
});
