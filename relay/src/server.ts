import { createHash, timingSafeEqual } from 'crypto';
import { promises as fs } from 'fs';
import { createServer, IncomingMessage, Server, ServerResponse } from 'http';
import * as path from 'path';
import { WebSocket, WebSocketServer } from 'ws';

/**
 * 家裡自架同步中繼（管道 B）。
 * - 每個家庭一個資料夾：meta.json（權杖雜湊）、batches/<裝置>/<fromSeq>-<toSeq>.json、photos/<雜湊>
 * - 內容全部是 App 端用家庭金鑰加密過的密文；中繼只依裝置與流水號存放、列出
 * - 寫入後以 WebSocket 通知同家庭的其他裝置
 */
export interface RelayOptions {
  dataDir: string;
  /** 設定後，登記新家庭需要這組管理密碼 */
  adminSecret?: string;
  maxBodyBytes?: number;
}

interface Envelope { device: string; fromSeq: number; toSeq: number; data: string }

const ID = /^[A-Za-z0-9-]{8,64}$/;
const HASH = /^[a-f0-9]{64}$/;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export function createRelay(opts: RelayOptions): Server {
  const maxBody = opts.maxBodyBytes ?? 20 * 1024 * 1024;
  const rooms = new Map<string, Set<WebSocket>>();
  const dir = (hid: string, ...p: string[]) => path.join(opts.dataDir, hid, ...p);

  const json = (res: ServerResponse, status: number, body?: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    res.end(body === undefined ? '' : JSON.stringify(body));
  };

  const readBody = (req: IncomingMessage) =>
    new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      let size = 0;
      req.on('data', (c: Buffer) => {
        size += c.length;
        if (size > maxBody) {
          reject(Object.assign(new Error('too large'), { status: 413 }));
          req.destroy();
        } else chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });

  interface Meta { tokenHash: string; readOnly?: Array<{ hash: string; until: string }>; createdAt: string }
  const metaFile = (hid: string) => dir(hid, 'meta.json');
  async function readMeta(hid: string): Promise<Meta | null> {
    try {
      return JSON.parse(await fs.readFile(metaFile(hid), 'utf8')) as Meta;
    } catch {
      return null;
    }
  }
  const same = (a: string, b: string) => {
    const x = Buffer.from(a, 'hex');
    const y = Buffer.from(b, 'hex');
    return x.length === y.length && timingSafeEqual(x, y);
  };

  /** 權杖角色：full 可讀寫；read 為換權杖前的舊權杖，只能讀取（讓其他成員取得新金鑰），到期失效 */
  async function role(hid: string, token: string | null | undefined): Promise<'full' | 'read' | null> {
    if (!token) return null;
    const meta = await readMeta(hid);
    if (!meta) return null;
    const h = sha(token);
    if (same(meta.tokenHash, h)) return 'full';
    const now = Date.now();
    if ((meta.readOnly ?? []).some((r) => same(r.hash, h) && Date.parse(r.until) > now)) return 'read';
    return null;
  }
  const authorized = async (hid: string, token: string | null | undefined) => (await role(hid, token)) !== null;

  async function listBatches(hid: string): Promise<Array<{ device: string; fromSeq: number; toSeq: number; file: string }>> {
    const root = dir(hid, 'batches');
    const out: Array<{ device: string; fromSeq: number; toSeq: number; file: string }> = [];
    let devices: string[] = [];
    try {
      devices = await fs.readdir(root);
    } catch {
      return out;
    }
    for (const d of devices) {
      for (const f of await fs.readdir(path.join(root, d))) {
        const m = f.match(/^(\d+)-(\d+)\.json$/);
        if (m) out.push({ device: d, fromSeq: Number(m[1]), toSeq: Number(m[2]), file: path.join(root, d, f) });
      }
    }
    return out;
  }

  /** 各裝置連續的最大流水號 */
  async function vector(hid: string) {
    const byDevice = new Map<string, Array<{ fromSeq: number; toSeq: number }>>();
    for (const b of await listBatches(hid)) (byDevice.get(b.device) ?? byDevice.set(b.device, []).get(b.device)!).push(b);
    const v: Record<string, number> = {};
    for (const [d, list] of byDevice) {
      list.sort((a, b) => a.fromSeq - b.fromSeq);
      let n = 0;
      for (const b of list) if (b.fromSeq <= n + 1 && b.toSeq > n) n = b.toSeq;
      v[d] = n;
    }
    return v;
  }

  function notify(hid: string, except?: WebSocket) {
    for (const ws of rooms.get(hid) ?? []) if (ws !== except && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'changed' }));
  }

  const server = createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Relay-Secret', 'Access-Control-Allow-Methods': 'GET, POST, PUT, HEAD, OPTIONS' });
        return res.end();
      }
      const url = new URL(req.url ?? '/', 'http://relay');
      if (url.pathname === '/health') return json(res, 200, { ok: true, name: '居家倉管同步中繼' });
      const m = url.pathname.match(/^\/h\/([^/]+)\/(register|rotate|vector|batches|photos|snapshot)(?:\/([^/]+))?$/);
      if (!m) return json(res, 404, { error: 'not found' });
      const [, hid, action, arg] = m;
      if (!ID.test(hid)) return json(res, 400, { error: 'bad household id' });

      if (action === 'register' && req.method === 'POST') {
        if (opts.adminSecret && req.headers['x-relay-secret'] !== opts.adminSecret) return json(res, 403, { error: 'admin secret required' });
        const { token } = JSON.parse((await readBody(req)).toString('utf8') || '{}') as { token?: string };
        if (!token || token.length < 16) return json(res, 400, { error: 'token required' });
        await fs.mkdir(opts.dataDir, { recursive: true });
        try {
          await fs.mkdir(dir(hid), { recursive: false });
        } catch {
          // 已存在：同一組權杖重送視為成功
          return (await authorized(hid, token)) ? json(res, 200, { ok: true }) : json(res, 409, { error: 'household exists' });
        }
        await fs.writeFile(dir(hid, 'meta.json'), JSON.stringify({ tokenHash: sha(token), createdAt: new Date().toISOString() }));
        return json(res, 201, { ok: true });
      }

      const bearer = (req.headers.authorization ?? '').replace(/^Bearer /, '');
      const who = await role(hid, bearer);
      if (!who) return json(res, 401, { error: 'unauthorized' });
      const writes = req.method !== 'GET' && req.method !== 'HEAD';
      if (writes && who !== 'full') return json(res, 403, { error: 'read-only token' });

      if (action === 'rotate' && req.method === 'POST') {
        const { token } = JSON.parse((await readBody(req)).toString('utf8') || '{}') as { token?: string };
        if (!token || token.length < 16) return json(res, 400, { error: 'token required' });
        const meta = (await readMeta(hid))!;
        const until = new Date(Date.now() + 30 * 86400000).toISOString();
        const readOnly = [...(meta.readOnly ?? []).filter((r) => Date.parse(r.until) > Date.now()), { hash: meta.tokenHash, until }];
        await fs.writeFile(metaFile(hid), JSON.stringify({ ...meta, tokenHash: sha(token), readOnly }));
        return json(res, 200, { ok: true });
      }

      if (action === 'snapshot') {
        const file = dir(hid, 'snapshot.json');
        if (req.method === 'GET') {
          let body: Buffer;
          try {
            body = await fs.readFile(file);
          } catch {
            return json(res, 404, { error: 'no snapshot' });
          }
          res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          return res.end(body);
        }
        if (req.method === 'PUT') {
          const body = (await readBody(req)).toString('utf8');
          const snap = JSON.parse(body) as { vector: Record<string, number>; data: string };
          const sum = (v: Record<string, number>) => Object.values(v ?? {}).reduce((a, b) => a + b, 0);
          let cur: { vector: Record<string, number> } | null = null;
          try {
            cur = JSON.parse(await fs.readFile(file, 'utf8'));
          } catch {
            /* 沒有舊快照 */
          }
          if (!snap?.vector || typeof snap.data !== 'string') return json(res, 400, { error: 'bad snapshot' });
          if (cur && sum(cur.vector) >= sum(snap.vector)) return json(res, 409, { error: 'older snapshot' });
          await fs.writeFile(file, body);
          return json(res, 200, { ok: true });
        }
      }

      if (action === 'vector' && req.method === 'GET') return json(res, 200, await vector(hid));

      if (action === 'batches' && req.method === 'GET') {
        const mine = JSON.parse(url.searchParams.get('vector') || '{}') as Record<string, number>;
        const wanted = (await listBatches(hid)).filter((b) => b.toSeq > (mine[b.device] ?? 0)).sort((a, b) => (a.device === b.device ? a.fromSeq - b.fromSeq : a.device < b.device ? -1 : 1));
        const out: Envelope[] = [];
        for (const b of wanted) out.push(JSON.parse(await fs.readFile(b.file, 'utf8')) as Envelope);
        return json(res, 200, out);
      }

      if (action === 'batches' && req.method === 'POST') {
        const list = JSON.parse((await readBody(req)).toString('utf8')) as Envelope[];
        if (!Array.isArray(list)) return json(res, 400, { error: 'array expected' });
        for (const e of list) {
          if (!ID.test(e.device) || !Number.isInteger(e.fromSeq) || !Number.isInteger(e.toSeq) || e.fromSeq < 1 || e.toSeq < e.fromSeq || typeof e.data !== 'string') {
            return json(res, 400, { error: 'bad envelope' });
          }
          const d = dir(hid, 'batches', e.device);
          await fs.mkdir(d, { recursive: true });
          // 批次寫入後不可修改：已有同區間的批次就保留原本的（避免被覆寫破壞）
          const file = path.join(d, `${String(e.fromSeq).padStart(9, '0')}-${String(e.toSeq).padStart(9, '0')}.json`);
          try {
            await fs.writeFile(file, JSON.stringify(e), { flag: 'wx' });
          } catch {
            /* 已存在：忽略重送 */
          }
        }
        notify(hid);
        return json(res, 200, { ok: true, vector: await vector(hid) });
      }

      if (action === 'photos' && arg && HASH.test(arg)) {
        const file = dir(hid, 'photos', arg);
        if (req.method === 'HEAD' || req.method === 'GET') {
          try {
            const data = await fs.readFile(file);
            res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': data.length, 'Access-Control-Allow-Origin': '*' });
            return res.end(req.method === 'HEAD' ? undefined : data);
          } catch {
            return json(res, 404, { error: 'not found' });
          }
        }
        if (req.method === 'PUT') {
          const data = await readBody(req);
          await fs.mkdir(path.dirname(file), { recursive: true });
          try {
            await fs.writeFile(file, data, { flag: 'wx' });
          } catch {
            /* 已存在：照片依雜湊命名，不覆寫 */
          }
          return json(res, 200, { ok: true });
        }
      }
      return json(res, 405, { error: 'method not allowed' });
    } catch (e) {
      const status = (e as { status?: number }).status ?? 500;
      if (status === 500) console.error(e);
      return json(res, status, { error: status === 413 ? 'too large' : 'server error' });
    }
  });

  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', async (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://relay');
    const m = url.pathname.match(/^\/h\/([^/]+)\/ws$/);
    if (!m || !(await authorized(m[1], url.searchParams.get('token')))) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const hid = m[1];
      const room = rooms.get(hid) ?? rooms.set(hid, new Set()).get(hid)!;
      room.add(ws);
      ws.on('close', () => room.delete(ws));
      ws.send(JSON.stringify({ type: 'ready' }));
    });
  });
  server.on('close', () => wss.close());
  return server;
}
