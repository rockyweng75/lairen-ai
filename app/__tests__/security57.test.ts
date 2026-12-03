import { LOCKED, needsUnlock, onBackground, onForeground, type LockState } from '../src/data/appLock';
import { captureError, clearErrorLog, errorLog, errorReportPreview, ERROR_LOG_LIMIT, installLogGuards } from '../src/data/errorLog';
import { callOnline, keyHostFor, keyStillBound } from '../src/data/onlineModel';
import { normalizeMeta } from '../src/data/vaultCore';
import { levelProblem } from '../src/data/secrets';

const BYOK = 'sk-ant-api03-SUPERSECRET0123456789'; // check-secrets: allow

describe('App 鎖判斷', () => {
  const app = { mode: 'app' as const, timeoutMin: 5 as const };
  const sensitive = { mode: 'sensitive' as const, timeoutMin: 1 as const };
  it('沒開 App 鎖不鎖；開 App 時模式一開始就要解鎖；只在敏感畫面模式只鎖敏感畫面', () => {
    expect(needsUnlock(null, LOCKED, 0, 'app')).toBe(false);
    expect(needsUnlock(null, LOCKED, 0, 'sensitive')).toBe(false);
    expect(needsUnlock(app, LOCKED, 0, 'app')).toBe(true);
    expect(needsUnlock(sensitive, LOCKED, 0, 'app')).toBe(false);
    expect(needsUnlock(sensitive, LOCKED, 0, 'sensitive')).toBe(true);
    expect(needsUnlock(app, { unlockedAt: 1, backgroundAt: null }, 10, 'sensitive')).toBe(false);
  });
  it('背景超過逾時回前景重新上鎖；沒超過沿用', () => {
    let s: LockState = { unlockedAt: 0, backgroundAt: null };
    s = onBackground(s, 1_000);
    expect(onBackground(s, 5_000).backgroundAt).toBe(1_000);
    expect(onForeground(app, s, 1_000 + 5 * 60_000)).toEqual({ unlockedAt: 0, backgroundAt: null });
    expect(onForeground(app, s, 1_000 + 5 * 60_000 + 1)).toEqual(LOCKED);
    expect(needsUnlock(app, s, 1_000 + 5 * 60_000 + 1, 'app')).toBe(true);
    expect(onForeground(sensitive, s, 1_000 + 61_000)).toEqual(LOCKED);
    expect(onForeground(null, s, 10 ** 9)).toEqual({ unlockedAt: 0, backgroundAt: null });
  });
  it('設定存在 vault.meta：不合法的值退回預設，沒有就是關閉', () => {
    expect(normalizeMeta({ level: 'enhanced', appLock: { mode: 'x', timeoutMin: 99 } }).appLock).toEqual({ mode: 'app', timeoutMin: 5 });
    expect(normalizeMeta({ appLock: { mode: 'sensitive', timeoutMin: 15 } }).appLock).toEqual({ mode: 'sensitive', timeoutMin: 15 });
    expect(normalizeMeta({}).appLock).toBeUndefined();
    expect(normalizeMeta({ pendingLevel: 'enhanced', hasDek: true })).toMatchObject({ pendingLevel: 'enhanced', hasDek: true });
    expect(normalizeMeta({ pendingLevel: 'nope' }).pendingLevel).toBeUndefined();
  });
  it('加強等級：只限手機、需要生物辨識；網頁版只能標準', () => {
    expect(levelProblem('enhanced', { platform: 'native', sync: null, biometric: true })).toBeNull();
    expect(levelProblem('enhanced', { platform: 'native', sync: null, biometric: false })).toMatch('指紋或臉部');
    expect(levelProblem('enhanced', { platform: 'web', sync: null })).toMatch('網頁版');
    expect(levelProblem('highest', { platform: 'native', sync: null, identity: { supported: false, strongBox: false, reason: '需要 Android 12 以上' } })).toBe('需要 Android 12 以上');
  });
});

