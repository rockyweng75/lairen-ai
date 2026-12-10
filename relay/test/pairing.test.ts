import { parseRelayHealth, parseRelayPair, registerHousehold, RELAY_LATEST_VERSION, RELAY_PAIR_PREFIX, RelayError } from '@home/shared';
import { mkdtempSync, readFileSync, statSync } from 'fs';
import type { Server } from 'http';
import { request } from 'http';
import { tmpdir } from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodePair, fromLan, isPrivateAddr, lanHost, PAIR_PREFIX, pairCodes, PAIR_TTL_MS } from '../src/pairing';
import { resolveSecret } from '../src/secret';
import { createRelay } from '../src/server';
import { RELAY_VERSION } from '../src/version';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'relay-pair-'));

describe('#105 配對碼與位址判斷', () => {
  it('版本與 QR 格式和 App 一致', () => {
    expect(RELAY_VERSION).toBe(RELAY_LATEST_VERSION);
    expect(RELAY_VERSION).toBe(JSON.parse(readFileSync(path.join(__dirname, '../package.json'), 'utf8')).version);
    expect(PAIR_PREFIX).toBe(RELAY_PAIR_PREFIX);
    const text = encodePair({ lan: 'http://192.168.1.10:8787', wan: 'https://nas.tail1234.ts.net', code: 'ABCD2345' });
    expect(parseRelayPair(text)).toEqual({ lan: 'http://192.168.1.10:8787', wan: 'https://nas.tail1234.ts.net', code: 'ABCD2345' });
    expect(parseRelayPair('hello')).toBeNull();
  });

  it('配對碼：一次性、10 分鐘過期', () => {
    let t = 0;
    const p = pairCodes(() => t);
    const a = p.issue();
    expect(a.code).toMatch(/^[A-Z0-9]{8}$/);
    expect(p.consume(a.code)).toBe(true);
    expect(p.consume(a.code)).toBe(false);
    const b = p.issue();
    t = PAIR_TTL_MS + 1;
    expect(p.consume(b.code)).toBe(false);
    expect(p.consume(undefined)).toBe(false);
  });

  it('只有家裡網路直接連線才算區網；經過代理或通道一律不算', () => {
    expect(isPrivateAddr('::ffff:192.168.1.5')).toBe(true);
    expect(isPrivateAddr('fd7a:115c:a1e0::1')).toBe(true);
    expect(isPrivateAddr('100.101.102.103')).toBe(false);
    expect(isPrivateAddr('8.8.8.8')).toBe(false);
    expect(fromLan('192.168.1.5', {})).toBe(true);
    expect(fromLan('127.0.0.1', { 'x-forwarded-for': '1.2.3.4' })).toBe(false);
    expect(fromLan('127.0.0.1', { 'cf-connecting-ip': '1.2.3.4' })).toBe(false);
    expect(lanHost('192.168.1.10:8787')).toBe('192.168.1.10:8787');
    expect(lanHost('127.0.0.1:8787')).toBeNull();
    expect(lanHost('nas.local:8787')).toBeNull();
  });

  it('自動產生管理密碼並存在資料夾（權限 600），重啟沿用', async () => {
    const dir = tmp();
    expect(await resolveSecret({ auto: false, dataDir: dir })).toEqual({ source: 'none' });
    const a = await resolveSecret({ auto: true, dataDir: dir });
    expect(a.secret!.length).toBeGreaterThanOrEqual(16);
    expect(statSync(a.file!).mode & 0o777).toBe(0o600);
    expect((await resolveSecret({ auto: true, dataDir: dir })).secret).toBe(a.secret);
    expect((await resolveSecret({ env: 'from-env', auto: true, dataDir: dir })).secret).toBe('from-env');
  });
});

describe('#105 設定網頁與配對登記', () => {
  let server: Server;
  let port = 0;
  const dataDir = path.join(tmp(), 'data');
  beforeAll(async () => {
    server = createRelay({ dataDir, adminSecret: 'admin-secret', publicUrl: 'https://nas.tail1234.ts.net' });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    port = (server.address() as { port: number }).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const get = (p: string, headers: Record<string, string> = {}) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const r = request({ host: '127.0.0.1', port, path: p, headers }, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve({ status: res.statusCode!, body }));
      });
      r.on('error', reject);
      r.end();
    });

  it('健康檢查回版本與剩餘空間', async () => {
    const r = await get('/health');
    const h = parseRelayHealth(JSON.parse(r.body));
    expect(h).toMatchObject({ ok: true, version: RELAY_VERSION, outdated: false });
    expect(h.free).toBeGreaterThan(0);
  });

  it('設定網頁：用 IP 開才有 QR；經過代理拒絕', async () => {
    const page = await get('/setup', { Host: `192.168.1.10:${port}` });
    expect(page.status).toBe(200);
    expect(page.body).toContain('<svg');
    expect(page.body).toContain('nas.tail1234.ts.net');
    const code = /data-testid="pair-code">([A-Z0-9]{8})</.exec(page.body)![1];
    expect(code).toHaveLength(8);
    const byName = await get('/setup', { Host: 'nas.local' });
    expect(byName.body).toContain('pair-need-ip');
    expect((await get('/setup', { Host: `192.168.1.10:${port}`, 'X-Forwarded-For': '1.2.3.4' })).status).toBe(403);
  });

  it('掃 QR 的配對碼代替管理密碼登記家庭，只能用一次', async () => {
    const page = await get('/setup', { Host: `192.168.1.10:${port}` });
    const code = /data-testid="pair-code">([A-Z0-9]{8})</.exec(page.body)![1];
    const url = `http://127.0.0.1:${port}`;
    await registerHousehold(url, 'house-pair-1', 'token-token-token-1', undefined, fetch, code);
    await expect(registerHousehold(url, 'house-pair-2', 'token-token-token-2', undefined, fetch, code)).rejects.toThrow(RelayError);
    await expect(registerHousehold(url, 'house-pair-3', 'token-token-token-3', undefined, fetch, 'WRONG234')).rejects.toThrow('配對碼不正確');
    await expect(registerHousehold(url, 'house-pair-4', 'token-token-token-4')).rejects.toThrow('管理密碼');
  });
});
