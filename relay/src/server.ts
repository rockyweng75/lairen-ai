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
 * - 親友圈（#95）：circles/<圈>/feed.json（圈金鑰加密的發布內容）、meta.json（唯讀權杖雜湊）
 */
export interface RelayOptions {
  dataDir: string;
  /** 設定後，登記新家庭需要這組管理密碼 */
  adminSecret?: string;
  maxBodyBytes?: number;
  /**
   * 基本限流（每個來源 IP、每分鐘）：requests＝所有請求、authFailures＝權杖或管理密碼錯誤。
   * 超過回 429 並帶 Retry-After。設 0 關閉。
   */
  rateLimit?: { requests?: number; authFailures?: number };
  /** 放在反向代理後面時才設 true：改用 X-Forwarded-For 的第一個位址當來源 IP */
  trustProxy?: boolean;
  /** 測試用：目前時間 */
  now?: () => number;
}

/** 固定時間窗計數（每分鐘）；只放記憶體，重啟歸零 */
export function makeRateLimiter(limit: number, now: () => number = Date.now, windowMs = 60_000) {
  const hits = new Map<string, { start: number; n: number }>();
  return {
    /** 回傳還要等幾秒；0＝可以通過（並計一次） */
    hit(key: string): number {
      if (!limit) return 0;
      const t = now();
      let h = hits.get(key);
      if (!h || t - h.start >= windowMs) {
        h = { start: t, n: 0 };
        hits.set(key, h);
        // 順便清掉過期的來源，避免記憶體無限成長
        if (hits.size > 10_000) for (const [k, v] of hits) if (t - v.start >= windowMs) hits.delete(k);
      }
      if (h.n >= limit) return Math.max(1, Math.ceil((h.start + windowMs - t) / 1000));
      h.n++;
      return 0;
    },
    /** 只查不計 */
    blocked(key: string): number {
      if (!limit) return 0;
      const t = now();
      const h = hits.get(key);
      if (!h || t - h.start >= windowMs || h.n < limit) return 0;
      return Math.max(1, Math.ceil((h.start + windowMs - t) / 1000));
    },
  };
}

interface Envelope { device: string; fromSeq: number; toSeq: number; data: string }