describe('錯誤紀錄與 console 遮罩', () => {
  beforeEach(() => clearErrorLog());
  it('每一筆都先遮蔽，最多 50 筆，預覽不含金鑰', () => {
    captureError('error', new Error(`金鑰 ${BYOK} 無效`), { token: 'abcdefghijklmn' });
    captureError('warn', '寄到 rocky@example.com，發票 AB12345678，NT$ 1,280');
    const text = errorReportPreview();
    expect(text).not.toContain(BYOK);
    expect(text).not.toContain('abcdefghijklmn');
    expect(text).not.toContain('rocky@example.com');
    expect(text).not.toContain('AB12345678');
    expect(text).not.toContain('1,280');
    for (let i = 0; i < ERROR_LOG_LIMIT + 5; i++) captureError('error', `e${i}`);
    expect(errorLog()).toHaveLength(ERROR_LOG_LIMIT);
    expect(errorLog().at(-1)!.text).toBe(`e${ERROR_LOG_LIMIT + 4}`);
  });
  it('正式版：log／info／debug 不輸出；warn／error 遮蔽後才輸出；全域錯誤也記下', () => {
    const out: string[] = [];
    const target = { log: (...a: unknown[]) => out.push(`log ${a.join(' ')}`), info: (...a: unknown[]) => out.push(`info ${a.join(' ')}`), debug: (...a: unknown[]) => out.push(`debug ${a.join(' ')}`), warn: (...a: unknown[]) => out.push(`warn ${a.join(' ')}`), error: (...a: unknown[]) => out.push(`error ${a.join(' ')}`) } as unknown as Console;
    let handler: ((e: unknown) => void) | null = null;
    const g = { ErrorUtils: { getGlobalHandler: () => () => undefined, setGlobalHandler: (h: (e: unknown) => void) => { handler = h; } } } as unknown as typeof globalThis;
    installLogGuards({ production: true, target, global: g });
    target.log(`debug ${BYOK}`);
    target.info('x');
    target.debug('y');
    target.warn(`Bearer ${BYOK}`);
    target.error(new Error(`fail key=${BYOK}`));
    handler!(new Error(`crash ${BYOK}`));
    expect(out.join('\n')).not.toContain(BYOK);
    expect(out.filter((l) => /^(log|info|debug) /.test(l))).toEqual([]);
    expect(out).toHaveLength(2);
    expect(errorLog().map((e) => e.text).join()).toContain('crash [已遮蔽:apiKey]');
  });
});

describe('自備金鑰主機白名單', () => {
  it('內建服務綁固定主機；相容服務綁使用者填的網址；換服務或網址就要重新輸入', () => {
    expect(keyHostFor({ provider: 'claude', baseUrl: 'https://evil.test' })).toBe('https://api.anthropic.com');
    expect(keyHostFor({ provider: 'compatible', baseUrl: 'https://openrouter.ai/api/v1' })).toBe('https://openrouter.ai');
    expect(keyStillBound({ provider: 'compatible', baseUrl: 'https://openrouter.ai/api/v1' }, { provider: 'compatible', baseUrl: 'https://openrouter.ai/api/v2' })).toBe(true);
    expect(keyStillBound({ provider: 'compatible', baseUrl: 'https://openrouter.ai/api/v1' }, { provider: 'compatible', baseUrl: 'https://openrouter.ai.evil.com/v1' })).toBe(false);
    expect(keyStillBound({ provider: 'gemini', baseUrl: '' }, { provider: 'openai', baseUrl: '' })).toBe(false);
  });
  it('送出前檢查：網址不是綁定的主機就不送，也不呼叫 fetch', async () => {
    const f = jest.fn();
    await expect(callOnline({ provider: 'compatible', apiKey: BYOK, model: 'm', baseUrl: 'https://evil.test/v1', boundHost: 'https://openrouter.ai' }, { system: 's', text: 't' }, 1000, f as unknown as typeof fetch)).rejects.toThrow('金鑰只會送到當初設定的服務網址');
    await expect(callOnline({ provider: 'compatible', apiKey: BYOK, model: 'm', baseUrl: 'http://example.com/v1' }, { system: 's', text: 't' }, 1000, f as unknown as typeof fetch)).rejects.toThrow('http:// 只能用在家裡的網路');
    expect(f).not.toHaveBeenCalled();
  });
  it('綁定的主機才送；失敗訊息不含金鑰', async () => {
    const f = jest.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
    const err = await callOnline({ provider: 'compatible', apiKey: BYOK, model: 'm', baseUrl: 'http://192.168.1.5:1234/v1', boundHost: 'http://192.168.1.5:1234' }, { system: 's', text: 't' }, 1000, f as unknown as typeof fetch).catch((e: Error) => e);
    expect(f).toHaveBeenCalledTimes(1);
    expect(String((err as Error).message)).not.toContain(BYOK);
  });
});
