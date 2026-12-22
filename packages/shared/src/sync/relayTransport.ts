import type { Envelope, SnapshotEnvelope, Transport } from './engine';
import { relayTokenHash, signRelayRequest, type RelaySigner } from './relaySign';
import { markRelayActive, parseRelayHealth, relayActiveUrl, relayCandidates, type RelayHealth } from './relayPairing';
import { trimTrailing } from '../trim';

/**
 * 管道 B：家裡自架的同步中繼。中繼只存加密批次與照片，不理解內容。
 * 使用全域 fetch（手機、網頁、Node 22 都有）。
 */
export class RelayError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

export interface RelayCfg {
  url: string;
  token: string;
  householdId: string;
  /** #59 裝置簽章：有的話每個請求都簽 */
  sign?: RelaySigner | null;
}

const relayPath = (cfg: RelayCfg, path: string) => `/h/${encodeURIComponent(cfg.householdId)}${path}`;
const relayBase = (cfg: RelayCfg) => relayActiveUrl(cfg.url);

/** 送出（有簽章設定就簽：路徑從 /h/ 開始，反向代理去掉前綴後中繼看到的一樣） */
async function relayFetch(f: typeof fetch, cfg: RelayCfg, path: string, init: RequestInit = {}): Promise<Response> {
  const full = relayPath(cfg, path);
  // #105 區網／外網位址：連不上時試另一個（每次重新簽章，nonce 不重複）
  for (const base of relayCandidates(cfg.url)) {
    // #253 中繼支援權杖證明：不送權杖本身
    const proof = !!cfg.sign?.proof;
    const sig = cfg.sign ? await signRelayRequest(cfg.sign, init.method ?? 'GET', full, (init.body as Uint8Array | string | undefined) ?? null, Date.now(), undefined, proof ? cfg.token : undefined) : {};
    try {
      const res = await f(base + full, { ...init, headers: { ...(proof ? {} : { Authorization: `Bearer ${cfg.token}` }), ...sig, ...((init.headers as Record<string, string>) ?? {}) } });
      markRelayActive(cfg.url, base);
      return res;
    } catch {
      /* 試下一個位址 */
    }
  }
  throw new RelayError('連不上同步伺服器', 0);
}

/** 中繼回 401 的原因：signature required＝家庭只接受簽章、unknown device／pending＝這台還沒登記或等家人核准 */
async function authError(res: Response): Promise<RelayError> {
  let code = '';
  try { code = String(((await res.clone().json()) as { error?: string }).error ?? ''); } catch { /* 不是 JSON */ }
  if (code === 'token disabled') return new RelayError('家裡的伺服器已停用權杖，請更新 App', res.status);
  if (code === 'signature required') return new RelayError('家裡的伺服器只接受裝置簽章，請更新 App 或請家人核准這台裝置', res.status);
  if (code === 'device pending') return new RelayError('這台裝置等待家人核准後才能同步', res.status);
  if (code === 'device retired') return new RelayError('這台裝置已被移出這個家庭', res.status);
  if (code === 'unknown device') return new RelayError('這台裝置不在家裡伺服器的名單上（可能已被家人移除，或要請家人重新核准）', res.status);
  if (code === 'bad signature' || code === 'clock skew' || code === 'replayed') return new RelayError(code === 'clock skew' ? '手機時間和伺服器差太多，請校正時間' : '同步伺服器不認得這台裝置的簽章', res.status);
  return new RelayError('同步伺服器拒絕存取，請確認邀請碼', res.status);
}

