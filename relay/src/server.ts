import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify as cryptoVerify } from 'crypto';
import { promises as fs } from 'fs';
import { createServer, IncomingMessage, Server, ServerResponse } from 'http';
import * as path from 'path';
import { WebSocket, WebSocketServer } from 'ws';
import { countHouseholds, diskOf, fromLan, lanHost, pairCodes, setupPage } from './pairing';
import { RELAY_VERSION } from './version';

/**
 * 家裡自架同步中繼（管道 B）。
 * - 每個家庭一個資料夾：meta.json（權杖雜湊）、batches/<裝置>/<fromSeq>-<toSeq>.json、photos/<雜湊>
 * - 內容全部是 App 端用家庭金鑰加密過的密文；中繼只依裝置與流水號存放、列出
 * - 寫入後以 WebSocket 通知同家庭的其他裝置
 * - 親友圈（#95）：circles/<圈>/feed.json（圈金鑰加密的發布內容）、meta.json（唯讀權杖雜湊）
 * - 裝置簽章（#59）：meta.json 記各裝置的簽章公鑰（只有公鑰）；請求帶 X-Lairen-Device/Ts/Nonce/Sig 時驗證，
 *   家庭開啟「只接受簽章」後沒有簽章的請求一律 401（偷到權杖也用不了）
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
  /** 放在反向代理後面時才設 true：改用 X-Forwarded-For 的最後一個位址（代理加上的）當來源 IP */
  trustProxy?: boolean;
  /** #105 外出用的外網位址（例 Tailscale 的 https 網址）：放進配對 QR */
  publicUrl?: string;
  /** #105 設定網頁（/setup，只限家裡網路）；預設開啟 */
  setupPage?: boolean;
  /** #105-B 中繼代號（區網廣播與設定網頁顯示） */
  relayId?: string;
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

/** #59 簽章的時間差上限與 nonce 保存時間 */
export const SIG_SKEW_MS = 5 * 60 * 1000;
const SIG_HEADERS = ['x-lairen-device', 'x-lairen-ts', 'x-lairen-nonce', 'x-lairen-sig'] as const;
const PROOF_HEADER = 'x-lairen-proof';
const B64URL = /^[A-Za-z0-9_-]+$/;

/** 簽章字串（與 @home/shared canonicalRelayRequest 相同） */
export const canonical = (r: { method: string; path: string; bodyHash: string; ts: string; nonce: string; device: string }) =>
  `lairen-relay-v1\n${r.method.toUpperCase()}\n${r.path}\n${r.bodyHash}\n${r.ts}\n${r.nonce}\n${r.device}`;

/** P-256 未壓縮公鑰（base64url 65 bytes）；格式不對回傳 null */
function p256Key(pub: string) {
  try {
    if (!B64URL.test(pub)) return null;
    const b = Buffer.from(pub, 'base64url');
    if (b.length !== 65 || b[0] !== 4) return null;
    return createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b.subarray(1, 33).toString('base64url'), y: b.subarray(33).toString('base64url') }, format: 'jwk' });
  } catch {
    return null;
  }
}

/** ECDSA P-256 SHA-256，簽章為 r‖s 64 bytes（接受 high-S） */
export function verifyP256Sig(pub: string, msg: string, sig: string): boolean {
  const key = p256Key(pub);
  if (!key || !B64URL.test(sig)) return false;
  const s = Buffer.from(sig, 'base64url');
  if (s.length !== 64) return false;
  try {
    return cryptoVerify('sha256', Buffer.from(msg, 'utf8'), { key, dsaEncoding: 'ieee-p1363' }, s);
  } catch {
    return false;
  }
}

const ID = /^[A-Za-z0-9-]{8,64}$/;
const HASH = /^[a-f0-9]{64}$/;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
/** 權杖：16～512 字的字串（不是字串的值不可拿去算雜湊，會讓伺服器出錯） */
const tokenOk = (t: unknown): t is string => typeof t === 'string' && t.length >= 16 && t.length <= 512;
/** 版本向量：裝置 id → 非負整數；不是物件回傳 null，格式不對的項目略過（相容舊資料，也不會汙染原型） */
export function seqVector(v: unknown): Record<string, number> | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out: Record<string, number> = Object.create(null);
  for (const [k, n] of Object.entries(v)) if (k.length <= 128 && k !== '__proto__' && Number.isSafeInteger(n) && (n as number) >= 0) out[k] = n as number;
  return out;
}