const ID = /^[A-Za-z0-9-]{8,64}$/;
const HASH = /^[a-f0-9]{64}$/;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export function createRelay(opts: RelayOptions): Server {
  const maxBody = opts.maxBodyBytes ?? 20 * 1024 * 1024;
  const now = opts.now ?? Date.now;
  const requestLimit = makeRateLimiter(opts.rateLimit?.requests ?? 1200, now);
  const authLimit = makeRateLimiter(opts.rateLimit?.authFailures ?? 30, now);
  const clientIp = (req: IncomingMessage) => {
    if (opts.trustProxy) {
      const f = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
      if (f) return f;
    }
    return req.socket.remoteAddress ?? 'unknown';
  };
  const tooMany = (res: ServerResponse, wait: number) => {
    res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Retry-After': String(wait) });
    res.end(JSON.stringify({ error: 'too many requests' }));
  };
  const secretOk = (given: unknown) => {
    if (!opts.adminSecret) return true;
    if (typeof given !== 'string') return false;
    const a = Buffer.from(sha(given), 'hex');
    const b = Buffer.from(sha(opts.adminSecret), 'hex');
    return timingSafeEqual(a, b);
  };
  const rooms = new Map<string, Set<WebSocket>>();
  /** 同一家庭的換權杖依序處理（compare-and-swap：兩台同時換只有一台成功） */
  const locks = new Map<string, Promise<unknown>>();
  const withLock = <T>(hid: string, fn: () => Promise<T>): Promise<T> => {
    const run = (locks.get(hid) ?? Promise.resolve()).catch(() => {}).then(fn);
    locks.set(hid, run);
    return run;
  };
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

  /**
   * readOnly：換權杖前的舊權杖。不能寫入；到期前只能讀換權杖當下已有的批次（vector＝當時各裝置的流水號），
   * 讓離線的家人拿到新金鑰封裝，被移除的裝置看不到之後的任何密文。
   * rotations：採用過的輪換（版本、輪換 id），兩台同時換時以這裡為準。
   */
  interface Meta {
    tokenHash: string;
    readOnly?: Array<{ hash: string; until: string; vector?: Record<string, number> }>;
    rotations?: Array<{ epoch: number; rotation: string; at: string }>;
    createdAt: string;
  }
  const metaFile = (hid: string) => dir(hid, 'meta.json');
  async function readMeta(hid: string): Promise<Meta | null> {
    try {
      return JSON.parse(await fs.readFile(metaFile(hid), 'utf8')) as Meta;
    } catch {
      return null;
    }
  }
  /** 親友圈唯讀權杖（雜湊；換權杖時舊的可保留寬限期） */
  async function readCircleMeta(hid: string, cid: string): Promise<{ readers: Array<{ hash: string; until?: string }> } | null> {
    try {
      return JSON.parse(await fs.readFile(dir(hid, 'circles', cid, 'meta.json'), 'utf8'));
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
  type Role = { kind: 'full' } | { kind: 'read'; vector: Record<string, number> | null };
  async function role(hid: string, token: string | null | undefined): Promise<Role | null> {
    if (!token) return null;
    const meta = await readMeta(hid);
    if (!meta) return null;
    const h = sha(token);
    if (same(meta.tokenHash, h)) return { kind: 'full' };
    const now = Date.now();
    const r = (meta.readOnly ?? []).find((x) => same(x.hash, h) && Date.parse(x.until) > now);
    return r ? { kind: 'read', vector: r.vector ?? null } : null;
  }
  const authorized = async (hid: string, token: string | null | undefined) => (await role(hid, token))?.kind === 'full';
  /** 舊權杖只看得到凍結的部分（沒有凍結紀錄的舊資料＝全部，相容） */
  const within = (who: Role, device: string, toSeq: number) => who.kind === 'full' || !who.vector || toSeq <= (who.vector[device] ?? 0);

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
        res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Relay-Secret', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, HEAD, OPTIONS' });
        return res.end();
      }
      const ip = clientIp(req);
      const wait = requestLimit.hit(ip) || authLimit.blocked(ip);
      if (wait) return tooMany(res, wait);
      const url = new URL(req.url ?? '/', 'http://relay');
      if (url.pathname === '/health') return json(res, 200, { ok: true, name: '居家倉管同步中繼' });
      // ── 親友圈（#95）：/c/<家庭>/<圈>/feed（發布內容）、/c/<家庭>/<圈>/reader（唯讀權杖）
      // 寫入＝這個家庭目前的完整同步權杖；讀取發布內容＝完整權杖或圈唯讀權杖；唯讀權杖不能寫入
      const cm = url.pathname.match(/^\/c\/([^/]+)\/([^/]+)\/(feed|reader)$/);
      if (cm) {
        const [, chid, cid, caction] = cm;
        if (!ID.test(chid) || !ID.test(cid)) return json(res, 400, { error: 'bad id' });
        const bearer = (req.headers.authorization ?? '').replace(/^Bearer /, '');
        const full = (await role(chid, bearer))?.kind === 'full';
        const cmeta = await readCircleMeta(chid, cid);
        const reader = !full && !!bearer && !!cmeta && cmeta.readers.some((r) => same(r.hash, sha(bearer)) && (!r.until || Date.parse(r.until) > now()));
        if (!full && !reader) {
          authLimit.hit(ip);
          return json(res, 401, { error: 'unauthorized' });
        }
        const writes = req.method !== 'GET' && req.method !== 'HEAD';
        if (writes && !full) return json(res, 403, { error: 'read-only token' });
        const feedFile = dir(chid, 'circles', cid, 'feed.json');
        if (caction === 'reader' && req.method === 'PUT') {
          const body = JSON.parse((await readBody(req)).toString('utf8') || '{}') as { token?: string; graceDays?: number };
          if (!body.token || body.token.length < 16) return json(res, 400, { error: 'token required' });
          const grace = Math.min(Math.max(Number(body.graceDays) || 0, 0), 30);
          const until = new Date(now() + grace * 86400000).toISOString();
          const old = (cmeta?.readers ?? []).filter((r) => (!r.until || Date.parse(r.until) > now()) && !same(r.hash, sha(body.token!)));
          const readers = [...(grace ? old.map((r) => ({ hash: r.hash, until: r.until && Date.parse(r.until) < Date.parse(until) ? r.until : until })) : []), { hash: sha(body.token) }];
          await fs.mkdir(dir(chid, 'circles', cid), { recursive: true });
          await fs.writeFile(dir(chid, 'circles', cid, 'meta.json'), JSON.stringify({ readers }));
          return json(res, 200, { ok: true });
        }
        if (caction === 'feed' && req.method === 'GET') {
          try {
            const body = await fs.readFile(feedFile);
            res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
            return res.end(body);
          } catch {
            return json(res, 404, { error: 'no feed' });
          }
        }
        if (caction === 'feed' && req.method === 'PUT') {
          const raw = (await readBody(req)).toString('utf8');
          if (raw.length > 2 * 1024 * 1024) return json(res, 413, { error: 'too large' });
          const env = JSON.parse(raw) as { v?: number; circle?: string; household?: string; version?: number; data?: unknown };
          if (env.v !== 1 || env.circle !== cid || env.household !== chid || !Number.isInteger(env.version) || typeof env.data !== 'string') return json(res, 400, { error: 'bad feed' });
          return withLock(`c:${chid}:${cid}`, async () => {
            try {
              const cur = JSON.parse(await fs.readFile(feedFile, 'utf8')) as { version: number };
              if (cur.version >= env.version!) return json(res, 409, { error: 'older feed' });
            } catch {
              /* 第一次發布 */
            }
            await fs.mkdir(path.dirname(feedFile), { recursive: true });
            await fs.writeFile(feedFile, raw);
            return json(res, 200, { ok: true });
          });
        }
        if (caction === 'feed' && req.method === 'DELETE') {
          await fs.rm(dir(chid, 'circles', cid), { recursive: true, force: true });
          return json(res, 200, { ok: true });
        }
        return json(res, 405, { error: 'method not allowed' });
      }
      const m = url.pathname.match(/^\/h\/([^/]+)\/(register|rotate|rotation|vector|batches|photos|snapshot)(?:\/([^/]+))?$/);
      if (!m) return json(res, 404, { error: 'not found' });
      const [, hid, action, arg] = m;
      if (!ID.test(hid)) return json(res, 400, { error: 'bad household id' });

      if (action === 'register' && req.method === 'POST') {
        if (!secretOk(req.headers['x-relay-secret'])) {
          authLimit.hit(ip);
          return json(res, 403, { error: 'admin secret required' });
        }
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
      if (!who) {
        authLimit.hit(ip);
        return json(res, 401, { error: 'unauthorized' });
      }
      const writes = req.method !== 'GET' && req.method !== 'HEAD';
      // 舊權杖不能寫入（換權杖另外處理：只接受重送同一次輪換）
      if (writes && who.kind !== 'full' && action !== 'rotate') return json(res, 403, { error: 'read-only token' });
      // 舊權杖只能讀批次、版本向量與輪換紀錄；快照與照片可能是新金鑰加密的，一律拒絕
      if (who.kind === 'read' && !['vector', 'batches', 'rotation', 'rotate'].includes(action)) return json(res, 403, { error: 'read-only token' });

      if (action === 'rotation' && req.method === 'GET') {
        const meta = (await readMeta(hid))!;
        return json(res, 200, { rotations: (meta.rotations ?? []).map(({ epoch, rotation }) => ({ epoch, rotation })) });
      }

      if (action === 'rotate' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}') as { token?: string; epoch?: number; rotation?: string };
        if (!body.token || body.token.length < 16) return json(res, 400, { error: 'token required' });
        if (body.epoch != null && (!Number.isInteger(body.epoch) || typeof body.rotation !== 'string' || !body.rotation)) return json(res, 400, { error: 'bad rotation' });
        const r = await withLock(hid, async () => {
          const meta = (await readMeta(hid))!;
          // 重送同一次輪換（換完權杖但 App 來不及存檔）：視為成功
          if (body.epoch != null && (meta.rotations ?? []).some((x) => x.epoch === body.epoch && x.rotation === body.rotation) && same(meta.tokenHash, sha(body.token!))) return null;
          if (!same(meta.tokenHash, sha(bearer))) return { status: 403, error: 'token changed' };
          const last = Math.max(0, ...(meta.rotations ?? []).map((x) => x.epoch));
          if (body.epoch != null && body.epoch <= last) return { status: 409, error: 'already rotated' };
          const until = new Date(Date.now() + 30 * 86400000).toISOString();
          const readOnly = [...(meta.readOnly ?? []).filter((x) => Date.parse(x.until) > Date.now()), { hash: meta.tokenHash, until, vector: await vector(hid) }];
          const rotations = body.epoch != null ? [...(meta.rotations ?? []), { epoch: body.epoch, rotation: body.rotation!, at: new Date().toISOString() }] : meta.rotations;
          await fs.writeFile(metaFile(hid), JSON.stringify({ ...meta, tokenHash: sha(body.token!), readOnly, ...(rotations ? { rotations } : {}) }));
          return null;
        });
        if (r) return json(res, r.status, { error: r.error });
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

      if (action === 'vector' && req.method === 'GET') {
        const v = await vector(hid);
        if (who.kind === 'read' && who.vector) for (const d of Object.keys(v)) v[d] = Math.min(v[d], who.vector[d] ?? 0);
        return json(res, 200, v);
      }

      if (action === 'batches' && req.method === 'GET') {
        const mine = JSON.parse(url.searchParams.get('vector') || '{}') as Record<string, number>;
        const wanted = (await listBatches(hid)).filter((b) => b.toSeq > (mine[b.device] ?? 0) && within(who, b.device, b.toSeq)).sort((a, b) => (a.device === b.device ? a.fromSeq - b.fromSeq : a.device < b.device ? -1 : 1));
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
    const ip = clientIp(req);
    const wait = requestLimit.hit(ip) || authLimit.blocked(ip);
    if (wait) {
      socket.write(`HTTP/1.1 429 Too Many Requests\r\nRetry-After: ${wait}\r\n\r\n`);
      return socket.destroy();
    }
    const m = url.pathname.match(/^\/h\/([^/]+)\/ws$/);
    if (!m || !(await authorized(m[1], url.searchParams.get('token')))) {
      authLimit.hit(ip);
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
