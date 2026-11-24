import type { Envelope, SnapshotEnvelope, Transport } from './engine';

/**
 * 管道 B：家裡自架的同步中繼。中繼只存加密批次與照片，不理解內容。
 * 使用全域 fetch（手機、網頁、Node 22 都有）。
 */
export class RelayError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

export function relayTransport(cfg: { url: string; token: string; householdId: string }, f: typeof fetch = fetch): Transport {
  const base = `${cfg.url.replace(/\/+$/, '')}/h/${encodeURIComponent(cfg.householdId)}`;
  const headers = { Authorization: `Bearer ${cfg.token}` };
  const call = async (path: string, init: RequestInit = {}) => {
    let res: Response;
    try {
      res = await f(base + path, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
    } catch {
      throw new RelayError('連不上同步伺服器', 0);
    }
    if (res.status === 401 || res.status === 403) throw new RelayError('同步伺服器拒絕存取，請確認邀請碼', res.status);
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
export async function rotateRelayToken(cfg: { url: string; token: string; householdId: string }, newToken: string, f: typeof fetch = fetch, meta?: { epoch: number; rotation: string }) {
  let res: Response;
  try {
    res = await f(`${cfg.url.replace(/\/+$/, '')}/h/${encodeURIComponent(cfg.householdId)}/rotate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.token}` },
      body: JSON.stringify({ token: newToken, ...(meta ?? {}) }),
    });
  } catch {
    throw new RelayError('連不上同步伺服器', 0);
  }
  if (res.status === 409) throw new RelayError('另一台裝置剛好也在換金鑰', 409);
  if (!res.ok) throw new RelayError(res.status === 401 || res.status === 403 ? '沒有權限更換權杖' : '更換權杖失敗', res.status);
}

/** 中繼採用的輪換紀錄（版本 → rotation）；舊權杖也讀得到 */
export async function relayRotations(cfg: { url: string; token: string; householdId: string }, f: typeof fetch = fetch): Promise<Record<number, string>> {
  let res: Response;
  try {
    res = await f(`${cfg.url.replace(/\/+$/, '')}/h/${encodeURIComponent(cfg.householdId)}/rotation`, { headers: { Authorization: `Bearer ${cfg.token}` } });
  } catch {
    throw new RelayError('連不上同步伺服器', 0);
  }
  if (!res.ok) throw new RelayError('同步伺服器錯誤', res.status);
  const body = (await res.json()) as { rotations?: Array<{ epoch: number; rotation: string }> };
  return Object.fromEntries((body.rotations ?? []).map((r) => [r.epoch, r.rotation]));
}

/** 第一次設定：在中繼登記家庭（自架伺服器可設定管理密碼） */
export async function registerHousehold(url: string, householdId: string, token: string, adminSecret?: string, f: typeof fetch = fetch) {
  let res: Response;
  try {
    res = await f(`${url.replace(/\/+$/, '')}/h/${encodeURIComponent(householdId)}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(adminSecret ? { 'X-Relay-Secret': adminSecret } : {}) },
      body: JSON.stringify({ token }),
    });
  } catch {
    throw new RelayError('連不上同步伺服器，請確認網址與網路', 0);
  }
  if (res.status === 403) throw new RelayError('伺服器管理密碼不正確', 403);
  if (res.status === 429) throw new RelayError('嘗試太多次，請稍後再試', 429);
  if (res.status === 409) throw new RelayError('這個家庭已在伺服器登記過', 409);
  if (!res.ok) throw new RelayError('登記失敗', res.status);
}

/** 即時通知網址（WebSocket） */
export function relayWsUrl(cfg: { url: string; token: string; householdId: string }) {
  return `${cfg.url.replace(/\/+$/, '').replace(/^http/, 'ws')}/h/${encodeURIComponent(cfg.householdId)}/ws?token=${encodeURIComponent(cfg.token)}`;
}