export function createRelay(opts: RelayOptions): Server {
  const maxBody = opts.maxBodyBytes ?? 20 * 1024 * 1024;
  const now = opts.now ?? Date.now;
  const requestLimit = makeRateLimiter(opts.rateLimit?.requests ?? 1200, now);
  const authLimit = makeRateLimiter(opts.rateLimit?.authFailures ?? 30, now);
  const clientIp = (req: IncomingMessage) => {
    if (opts.trustProxy) {
      // 取最後一個：那是反向代理自己加上的來源位址；前面的是請求自己帶的，可以偽造（每次換一個就能躲過限流）
      const f = String(req.headers['x-forwarded-for'] ?? '').split(',').map((x) => x.trim()).filter(Boolean).pop();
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
  const pairs = pairCodes(now);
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
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
    res.end(body === undefined ? '' : JSON.stringify(body));
  };

  const bodies = new WeakMap<IncomingMessage, Promise<Buffer>>();
  /** 同一個請求只讀一次 body（簽章驗證與處理共用） */
  const readBody = (req: IncomingMessage) => {
    let b = bodies.get(req);
    if (!b) bodies.set(req, (b = readBodyRaw(req)));
    return b;
  };
  const readBodyRaw = (req: IncomingMessage) =>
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
    /** #59 已登記的裝置簽章公鑰（裝置 id → 公鑰） */
    devices?: Record<string, { pub: string; at: string; retiredUntil?: string; retiredVector?: Record<string, number> }>;
    /** #59 只接受簽章時自行登記、等家人核准的裝置 */
    pending?: Record<string, { pub: string; at: string }>;
    /** #59 只接受裝置簽章的請求 */
    signedOnly?: boolean;
  }
  /** 先寫暫存檔再改名（原子替換）：同時有請求在讀時不會讀到寫一半的檔案而被當成沒有這個家庭 */
  const writeMeta = async (hid: string, meta: Meta) => {
    const tmp = `${metaFile(hid)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(meta));
    await fs.rename(tmp, metaFile(hid));
  };

  /** 用過的 nonce（家庭 → nonce → 到期時間）；只放記憶體，重啟後靠時間差擋重放 */
  const nonces = new Map<string, Map<string, number>>();
  const useNonce = (hid: string, nonce: string): boolean => {
    const t = now();
    let m = nonces.get(hid);
    if (!m) nonces.set(hid, (m = new Map()));
    if (m.size > 5000) for (const [k, exp] of m) if (exp < t) m.delete(k);
    const exp = m.get(nonce);
    if (exp != null && exp >= t) return false;
    m.set(nonce, t + SIG_SKEW_MS * 2);
    return true;
  };

  type SigFields = { device: string; ts: string; nonce: string; sig: string };
  type SigResult = { kind: 'none' } | { kind: 'ok'; device: string; msg: string; retired?: boolean; retiredVector?: Record<string, number> } | { kind: 'unknown'; f: SigFields; msg: string } | { kind: 'fail'; error: string };
  /** 讀簽章標頭（或 WebSocket 查詢字串）並驗證；未登記的裝置回 unknown（交給登記端點用 body 內的公鑰驗證） */
  function checkSig(hid: string, meta: Meta, method: string, pathWithQuery: string, body: Buffer | null, given: Partial<SigFields>): SigResult {
    if (!given.device && !given.sig && !given.ts && !given.nonce) return { kind: 'none' };
    const f = given as SigFields;
    if (!f.device || !f.ts || !f.nonce || !f.sig || !ID.test(f.device) || !/^\d{1,16}$/.test(f.ts) || !/^[A-Za-z0-9_-]{16,64}$/.test(f.nonce)) return { kind: 'fail', error: 'bad signature' };
    if (Math.abs(now() - Number(f.ts)) > SIG_SKEW_MS) return { kind: 'fail', error: 'clock skew' };
    const msg = canonical({ method, path: pathWithQuery, bodyHash: createHash('sha256').update(body ?? Buffer.alloc(0)).digest('hex'), ts: f.ts, nonce: f.nonce, device: f.device });
    const reg = meta.devices?.[f.device];
    if (!reg) return { kind: 'unknown', f, msg };
    // #253 退役（家人移除）的裝置：期限內只能讀，過期當作已刪除
    const retired = !!reg.retiredUntil;
    if (retired && Date.parse(reg.retiredUntil!) <= now()) return { kind: 'fail', error: 'device retired' };
    if (!verifyP256Sig(reg.pub, msg, f.sig)) return { kind: 'fail', error: 'bad signature' };
    if (!useNonce(hid, f.nonce)) return { kind: 'fail', error: 'replayed' };
    return { kind: 'ok', device: f.device, msg, ...(retired ? { retired, retiredVector: reg.retiredVector ?? {} } : {}) };
  }
  /** #253 權杖證明：HMAC-SHA256(權杖雜湊, 簽章字串)；只在簽章字串可用（已驗證或交給登記端點驗證）時有效 */
  const proofOf = (tokenHash: string, msg: string) => createHmac('sha256', Buffer.from(tokenHash, 'hex')).update(msg, 'utf8').digest('hex');
  const proofMatches = (tokenHash: string, sig: SigResult, proof: string | undefined) =>
    !!proof && HASH.test(proof) && (sig.kind === 'ok' || sig.kind === 'unknown') && same(proofOf(tokenHash, sig.msg), proof);
  /** 依權杖證明判斷角色（與 role() 相同：目前權杖＝full；換權杖前的舊權杖＝read） */
  function proofRole(meta: Meta, sig: SigResult, proof: string | undefined): Role | null {
    if (proofMatches(meta.tokenHash, sig, proof)) return { kind: 'full' };
    const t = now();
    const r = (meta.readOnly ?? []).find((x) => Date.parse(x.until) > t && proofMatches(x.hash, sig, proof));
    return r ? { kind: 'read', vector: r.vector ?? null } : null;
  }
  /** 新權杖：舊版 App 送權杖本身，#253 起只送雜湊 */
  const newTokenHash = (b: { token?: unknown; tokenHash?: unknown }) => (typeof b.tokenHash === 'string' && HASH.test(b.tokenHash) ? b.tokenHash : tokenOk(b.token) ? sha(b.token) : null);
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
    const t = now();
    const r = (meta.readOnly ?? []).find((x) => same(x.hash, h) && Date.parse(x.until) > t);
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
        res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Relay-Secret, X-Relay-Pair, X-Lairen-Device, X-Lairen-Ts, X-Lairen-Nonce, X-Lairen-Sig, X-Lairen-Proof', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, HEAD, OPTIONS' });
        return res.end();
      }
      const ip = clientIp(req);
      const wait = requestLimit.hit(ip) || authLimit.blocked(ip);
      if (wait) return tooMany(res, wait);
      const url = new URL(req.url ?? '/', 'http://relay');
      if (url.pathname === '/health') return json(res, 200, { ok: true, name: '居家倉管同步中繼', version: RELAY_VERSION, features: ['token-proof'], ...(opts.relayId ? { id: opts.relayId } : {}), disk: await diskOf(opts.dataDir) });
      // #105 設定網頁：只限家裡網路直接連線（經過反向代理或通道的一律拒絕），每次開啟產生新的一次性配對碼
      if (url.pathname === '/setup' && req.method === 'GET') {
        if (opts.setupPage === false || !fromLan(req.socket.remoteAddress, req.headers)) return json(res, 403, { error: 'setup page is LAN only' });
        const host = lanHost(req.headers.host);
        const p = host ? pairs.issue() : null;
        const html = await setupPage({ relayId: opts.relayId, host, publicUrl: opts.publicUrl, code: p?.code ?? null, exp: p?.exp ?? null, disk: await diskOf(opts.dataDir), households: await countHouseholds(opts.dataDir) });
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:" });
        return res.end(html);
      }
      // ── 親友圈（#95）：/c/<家庭>/<圈>/feed（發布內容）、/c/<家庭>/<圈>/reader（唯讀權杖）
      // 寫入＝這個家庭目前的完整同步權杖；讀取發布內容＝完整權杖或圈唯讀權杖；唯讀權杖不能寫入
      const cm = url.pathname.match(/^\/c\/([^/]+)\/([^/]+)\/(feed|reader)$/);
      if (cm) {
        const [, chid, cid, caction] = cm;
        if (!ID.test(chid) || !ID.test(cid)) return json(res, 400, { error: 'bad id' });
        const bearer = (req.headers.authorization ?? '').replace(/^Bearer /, '');
        const writes = req.method !== 'GET' && req.method !== 'HEAD';
        const cmeta0 = await readMeta(chid);
        const sigIn = Object.fromEntries(SIG_HEADERS.map((h) => [h.slice(9), typeof req.headers[h] === 'string' ? (req.headers[h] as string) : undefined])) as Partial<SigFields>;
        const cproof = typeof req.headers[PROOF_HEADER] === 'string' ? (req.headers[PROOF_HEADER] as string) : undefined;
        const fullByToken = !!bearer && (await role(chid, bearer))?.kind === 'full';
        // 簽章驗證會用掉 nonce：只在自家請求（完整權杖或 #253 權杖證明）時驗一次
        const csig0 = cmeta0 && (fullByToken || cproof) ? checkSig(chid, cmeta0, req.method ?? 'GET', req.url ?? url.pathname, writes ? await readBody(req) : null, sigIn) : null;
        // #253 自家裝置可用權杖證明代替權杖本身（要有已登記裝置的簽章）
        const full = fullByToken || (!bearer && !!cmeta0 && !!csig0 && csig0.kind === 'ok' && proofMatches(cmeta0.tokenHash, csig0, cproof));
        const cmeta = await readCircleMeta(chid, cid);
        const reader = !full && !!bearer && !!cmeta && cmeta.readers.some((r) => same(r.hash, sha(bearer)) && (!r.until || Date.parse(r.until) > now()));
        if (!full && !reader) {
          authLimit.hit(ip);
          return json(res, 401, { error: 'unauthorized' });
        }
        if (writes && !full) return json(res, 403, { error: 'read-only token' });
        // #59 完整權杖也要遵守裝置簽章（否則偷到權杖可改圈的唯讀權杖、刪發布內容）；別家的圈唯讀權杖不簽
        if (full) {
          const csig = csig0!;
          if (csig.kind === 'fail' || csig.kind === 'unknown') {
            authLimit.hit(ip);
            return json(res, 401, { error: csig.kind === 'fail' ? csig.error : cmeta0!.pending?.[csig.f.device] ? 'device pending' : 'unknown device' });
          }
          if (cmeta0!.signedOnly && csig.kind !== 'ok') return json(res, 401, { error: 'signature required' });
          if (csig.kind === 'ok' && csig.retired) return json(res, 403, { error: 'device retired' });
        }
        const feedFile = dir(chid, 'circles', cid, 'feed.json');
        if (caction === 'reader' && req.method === 'PUT') {
          const body = JSON.parse((await readBody(req)).toString('utf8') || '{}') as { token?: string; tokenHash?: string; graceDays?: number };
          const rh = newTokenHash(body);
          if (!rh) return json(res, 400, { error: 'token required' });
          const grace = Math.min(Math.max(Number(body.graceDays) || 0, 0), 30);
          const until = new Date(now() + grace * 86400000).toISOString();
          const old = (cmeta?.readers ?? []).filter((r) => (!r.until || Date.parse(r.until) > now()) && !same(r.hash, rh));
          const readers = [...(grace ? old.map((r) => ({ hash: r.hash, until: r.until && Date.parse(r.until) < Date.parse(until) ? r.until : until })) : []), { hash: rh }];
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
      // #59 核准待登記的裝置：POST /h/<家庭>/devices/<裝置>/approve（要由已登記的裝置簽章）
      const ap = url.pathname.match(/^\/h\/([^/]+)\/devices\/([^/]+)\/approve$/);
      const m = ap ? [ap[0], ap[1], 'approve', ap[2]] : url.pathname.match(/^\/h\/([^/]+)\/(register|rotate|rotation|vector|batches|photos|snapshot|devices|policy)(?:\/([^/]+))?$/);
      if (!m) return json(res, 404, { error: 'not found' });
      const [, hid, action, arg] = m;
      if (!ID.test(hid)) return json(res, 400, { error: 'bad household id' });

      if (action === 'register' && req.method === 'POST') {
        // #105 一次性配對碼可代替管理密碼（用一次就失效）
        const pair = req.headers['x-relay-pair'];
        if (pair !== undefined ? !pairs.consume(pair) : !secretOk(req.headers['x-relay-secret'])) {
          authLimit.hit(ip);
          return json(res, 403, { error: 'admin secret required' });
        }
        const th = newTokenHash(JSON.parse((await readBody(req)).toString('utf8') || '{}') as { token?: string; tokenHash?: string });
        if (!th) return json(res, 400, { error: 'token required' });
        await fs.mkdir(opts.dataDir, { recursive: true });
        try {
          await fs.mkdir(dir(hid), { recursive: false });
        } catch {
          // 已存在：同一組權杖重送視為成功
          const cur = await readMeta(hid);
          return cur && same(cur.tokenHash, th) ? json(res, 200, { ok: true }) : json(res, 409, { error: 'household exists' });
        }
        await fs.writeFile(dir(hid, 'meta.json'), JSON.stringify({ tokenHash: th, createdAt: new Date().toISOString() }));
        return json(res, 201, { ok: true });
      }

      const bearer = (req.headers.authorization ?? '').replace(/^Bearer /, '');
      const proof = typeof req.headers[PROOF_HEADER] === 'string' ? (req.headers[PROOF_HEADER] as string) : undefined;
      const meta0 = await readMeta(hid);
      const byToken = bearer ? await role(hid, bearer) : null;
      // 權杖錯誤先擋（不驗簽章、不用掉 nonce）；#253 沒帶權杖時看權杖證明
      if (!meta0 || (bearer ? !byToken : !proof)) {
        authLimit.hit(ip);
        return json(res, 401, { error: 'unauthorized' });
      }
      const writes = req.method !== 'GET' && req.method !== 'HEAD';
      // #59 裝置簽章：有帶就驗證（錯了直接拒絕，不退回只用權杖）；家庭只接受簽章時一定要有
      const rawBody = writes ? await readBody(req) : null;
      const sigIn = Object.fromEntries(SIG_HEADERS.map((h) => [h.slice(9), typeof req.headers[h] === 'string' ? (req.headers[h] as string) : undefined])) as Partial<SigFields>;
      const sig = checkSig(hid, meta0, req.method ?? 'GET', req.url ?? url.pathname, rawBody, sigIn);
      // #253 權杖證明綁在簽章字串上（含時間與 nonce），被看到也不能重用
      // 沒帶權杖時簽章錯誤先回原因（沒有有效簽章就無法驗證權杖證明）
      if (!bearer && sig.kind === 'fail') {
        authLimit.hit(ip);
        return json(res, 401, { error: sig.error });
      }
      let who = byToken ?? proofRole(meta0, sig, proof);
      if (!who) {
        authLimit.hit(ip);
        return json(res, 401, { error: 'unauthorized' });
      }
      if (sig.kind === 'fail') {
        authLimit.hit(ip);
        return json(res, 401, { error: sig.error });
      }
      // #253 退役的裝置只能讀（讓它收到自己被移除的紀錄）；拿到目前權杖也一樣
      const retired = sig.kind === 'ok' && !!sig.retired;
      // 退役裝置只看得到退役當下凍結的批次：沒換權杖（只換個人帳金鑰）時它還拿著目前的權杖，也不能讀之後的新資料
      if (retired && sig.kind === 'ok') {
        const rv = sig.retiredVector ?? {};
        const wv = who.kind === 'read' ? who.vector : null;
        who = { kind: 'read', vector: wv ? Object.fromEntries(Object.keys(rv).map((d) => [d, Math.min(rv[d], wv[d] ?? 0)])) : rv };
      }
      const reRegister = action === 'devices' && !arg && req.method === 'POST';
      if (retired && !reRegister && (writes || action === 'devices' || action === 'policy' || action === 'approve' || action === 'snapshot' || action === 'photos')) return json(res, 403, { error: 'device retired' });
      /** 這個請求是否持有某份 meta 的目前權杖（換權杖在鎖內用最新的 meta 再確認一次） */
      const holdsCurrent = (meta: Meta) => (bearer ? same(meta.tokenHash, sha(bearer)) : proofMatches(meta.tokenHash, sig, proof));
      const selfRegister = action === 'devices' && !arg && req.method === 'POST' && sig.kind === 'unknown';
      if (sig.kind === 'unknown' && !selfRegister) {
        authLimit.hit(ip);
        return json(res, 401, { error: meta0.pending?.[sig.f.device] ? 'device pending' : 'unknown device' });
      }
      if (meta0.signedOnly && sig.kind !== 'ok' && !selfRegister) return json(res, 401, { error: 'signature required' });
      // 舊權杖不能寫入（換權杖另外處理：只接受重送同一次輪換）；#253 已登記的裝置重送自己的登記例外（App 重開會重送，handler 內只當確認）
      if (writes && who.kind !== 'full' && action !== 'rotate' && !(reRegister && (sig.kind === 'ok' || sig.kind === 'unknown'))) return json(res, 403, { error: 'read-only token' });
      // 舊權杖只能讀批次、版本向量與輪換紀錄；快照與照片可能是新金鑰加密的，一律拒絕
      if (who.kind === 'read' && !['vector', 'batches', 'rotation', 'rotate'].includes(action) && !(reRegister && (sig.kind === 'ok' || sig.kind === 'unknown'))) return json(res, 403, { error: 'read-only token' });

      if (action === 'approve' && req.method === 'POST') {
        if (sig.kind !== 'ok') return json(res, 401, { error: 'signature required' });
        const r = await withLock(hid, async () => {
          const meta = (await readMeta(hid))!;
          const p = meta.pending?.[arg!];
          if (!p) return false;
          const pending = { ...(meta.pending ?? {}) };
          delete pending[arg!];
          await writeMeta(hid, { ...meta, devices: { ...(meta.devices ?? {}), [arg!]: { pub: p.pub, at: new Date(now()).toISOString() } }, pending });
          return true;
        });
        return r ? json(res, 200, { ok: true }) : json(res, 404, { error: 'not pending' });
      }

      // ── #59 裝置公鑰登記與「只接受簽章」 ──
      if (action === 'devices' || action === 'policy') {
        const signed = sig.kind === 'ok' && !sig.retired;
        const r = await withLock(hid, async (): Promise<[number, unknown]> => {
          const meta = (await readMeta(hid))!;
          const devices = { ...(meta.devices ?? {}) };
          const pending = { ...(meta.pending ?? {}) };
          const at = new Date(now()).toISOString();
          if (action === 'policy' && req.method === 'PUT') {
            // 要由已登記的裝置簽章才能改：只有權杖的人關不掉，也開不了（開了會把自己鎖在外面）
            if (!signed) return [401, { error: 'signature required' }];
            const body = JSON.parse(rawBody!.toString('utf8') || '{}') as { signedOnly?: unknown };
            if (typeof body.signedOnly !== 'boolean') return [400, { error: 'signedOnly required' }];
            await writeMeta(hid, { ...meta, signedOnly: body.signedOnly });
            return [200, { ok: true, signedOnly: body.signedOnly }];
          }
          if (action === 'devices' && !arg && req.method === 'GET') {
            const list = (o: Record<string, { pub: string; at: string; retiredUntil?: string }>) => Object.entries(o).filter(([, v]) => !v.retiredUntil).map(([deviceId, v]) => ({ deviceId, pub: v.pub, at: v.at }));
            return [200, { signedOnly: !!meta.signedOnly, devices: list(devices), pending: list(pending) }];
          }
          if (action === 'devices' && !arg && req.method === 'POST') {
            const body = JSON.parse(rawBody!.toString('utf8') || '{}') as { deviceId?: string; pub?: string };
            if (typeof body.deviceId !== 'string' || !ID.test(body.deviceId) || typeof body.pub !== 'string' || !p256Key(body.pub)) return [400, { error: 'bad device' }];
            // #253 退役的裝置不能改公鑰、也不能被代為登記回來（要重新加入請用新的裝置 id）；
            // 同一把公鑰重送登記照樣回「已登記」（App 重開會重送），實際上仍只能讀
            const ret = devices[body.deviceId]?.retiredUntil ? devices[body.deviceId] : null;
            // 舊權杖（唯讀）：只能確認自己的登記，不能改任何裝置
            if (who.kind !== 'full' && !ret) {
              if (sig.kind === 'ok' && sig.device === body.deviceId && devices[body.deviceId]?.pub === body.pub) return [200, { ok: true, status: 'registered' }];
              // 換權杖時還沒登記過的家人裝置（離線、剛更新 App）：可以用舊權杖自行登記，才拿得到新權杖；
              // 只限沒被登記過的裝置 id（不能蓋掉別台），只接受簽章時照樣進待核准；之後的請求角色仍由權杖決定（舊權杖＝唯讀）
              if (sig.kind !== 'unknown' || sig.f.device !== body.deviceId || devices[body.deviceId] || !verifyP256Sig(body.pub, sig.msg, sig.f.sig)) return [403, { error: 'read-only token' }];
              if (!useNonce(hid, sig.f.nonce)) return [401, { error: 'replayed' }];
              if (meta.signedOnly) {
                pending[body.deviceId] = { pub: body.pub, at };
                await writeMeta(hid, { ...meta, pending });
                return [202, { ok: true, status: 'pending' }];
              }
              devices[body.deviceId] = { pub: body.pub, at };
              delete pending[body.deviceId];
              await writeMeta(hid, { ...meta, devices, pending });
              return [200, { ok: true, status: 'registered' }];
            }
            if (ret) return !signed && sig.kind === 'unknown' ? [403, { error: 'device retired' }] : ret.pub === body.pub && sig.kind === 'ok' && sig.device === body.deviceId ? [200, { ok: true, status: 'registered' }] : [403, { error: 'device retired' }];
            if (signed) {
              // 重送自己同一把公鑰（App 重開都會送）：不用重寫
              if (devices[body.deviceId]?.pub === body.pub && !pending[body.deviceId]) return [200, { ok: true, status: 'registered' }];
              // 已登記的裝置代為登記（核准）：直接生效
              devices[body.deviceId] = { pub: body.pub, at };
              delete pending[body.deviceId];
              await writeMeta(hid, { ...meta, devices, pending });
              return [200, { ok: true, status: 'registered' }];
            }
            // 自行登記：請求要由這把公鑰自己簽，而且是同一台裝置
            if (sig.kind !== 'unknown' || sig.f.device !== body.deviceId || !verifyP256Sig(body.pub, sig.msg, sig.f.sig)) return [401, { error: 'bad signature' }];
            if (!useNonce(hid, sig.f.nonce)) return [401, { error: 'replayed' }];
            if (meta.signedOnly) {
              if (devices[body.deviceId]?.pub === body.pub) return [200, { ok: true, status: 'registered' }];
              pending[body.deviceId] = { pub: body.pub, at };
              await writeMeta(hid, { ...meta, pending });
              return [202, { ok: true, status: 'pending' }];
            }
            devices[body.deviceId] = { pub: body.pub, at };
            delete pending[body.deviceId];
            await writeMeta(hid, { ...meta, devices, pending });
            return [200, { ok: true, status: 'registered' }];
          }
          const am = arg ? /^([A-Za-z0-9-]{8,64})$/.exec(arg) : null;
          if (action === 'devices' && am && req.method === 'DELETE') {
            // #253 ?retire=1（家人移除成員或裝置時）：保留 30 天只能讀，讓它收到自己被移除的紀錄；過期的退役裝置順便清掉
            const t = now();
            for (const [id, v] of Object.entries(devices)) if (v.retiredUntil && Date.parse(v.retiredUntil) <= t) delete devices[id];
            if (url.searchParams.get('retire') === '1' && devices[am[1]]) devices[am[1]] = devices[am[1]].retiredUntil ? devices[am[1]] : { ...devices[am[1]], retiredUntil: new Date(t + 30 * 86400000).toISOString(), retiredVector: await vector(hid) };
            else delete devices[am[1]];
            delete pending[am[1]];
            await writeMeta(hid, { ...meta, devices, pending });
            return [200, { ok: true }];
          }
          return [405, { error: 'method not allowed' }];
        });
        return json(res, r[0], r[1]);
      }

      if (action === 'rotation' && req.method === 'GET') {
        const meta = (await readMeta(hid))!;
        return json(res, 200, { rotations: (meta.rotations ?? []).map(({ epoch, rotation }) => ({ epoch, rotation })) });
      }

      if (action === 'rotate' && req.method === 'POST') {
        const body = JSON.parse(rawBody!.toString('utf8') || '{}') as { token?: string; tokenHash?: string; epoch?: number; rotation?: string };
        const nh = newTokenHash(body);
        if (!nh) return json(res, 400, { error: 'token required' });
        if (body.epoch != null && (!Number.isInteger(body.epoch) || typeof body.rotation !== 'string' || !body.rotation)) return json(res, 400, { error: 'bad rotation' });
        const r = await withLock(hid, async () => {
          const meta = (await readMeta(hid))!;
          // 重送同一次輪換（換完權杖但 App 來不及存檔）：視為成功
          if (body.epoch != null && (meta.rotations ?? []).some((x) => x.epoch === body.epoch && x.rotation === body.rotation) && same(meta.tokenHash, nh)) return null;
          if (!holdsCurrent(meta)) return { status: 403, error: 'token changed' };
          const last = Math.max(0, ...(meta.rotations ?? []).map((x) => x.epoch));
          if (body.epoch != null && body.epoch <= last) return { status: 409, error: 'already rotated' };
          const until = new Date(now() + 30 * 86400000).toISOString();
          const readOnly = [...(meta.readOnly ?? []).filter((x) => Date.parse(x.until) > now()), { hash: meta.tokenHash, until, vector: await vector(hid) }];
          const rotations = body.epoch != null ? [...(meta.rotations ?? []), { epoch: body.epoch, rotation: body.rotation!, at: new Date().toISOString() }] : meta.rotations;
          await writeMeta(hid, { ...meta, tokenHash: nh, readOnly, ...(rotations ? { rotations } : {}) });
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
          const sum = (v: unknown) => Object.values(seqVector(v) ?? {}).reduce((a, b) => a + b, 0);
          let cur: { vector: Record<string, number> } | null = null;
          try {
            cur = JSON.parse(await fs.readFile(file, 'utf8'));
          } catch {
            /* 沒有舊快照 */
          }
          if (!snap || !seqVector(snap.vector) || typeof snap.data !== 'string') return json(res, 400, { error: 'bad snapshot' });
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
        const mine = seqVector(JSON.parse(url.searchParams.get('vector') || '{}'));
        if (!mine) return json(res, 400, { error: 'bad vector' });
        const wanted = (await listBatches(hid)).filter((b) => b.toSeq > (mine[b.device] ?? 0) && within(who, b.device, b.toSeq)).sort((a, b) => (a.device === b.device ? a.fromSeq - b.fromSeq : a.device < b.device ? -1 : 1));
        const out: Envelope[] = [];
        for (const b of wanted) out.push(JSON.parse(await fs.readFile(b.file, 'utf8')) as Envelope);
        return json(res, 200, out);
      }

      if (action === 'batches' && req.method === 'POST') {
        const list = JSON.parse((await readBody(req)).toString('utf8')) as Envelope[];
        if (!Array.isArray(list)) return json(res, 400, { error: 'array expected' });
        for (const e of list) {
          if (!e || typeof e !== 'object' || typeof e.device !== 'string' || !ID.test(e.device) || !Number.isInteger(e.fromSeq) || !Number.isInteger(e.toSeq) || e.fromSeq < 1 || e.toSeq < e.fromSeq || typeof e.data !== 'string') {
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
      // 格式錯誤的 JSON 是請求的問題：回 400，不寫進錯誤紀錄（避免被灌爆）
      const status = e instanceof SyntaxError ? 400 : ((e as { status?: number }).status ?? 500);
      if (status === 500) console.error(e);
      if (res.headersSent) return res.destroy();
      return json(res, status, { error: status === 413 ? 'too large' : status === 400 ? 'bad request' : 'server error' });
    }
  });

  // 用戶端只需要接收通知、不需要送東西：限制訊息大小（預設 100 MB 會被拿來吃光記憶體）
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  server.on('upgrade', async (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://relay');
    const ip = clientIp(req);
    const wait = requestLimit.hit(ip) || authLimit.blocked(ip);
    if (wait) {
      socket.write(`HTTP/1.1 429 Too Many Requests\r\nRetry-After: ${wait}\r\n\r\n`);
      return socket.destroy();
    }
    const m = url.pathname.match(/^\/h\/([^/]+)\/ws$/);
    const meta = m && ID.test(m[1]) ? await readMeta(m[1]) : null;
    // #59 簽章放在查詢字串（簽的路徑是 /h/<家庭>/ws，不含查詢字串）
    const q = (k: string) => url.searchParams.get(k) ?? undefined;
    const sig = m && meta ? checkSig(m[1], meta, 'GET', url.pathname, null, { device: q('device'), ts: q('ts'), nonce: q('nonce'), sig: q('sig') }) : { kind: 'fail' as const, error: 'unauthorized' };
    const sigOk = sig.kind === 'ok' || (sig.kind === 'none' && !meta?.signedOnly);
    // #253 權杖本身（舊版）或權杖證明（要有已登記裝置的簽章）
    const wsToken = url.searchParams.get('token');
    const holds = m && meta ? (wsToken ? await authorized(m[1], wsToken) : proofMatches(meta.tokenHash, sig, q('proof'))) : false;
    if (!m || !sigOk || !holds) {
      authLimit.hit(ip);
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const hid = m[1];
      const room = rooms.get(hid) ?? rooms.set(hid, new Set()).get(hid)!;
      room.add(ws);
      ws.on('close', () => room.delete(ws));
      ws.on('error', () => ws.terminate());
      ws.send(JSON.stringify({ type: 'ready' }));
    });
  });
  server.on('close', () => wss.close());
  return server;
}
