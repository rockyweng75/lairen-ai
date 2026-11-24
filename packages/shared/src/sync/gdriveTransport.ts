import { APP_NAME } from '../brand';
import type { Envelope, SnapshotEnvelope, Transport } from './engine';

/**
 * 管道 A：共用的 Google 雲端硬碟資料夾。
 * 資料夾內只放加密檔案，每台裝置只新增自己的檔案、寫完不再修改，不會有檔案衝突：
 *   household.json                         家庭 id 與格式版本（不含金鑰），防止選錯資料夾
 *   b.<裝置>.<起始流水號>.<結束流水號>.json   加密批次
 *   s.<涵蓋筆數>.<裝置>.json                快照（取涵蓋最多的；裝置只保留自己最新一份）
 *   p.<雜湊>.bin                           加密照片
 * 存取權杖由 App 以 Google 登入取得；收到 401 時強制更新一次再重試。
 */
export class DriveError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

export interface DriveConfig {
  folderId: string;
  householdId: string;
  /** 取得存取權杖；force 為 true 時要更新（例如過期） */
  getToken: (force?: boolean) => Promise<string>;
}

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const pad = (n: number) => String(n).padStart(9, '0');
const BATCH = /^b\.(.+)\.(\d{9})\.(\d{9})\.json$/;
const SNAP = /^s\.(\d{12})\.(.+)\.json$/;
const PHOTO = /^p\.([0-9a-f]{64})\.bin$/;
const enc = new TextEncoder();

export interface DriveFile { id: string; name: string }

function multipart(meta: object, body: Uint8Array, contentType: string) {
  const b = `homeinv${Math.random().toString(36).slice(2)}`;
  const head = enc.encode(`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${contentType}\r\n\r\n`);
  const tail = enc.encode(`\r\n--${b}--`);
  const out = new Uint8Array(head.length + body.length + tail.length);
  out.set(head, 0);
  out.set(body, head.length);
  out.set(tail, head.length + body.length);
  return { body: out, type: `multipart/related; boundary=${b}` };
}

