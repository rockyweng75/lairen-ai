import { afterEach, describe, expect, it } from 'vitest';
import { encodeRelayPair, formatBytes, parseRelayHealth, parseRelayPair, relayActiveUrl, relayDiskLow, relayHealth, relayTransport, resetRelayAlternates, RELAY_LATEST_VERSION, setRelayAlternates } from '../src';

afterEach(() => resetRelayAlternates());

describe('#105 中繼配對 QR', () => {
  it('編碼與解析；格式不對回 null', () => {
    const t = encodeRelayPair({ lan: 'http://192.168.1.10:8787/', code: 'ABCD2345' });
    expect(parseRelayPair(t)).toEqual({ lan: 'http://192.168.1.10:8787', code: 'ABCD2345' });
    expect(parseRelayPair(encodeRelayPair({ lan: 'ftp://x', code: 'ABCD2345' }))).toBeNull();
    expect(parseRelayPair(encodeRelayPair({ lan: 'http://192.168.1.10', code: 'short' }))).toBeNull();
    expect(parseRelayPair('LAIRENRELAY1:不是base64')).toBeNull();
    expect(parseRelayPair('https://example.com')).toBeNull();
  });
});

describe('#105 中繼健康檢查', () => {
  it('版本過舊、沒有版本（舊中繼）都提示更新；剩餘空間', () => {
    expect(parseRelayHealth({ ok: true, version: RELAY_LATEST_VERSION, disk: { free: 5e10, total: 1e11 } })).toMatchObject({ outdated: false, free: 5e10 });
    expect(parseRelayHealth({ ok: true, version: '0.1.9' }).outdated).toBe(true);
    expect(parseRelayHealth({ ok: true, name: '居家倉管同步中繼' })).toMatchObject({ version: null, outdated: true, free: null });
    expect(relayDiskLow(parseRelayHealth({ ok: true, disk: { free: 500 * 1024 ** 2, total: 1e12 } }))).toBe(true);
    expect(relayDiskLow(parseRelayHealth({ ok: true, disk: { free: 4e9, total: 1e11 } }))).toBe(true);
    expect(relayDiskLow(parseRelayHealth({ ok: true, disk: { free: 4e10, total: 1e11 } }))).toBe(false);
    expect(formatBytes(12.34 * 1024 ** 3)).toBe('12.3 GB');
    expect(formatBytes(512)).toBe('512 B');
  });

  it('#253 features 含 token-proof 才用權杖證明；舊中繼沒有 features', () => {
    expect(parseRelayHealth({ ok: true, version: '0.4.0', features: ['token-proof'] }).proof).toBe(true);
    expect(parseRelayHealth({ ok: true, version: '0.3.1' }).proof).toBe(false);
    expect(parseRelayHealth({ ok: true, features: 'token-proof' }).proof).toBe(false);
  });
});

describe('#105 區網／外網位址自動切換', () => {
  const LAN = 'http://192.168.1.10:8787';
  const WAN = 'https://nas.tail1234.ts.net';
  const fakeFetch = (reachable: string[], seen: string[]) => (async (u: string) => {
    seen.push(u);
    if (!reachable.some((r) => u.startsWith(r))) throw new TypeError('network');
    return new Response(JSON.stringify(u.endsWith('/health') ? { ok: true, version: RELAY_LATEST_VERSION } : { a: 1 }), { status: 200 });
  }) as unknown as typeof fetch;

  it('家裡網路連不上就改用外網，並記住；回家後外網連不上再換回來', async () => {
    setRelayAlternates(LAN, WAN);
    const seen: string[] = [];
    const tr = relayTransport({ url: LAN, token: 't', householdId: 'house-0001' }, fakeFetch([WAN], seen));
    expect(await tr.vector()).toEqual({ a: 1 });
    expect(seen.map((u) => u.split('/h/')[0])).toEqual([LAN, WAN]);
    expect(relayActiveUrl(LAN)).toBe(WAN);
    const seen2: string[] = [];
    await relayTransport({ url: LAN, token: 't', householdId: 'house-0001' }, fakeFetch([LAN], seen2)).vector();
    expect(seen2.map((u) => u.split('/h/')[0])).toEqual([WAN, LAN]);
    expect(relayActiveUrl(LAN)).toBe(LAN);
  });

  it('沒有外網位址：連不上就是連不上；健康檢查也會切換', async () => {
    setRelayAlternates(LAN, null);
    await expect(relayTransport({ url: LAN, token: 't', householdId: 'house-0001' }, fakeFetch([], [])).vector()).rejects.toThrow('連不上');
    setRelayAlternates(LAN, WAN);
    expect((await relayHealth(LAN, fakeFetch([WAN], [])))?.version).toBe(RELAY_LATEST_VERSION);
    expect(await relayHealth(LAN, fakeFetch([], []))).toBeNull();
  });
});

describe('#105-B 區網找到的中繼', () => {
  it('只收私有網段 IPv4、代號正確的；同代號只留一筆；版本過舊標示', async () => {
    const { foundRelays, normalizePairCode } = await import('../src');
    const list = foundRelays([
      { name: 'a', host: '192.168.1.10', port: 8787, txt: { v: RELAY_LATEST_VERSION, id: 'ab12cd34', setup: '/setup' } },
      { name: 'a6', host: '192.168.1.10', port: 8787, txt: { v: RELAY_LATEST_VERSION, id: 'ab12cd34' } },
      { name: 'old', host: '10.0.0.5', port: 8787, txt: { v: '0.1.0', id: '00ff00ff' } },
      { name: 'public', host: '8.8.8.8', port: 8787, txt: { id: '11111111' } },
      { name: 'v6', host: 'fe80::1', port: 8787, txt: { id: '22222222' } },
      { name: 'loop', host: '127.0.0.1', port: 8787, txt: { id: '33333333' } },
      { name: 'noid', host: '192.168.1.11', port: 8787, txt: {} },
      { name: 'badport', host: '192.168.1.12', port: 0, txt: { id: '44444444' } },
    ]);
    expect(list).toEqual([
      { id: '00ff00ff', url: 'http://10.0.0.5:8787', version: '0.1.0', outdated: true, setup: false },
      { id: 'ab12cd34', url: 'http://192.168.1.10:8787', version: RELAY_LATEST_VERSION, outdated: false, setup: true },
    ]);
    expect(normalizePairCode(' abcd 2345 ')).toBe('ABCD2345');
    expect(normalizePairCode('abc')).toBeNull();
  });
});