export function relayTransport(cfg: RelayCfg, f: typeof fetch = fetch): Transport {
  const call = async (path: string, init: RequestInit = {}) => {
    const res = await relayFetch(f, cfg, path, init);
    if (res.status === 401 || res.status === 403) throw await authError(res);
    if (res.status === 429) throw new RelayError('同步太頻繁，請稍後再試', 429);
    return res;
  };
  return {
    async vector() {
      const r = await call('/vector');
      if (!r.ok) throw new RelayError('同步伺服器錯誤', r.status);
      return (await r.json()) as Record<string, number>;
    },
    async pull(mine) {
      const r = await call(`/batches?vector=${encodeURIComponent(JSON.stringify(mine))}`);
      if (!r.ok) throw new RelayError('同步伺服器錯誤', r.status);
      return (await r.json()) as Envelope[];
    },
    async push(envelopes) {
      const r = await call('/batches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(envelopes) });
      if (!r.ok) throw new RelayError('同步伺服器錯誤', r.status);
    },
    async hasPhoto(hash) {
      const r = await call(`/photos/${hash}`, { method: 'HEAD' });
      return r.ok;
    },
    async putPhoto(hash, sealed) {
      const r = await call(`/photos/${hash}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: sealed as unknown as BodyInit });
      if (!r.ok) throw new RelayError('照片上傳失敗', r.status);
    },
    async getSnapshot() {
      const r = await call('/snapshot');
      if (r.status === 404) return null;
      if (!r.ok) throw new RelayError('同步伺服器錯誤', r.status);
      return (await r.json()) as SnapshotEnvelope;
    },
    async putSnapshot(s) {
      const r = await call('/snapshot', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) });
      if (!r.ok && r.status !== 409) throw new RelayError('快照上傳失敗', r.status);
    },
    async getPhoto(hash) {
      const r = await call(`/photos/${hash}`);
      if (r.status === 404) return null;
      if (!r.ok) throw new RelayError('照片下載失敗', r.status);
      return new Uint8Array(await r.arrayBuffer());
    },
  };
}

/**
 * 換權杖（移除成員或裝置並換家庭金鑰時）：只有目前的完整權杖能換；
 * 舊權杖之後不能寫入，30 天內只能讀換權杖當下已有的批次（讓還沒換的家人拿到新金鑰封裝）。
 * 帶 epoch／rotation 時，中繼記下採用的輪換；同一版本已被別台換過會回 409。
 */
export async function rotateRelayToken(cfg: RelayCfg, newToken: string, f: typeof fetch = fetch, meta?: { epoch: number; rotation: string }) {
  // #253 支援權杖證明的中繼只收新權杖的雜湊（權杖本身不經網路）
  const tok = cfg.sign?.proof ? { tokenHash: relayTokenHash(newToken) } : { token: newToken };
  const res = await relayFetch(f, cfg, '/rotate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...tok, ...(meta ?? {}) }) });
  if (res.status === 409) throw new RelayError('另一台裝置剛好也在換金鑰', 409);
  if (!res.ok) throw new RelayError(res.status === 401 || res.status === 403 ? '沒有權限更換權杖' : '更換權杖失敗', res.status);
}

/** 中繼採用的輪換紀錄（版本 → rotation）；舊權杖也讀得到 */
export async function relayRotations(cfg: RelayCfg, f: typeof fetch = fetch): Promise<Record<number, string>> {
  const res = await relayFetch(f, cfg, '/rotation');
  if (!res.ok) throw new RelayError('同步伺服器錯誤', res.status);
  const body = (await res.json()) as { rotations?: Array<{ epoch: number; rotation: string }> };
  return Object.fromEntries((body.rotations ?? []).map((r) => [r.epoch, r.rotation]));
}

/** 第一次設定：在中繼登記家庭（自架伺服器可設定管理密碼）；hashOnly＝中繼支援權杖證明，只送權杖雜湊（#253） */
export async function registerHousehold(url: string, householdId: string, token: string, adminSecret?: string, f: typeof fetch = fetch, pairCode?: string, hashOnly = false) {
  let res: Response;
  try {
    res = await f(`${trimTrailing(url, '/')}/h/${encodeURIComponent(householdId)}/register`, {
      method: 'POST',
      // #105 掃中繼設定網頁的 QR：用一次性配對碼代替管理密碼
      headers: { 'Content-Type': 'application/json', ...(adminSecret ? { 'X-Relay-Secret': adminSecret } : {}), ...(pairCode ? { 'X-Relay-Pair': pairCode } : {}) },
      body: JSON.stringify(hashOnly ? { tokenHash: relayTokenHash(token) } : { token }),
    });
  } catch {
    throw new RelayError('連不上同步伺服器，請確認網址與網路', 0);
  }
  if (res.status === 403) throw new RelayError(pairCode ? '配對碼不正確或已過期，請重新整理中繼的設定網頁' : '伺服器管理密碼不正確', 403);
  if (res.status === 429) throw new RelayError('嘗試太多次，請稍後再試', 429);
  if (res.status === 409) throw new RelayError('這個家庭已在伺服器登記過', 409);
  if (!res.ok) throw new RelayError('登記失敗', res.status);
}

/** 即時通知網址（WebSocket）；有簽章設定時把簽章放在查詢字串（簽的路徑是 /h/<家庭>/ws）；#253 支援權杖證明時不帶權杖 */
export async function relayWsUrl(cfg: RelayCfg): Promise<string> {
  const proof = !!cfg.sign?.proof;
  const base = `${relayBase(cfg).replace(/^http/, 'ws')}${relayPath(cfg, '/ws')}${proof ? '' : `?token=${encodeURIComponent(cfg.token)}`}`;
  if (!cfg.sign) return base;
  const h = await signRelayRequest(cfg.sign, 'GET', relayPath(cfg, '/ws'), null, Date.now(), undefined, proof ? cfg.token : undefined);
  return `${base}${proof ? '?' : '&'}${Object.entries(h).map(([k, v]) => `${k.replace('x-lairen-', '')}=${encodeURIComponent(v)}`).join('&')}`;
}

// ── #59 裝置簽章：中繼上的裝置公鑰與「只接受簽章」 ─────────────────
export interface RelayDeviceList {
  signedOnly: boolean;
  devices: Array<{ deviceId: string; pub: string; at: string }>;
  /** 只接受簽章時，自行登記、等家人核准的裝置 */
  pending: Array<{ deviceId: string; pub: string; at: string }>;
}

async function relayJson<T>(f: typeof fetch, cfg: RelayCfg, path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> {
  const res = await relayFetch(f, cfg, path, init);
  if (res.status === 401 || res.status === 403) throw await authError(res);
  if (res.status === 409) throw new RelayError('這台裝置已用另一把金鑰登記，請家人在已核准的裝置上移除後再試', 409);
  if (!res.ok) throw new RelayError('同步伺服器錯誤', res.status);
  return { status: res.status, body: (await res.json().catch(() => ({}))) as T };
}

export async function relayDevices(cfg: RelayCfg, f: typeof fetch = fetch): Promise<RelayDeviceList> {
  const r = await relayJson<Partial<RelayDeviceList>>(f, cfg, '/devices');
  return { signedOnly: !!r.body.signedOnly, devices: r.body.devices ?? [], pending: r.body.pending ?? [] };
}

/**
 * 登記裝置簽章公鑰：請求由要登記的那把金鑰自己簽（證明持有私鑰）→ 未開「只接受簽章」時直接生效；
 * 已開啟時進入待核准（pending）。由已登記的裝置代為登記（例：核准）則直接生效。
 */
export async function registerRelayDevice(cfg: RelayCfg, device: { deviceId: string; pub: string }, f: typeof fetch = fetch): Promise<'registered' | 'pending'> {
  const r = await relayJson<{ status?: string }>(f, cfg, '/devices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(device) });
  return r.status === 202 ? 'pending' : 'registered';
}

export async function approveRelayDevice(cfg: RelayCfg, deviceId: string, f: typeof fetch = fetch): Promise<void> {
  await relayJson(f, cfg, `/devices/${encodeURIComponent(deviceId)}/approve`, { method: 'POST' });
}

/** retire（#253，家人移除成員或裝置時）：中繼保留 30 天只能讀，讓那台收到自己被移除的紀錄；沒給就立刻刪除 */
export async function removeRelayDevice(cfg: RelayCfg, deviceId: string, f: typeof fetch = fetch, opts?: { retire?: boolean }): Promise<void> {
  await relayJson(f, cfg, `/devices/${encodeURIComponent(deviceId)}${opts?.retire ? '?retire=1' : ''}`, { method: 'DELETE' });
}

/** 家庭的「只接受簽章」（要由已登記的裝置簽章才能改，偷到權杖也關不掉） */
export async function setRelaySignedOnly(cfg: RelayCfg, signedOnly: boolean, f: typeof fetch = fetch): Promise<void> {
  await relayJson(f, cfg, '/policy', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ signedOnly }) });
}

/** #105 中繼健康檢查（版本、剩餘空間）；連不上回 null */
export async function relayHealth(url: string, f: typeof fetch = fetch): Promise<RelayHealth | null> {
  for (const base of relayCandidates(url)) {
    try {
      const r = await f(`${base}/health`);
      if (!r.ok) continue;
      markRelayActive(url, base);
      return parseRelayHealth(await r.json());
    } catch {
      /* 試下一個 */
    }
  }
  return null;
}
