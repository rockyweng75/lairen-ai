import { describe, expect, it } from 'vitest';
import { canSendKey, checkUrlPolicy, countdownText, hostOf, INVITE_QR_TTL_MS, inviteFreshness, isPrivateHost, KEY_HOSTS, maskSecret, redact } from '../src/security';

describe('redact', () => {
  it.each([
    ['sk-ant-api03-AbCdEf0123456789xyz', 'apiKey'],
    ['sk-or-v1-0123456789abcdef0123', 'apiKey'],
    ['sk-proj-ABCDEFGH12345678', 'apiKey'],
    ['AIzaSyA1234567890abcdefghijklmnopq', 'apiKey'],
    ['eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abcdefSIGNATURE123', 'token'],
    ['homeinv1:eyJ2IjoxLCJob3VzZWhvbGRJZCI6ImgxIn0', 'invite'],
    ['homeinvbak1:AAAABBBBCCCC', 'invite'],
    ['ghp_abcdefghijklmnopqrstuvwxyz0123', 'token'],
    ['a'.repeat(20) + 'B'.repeat(24), 'token'],
    ['Xy3_kP9qLmN2vB7tR4wZ8cD1fG6hJ0aE', 'token'], // 同步權杖 24 bytes（#86）
    ['-y3kP9qLmN2vB7tR4wZ8cD1', 'token'],
    ['rocky@example.com', 'email'],
    ['AB12345678', 'invoice'],
    ['AB-12345678', 'invoice'],
    ['0912-345-678', 'phone'],
    ['0912345678', 'phone'],
    ['+886 912 345 678', 'phone'],
    ['(02)2345-6789', 'phone'],
    ['02-2345-6789', 'phone'],
    ['NT$ 1,280', 'amount'],
    ['$85', 'amount'],
    ['1,280 元', 'amount'],
  ])('遮掉 %s', (secret, kind) => {
    const out = redact(`前面 ${secret} 後面`);
    expect(out).not.toContain(secret);
    expect(out).toContain(`[已遮蔽:${kind}]`);
    expect(out.startsWith('前面 ')).toBe(true);
  });

  it('Bearer 與網址參數保留名稱、遮掉值', () => {
    expect(redact('Authorization: Bearer abcdef123456789')).toBe('Authorization: Bearer [已遮蔽:token]');
    expect(redact('https://x.test/api?key=abc123secret&format=json')).toBe('https://x.test/api?key=[已遮蔽:token]&format=json');
    expect(redact('{"apiKey":"zzzzzzzzzz"}')).toBe('{"apiKey":"[已遮蔽:token]"}');
  });

  it('20～39 字隨機值要同時有大寫、小寫、數字才遮（UUID、hex id、一般英文不遮）', () => {
    for (const keep of ['0b9c2f1e-1111-4222-8333-444455556666', 'a1b2c3d4e5f60718a1b2c3d4', 'ReferenceErrorHappened', 'expo-image-manipulator', 'abc123def456ghi789jkl0']) expect(redact(keep)).toBe(keep);
  });

  it('PEM 私鑰整段遮掉', () => {
    const pem = '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----'; // check-secrets: allow
    expect(redact(`k=${pem}`)).not.toContain('MIIE');
  });

  it('一般文字、日期、物品數量不動；Error 與物件也可以', () => {
    expect(redact('已用掉 2 瓶鮮奶，剩 1 瓶（2026-11-24）')).toBe('已用掉 2 瓶鮮奶，剩 1 瓶（2026-11-24）');
    expect(redact(new Error('金鑰 sk-ant-xxxxxxxxxxxx 無效'))).toBe('Error: 金鑰 [已遮蔽:apiKey] 無效');
    expect(redact({ token: 'abcdefghijk' })).not.toContain('abcdefghijk');
    expect(redact('剩 NT$ 100', { keep: ['amount'] })).toBe('剩 NT$ 100');
  });
});

describe('maskSecret', () => {
  it('只顯示末 4 碼', () => {
    expect(maskSecret('sk-ant-api03-zzzzzzzza1b2')).toBe('sk-ant-…a1b2');
    expect(maskSecret('AIzaSyXXXXXXXXXXXXXXc9d0')).toBe('AIza…c9d0');
    expect(maskSecret('plainsecretvalue1234')).toBe('…1234');
    expect(maskSecret('short')).toBe('••••');
    expect(maskSecret('')).toBe('');
  });
});