export function gdriveClient(cfg: Pick<DriveConfig, 'getToken'>, f: typeof fetch = fetch) {
  const call = async (url: string, init: RequestInit = {}, retried = false): Promise<Response> => {
    const token = await cfg.getToken(retried);
    let res: Response;
    try {
      res = await f(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } });
    } catch {
      throw new DriveError('連不上 Google 雲端硬碟', 0);
    }
    if (res.status === 401 && !retried) return call(url, init, true);
    if (res.status === 401) throw new DriveError('Google 登入已過期，請重新登入', 401);
    if (res.status === 403) throw new DriveError('沒有這個資料夾的權限，請確認已分享給這個 Google 帳號', 403);
    if (res.status === 404) throw new DriveError('找不到同步資料夾，可能已刪除或沒有分享', 404);
    if (res.status === 429 || res.status >= 500) throw new DriveError('Google 雲端硬碟暫時無法使用，稍後會自動重試', res.status);
    return res;
  };
  return {
    call,
    async list(folderId: string): Promise<DriveFile[]> {
      const out: DriveFile[] = [];
      let page: string | undefined;
      do {
        const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
        const r = await call(`${API}/files?q=${q}&fields=nextPageToken,files(id,name)&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
        if (!r.ok) throw new DriveError('讀取資料夾失敗', r.status);
        const j = (await r.json()) as { files: DriveFile[]; nextPageToken?: string };
        out.push(...j.files);
        page = j.nextPageToken;
      } while (page);
      return out;
    },
    async download(id: string): Promise<Uint8Array> {
      const r = await call(`${API}/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`);
      if (!r.ok) throw new DriveError('下載檔案失敗', r.status);
      return new Uint8Array(await r.arrayBuffer());
    },
    async upload(folderId: string, name: string, data: Uint8Array, contentType: string): Promise<string> {
      const m = multipart({ name, parents: [folderId] }, data, contentType);
      const r = await call(`${UPLOAD}/files?uploadType=multipart&fields=id&supportsAllDrives=true`, { method: 'POST', headers: { 'Content-Type': m.type }, body: m.body as unknown as BodyInit });
      if (!r.ok) throw new DriveError('上傳檔案失敗', r.status);
      return ((await r.json()) as { id: string }).id;
    },
    async remove(id: string): Promise<void> {
      const r = await call(`${API}/files/${encodeURIComponent(id)}?supportsAllDrives=true`, { method: 'DELETE' }).catch(() => null);
      void r;
    },
    async folder(id: string): Promise<{ id: string; name: string; mimeType: string }> {
      const r = await call(`${API}/files/${encodeURIComponent(id)}?fields=id,name,mimeType&supportsAllDrives=true`);
      if (!r.ok) throw new DriveError('讀取資料夾失敗', r.status);
      return (await r.json()) as { id: string; name: string; mimeType: string };
    },
    async createFolder(name: string): Promise<string> {
      const r = await call(`${API}/files?fields=id&supportsAllDrives=true`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder' }) });
      if (!r.ok) throw new DriveError('建立資料夾失敗', r.status);
      return ((await r.json()) as { id: string }).id;
    },
  };
}

/** 從資料夾連結或 id 取出 id（https://drive.google.com/drive/folders/<id>?usp=sharing） */
export function parseFolderId(input: string): string | null {
  const s = input.trim();
  const m = s.match(/\/folders\/([A-Za-z0-9_-]{10,})/) ?? s.match(/[?&]id=([A-Za-z0-9_-]{10,})/) ?? s.match(/^([A-Za-z0-9_-]{10,})$/);
  return m ? m[1] : null;
}

/**
 * 建立或確認同步資料夾：空資料夾寫入 household.json；
 * 已是別的家庭的資料夾則拒絕，避免兩個家庭的資料混在一起。
 */
export async function prepareDriveFolder(cfg: DriveConfig, f: typeof fetch = fetch): Promise<{ name: string; created: boolean }> {
  const c = gdriveClient(cfg, f);
  const meta = await c.folder(cfg.folderId);
  if (meta.mimeType !== 'application/vnd.google-apps.folder') throw new DriveError('這不是資料夾', 400);
  const files = await c.list(cfg.folderId);
  const marker = files.find((x) => x.name === 'household.json');
  if (marker) {
    const j = JSON.parse(new TextDecoder().decode(await c.download(marker.id))) as { householdId?: string };
    if (j.householdId !== cfg.householdId) throw new DriveError('這個資料夾屬於另一個家庭', 409);
    return { name: meta.name, created: false };
  }
  if (files.some((x) => BATCH.test(x.name) || PHOTO.test(x.name))) throw new DriveError('資料夾內已有其他資料，請使用空資料夾', 409);
  await c.upload(cfg.folderId, 'household.json', enc.encode(JSON.stringify({ householdId: cfg.householdId, format: 1, app: APP_NAME })), 'application/json');
  return { name: meta.name, created: true };
}

export function gdriveTransport(cfg: DriveConfig, f: typeof fetch = fetch, cacheMs = 3000): Transport {
  const c = gdriveClient(cfg, f);
  let cache: { at: number; files: DriveFile[] } | null = null;
  const files = async () => {
    if (cache && Date.now() - cache.at < cacheMs) return cache.files;
    cache = { at: Date.now(), files: await c.list(cfg.folderId) };
    return cache.files;
  };
  const dirty = () => { cache = null; };
  const batches = async () => (await files()).flatMap((x) => {
    const m = x.name.match(BATCH);
    return m ? [{ id: x.id, device: m[1], fromSeq: Number(m[2]), toSeq: Number(m[3]) }] : [];
  });
  const json = async <T>(id: string) => JSON.parse(new TextDecoder().decode(await c.download(id))) as T;

  /** 同時下載最多 4 個 */
  async function pool<T, R>(list: T[], fn: (x: T) => Promise<R>): Promise<R[]> {
    const out: R[] = new Array(list.length);
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(4, list.length) }, async () => {
      while (i < list.length) { const k = i++; out[k] = await fn(list[k]); }
    }));
    return out;
  }

  return {
    async vector() {
      const v: Record<string, number> = {};
      for (const b of await batches()) v[b.device] = Math.max(v[b.device] ?? 0, b.toSeq);
      return v;
    },
    async pull(mine) {
      const want = (await batches()).filter((b) => b.toSeq > (mine[b.device] ?? 0)).sort((a, b) => a.device.localeCompare(b.device) || a.fromSeq - b.fromSeq);
      return pool(want, (b) => json<Envelope>(b.id));
    },
    async push(envelopes) {
      const have = new Set((await files()).map((x) => x.name));
      for (const e of envelopes) {
        const name = `b.${e.device}.${pad(e.fromSeq)}.${pad(e.toSeq)}.json`;
        if (have.has(name)) continue; // 已上傳過（例如上次中斷後重送）
        await c.upload(cfg.folderId, name, enc.encode(JSON.stringify(e)), 'application/json');
      }
      dirty();
    },
    async hasPhoto(hash) {
      return (await files()).some((x) => x.name === `p.${hash}.bin`);
    },
    async putPhoto(hash, sealed) {
      if ((await files()).some((x) => x.name === `p.${hash}.bin`)) return;
      await c.upload(cfg.folderId, `p.${hash}.bin`, sealed, 'application/octet-stream');
      dirty();
    },
    async getPhoto(hash) {
      const file = (await files()).find((x) => x.name === `p.${hash}.bin`);
      return file ? c.download(file.id) : null;
    },
    async getSnapshot() {
      const snaps = (await files()).flatMap((x) => { const m = x.name.match(SNAP); return m ? [{ id: x.id, total: Number(m[1]) }] : []; }).sort((a, b) => b.total - a.total);
      return snaps.length ? json<SnapshotEnvelope>(snaps[0].id) : null;
    },
    async putSnapshot(s) {
      const total = Object.values(s.vector).reduce((n, x) => n + x, 0);
      const device = Object.entries(s.vector).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'unknown';
      const all = await files();
      const name = `s.${String(total).padStart(12, '0')}.${device}.json`;
      if (all.some((x) => x.name === name)) return;
      await c.upload(cfg.folderId, name, enc.encode(JSON.stringify(s)), 'application/json');
      // 同一台裝置只保留最新一份快照
      for (const x of all) { const m = x.name.match(SNAP); if (m && m[2] === device && Number(m[1]) < total) await c.remove(x.id); }
      dirty();
    },
  };
}