describe('私有網段判斷', () => {
  it.each(['192.168.1.5', '10.0.0.1', '172.16.0.1', '172.31.255.254', '127.0.0.1', '::1', '[::1]', 'localhost', 'LOCALHOST.'])('%s 是私有', (h) => expect(isPrivateHost(h)).toBe(true));
  it.each(['172.15.0.1', '172.32.0.1', '8.8.8.8', '192.169.0.1', '169.254.1.1', '100.64.0.1', 'nas.local', 'example.com', '192.168.1.256', '10.0.0', '::2', 'fe80::1'])('%s 不是私有', (h) => expect(isPrivateHost(h)).toBe(false));
});

describe('網址政策', () => {
  it('https 一律可以；http 只限私有網段並帶警告；其他協定、帳密拒絕', () => {
    expect(checkUrlPolicy('https://openrouter.ai/api/v1', 'key')).toMatchObject({ ok: true, plaintext: false });
    const lan = checkUrlPolicy('http://192.168.1.5:1234/v1', 'key');
    expect(lan).toMatchObject({ ok: true, plaintext: true });
    expect(lan.ok && lan.plaintext && lan.warning).toContain('金鑰會以明文');
    const relay = checkUrlPolicy('http://10.0.0.2:8787', 'sync');
    expect(relay.ok && relay.plaintext && relay.warning).toContain('同步權杖');
    expect(checkUrlPolicy('http://example.com', 'key')).toMatchObject({ ok: false });
    expect(checkUrlPolicy('ftp://192.168.1.5', 'key')).toMatchObject({ ok: false });
    expect(checkUrlPolicy('https://u:p@x.com', 'key')).toMatchObject({ ok: false, reason: '網址不能包含帳號密碼' });
    expect(checkUrlPolicy('不是網址', 'sync')).toMatchObject({ ok: false });
  });
});

describe('主機白名單', () => {
  it('協定、主機、埠完全一樣才送', () => {
    expect(hostOf('https://OpenRouter.ai./api/v1')).toBe('https://openrouter.ai');
    expect(hostOf('http://192.168.1.5:1234/v1')).toBe('http://192.168.1.5:1234');
    const bound = hostOf('https://openrouter.ai/api/v1');
    expect(canSendKey(bound, 'https://openrouter.ai/api/v1/chat/completions')).toBe(true);
    expect(canSendKey(bound, 'https://evil.openrouter.ai/api/v1')).toBe(false);
    expect(canSendKey(bound, 'https://openrouter.ai.evil.com/api')).toBe(false);
    expect(canSendKey(bound, 'http://openrouter.ai/api')).toBe(false);
    expect(canSendKey(bound, 'https://openrouter.ai:8443/api')).toBe(false);
    expect(canSendKey(null, 'https://openrouter.ai/api')).toBe(false);
    expect(canSendKey(KEY_HOSTS.tdx, 'https://tdx.transportdata.tw/api/basic/v3/Rail/TRA')).toBe(true);
    expect(canSendKey(KEY_HOSTS.gemini, 'https://generativelanguage.googleapis.com/v1beta/models/x:generateContent')).toBe(true);
  });
});

describe('邀請期限', () => {
  const now = Date.parse('2026-11-24T00:00:00Z');
  it('15 分鐘內有效；過期、竄改成很久以後都算過期；沒有 exp 是舊版', () => {
    expect(inviteFreshness(new Date(now + INVITE_QR_TTL_MS).toISOString(), now)).toBe('ok');
    expect(inviteFreshness(new Date(now - 1).toISOString(), now)).toBe('expired');
    expect(inviteFreshness(new Date(now).toISOString(), now)).toBe('expired');
    expect(inviteFreshness(new Date(now + 24 * 3600_000).toISOString(), now)).toBe('expired');
    expect(inviteFreshness('亂寫', now)).toBe('expired');
    expect(inviteFreshness(undefined, now)).toBe('legacy');
  });
  it('倒數文字', () => {
    expect(countdownText(14 * 60_000 + 5_000)).toBe('14:05');
    expect(countdownText(999)).toBe('0:01');
    expect(countdownText(0)).toBe('已過期');
  });
});

describe('生活資訊金鑰只送到固定主機', () => {
  it('TDX、氣象署、Open-Meteo 商用端點的主機都在白名單', async () => {
    const { LIFE_SOURCES } = await import('../src/life/sources');
    const keyed = Object.values(LIFE_SOURCES as Record<string, { endpoint?: string }>).map((x) => x.endpoint).filter((u): u is string => !!u && /tdx|cwa/.test(u));
    expect(keyed.length).toBeGreaterThan(2);
    for (const u of keyed) expect(Object.values(KEY_HOSTS)).toContain(hostOf(u));
  });
});
