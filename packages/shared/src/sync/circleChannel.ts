import type { CircleChannel, CircleEnvelope } from './circle';
import { gdriveClient } from './gdriveTransport';
import { relayTokenHash, signRelayRequest, type RelaySigner } from './relaySign';
import { trimTrailing } from '../trim';

/**
 * 親友圈的發布管道（#95）：每家只寫自己的管道，其他家用唯讀方式讀取。
 * - 中繼：`/c/<家庭>/<圈>/feed`（寫＝自家完整同步權杖；讀＝圈唯讀權杖）、`/c/<家庭>/<圈>/reader`（設定唯讀權杖）
 * - 雲端硬碟：自家資料夾裡的 `circle-<圈>.json`，以連結分享為檢視者；唯讀存取＝檔案 id
 */
export class CircleChannelError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

const base = (url: string, household: string, circle: string) => `${trimTrailing(url, '/')}/c/${encodeURIComponent(household)}/${encodeURIComponent(circle)}`;

async function call(f: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  try {
    return await f(url, init);
  } catch {
    throw new CircleChannelError('連不上對方的同步伺服器', 0);
  }
}

/** 自家中繼：發布、設定唯讀權杖、刪除（#59 有簽章設定就簽：家庭只接受簽章時沒簽會被拒） */
export function circleRelayPublisher(cfg: { url: string; household: string; token: string; sign?: RelaySigner | null }, f: typeof fetch = fetch) {
  const send = async (circle: string, action: 'feed' | 'reader', method: string, body?: string) => {
    const p = `/c/${encodeURIComponent(cfg.household)}/${encodeURIComponent(circle)}/${action}`;
    // #253 中繼支援權杖證明：不送自家權杖本身
    const proof = !!cfg.sign?.proof;
    const sig = cfg.sign ? await signRelayRequest(cfg.sign, method, p, body ?? null, Date.now(), undefined, proof ? cfg.token : undefined) : {};
    return call(f, `${trimTrailing(cfg.url, '/')}${p}`, { method, headers: { ...(proof ? {} : { Authorization: `Bearer ${cfg.token}` }), ...sig, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, ...(body !== undefined ? { body } : {}) });
  };
  return {
    async publish(circle: string, env: CircleEnvelope): Promise<void> {
      const r = await send(circle, 'feed', 'PUT', JSON.stringify(env));
      if (r.status === 409) return; // 已有較新的版本（另一次發布搶先）
      if (!r.ok) throw new CircleChannelError('發布到親友圈失敗', r.status);
    },
    /** 換唯讀權杖：舊的保留 graceDays 天（只看得到之後的密文） */
    async setReader(circle: string, readToken: string, graceDays = 0): Promise<void> {
      // #253 支援權杖證明的中繼只收唯讀權杖的雜湊
      const r = await send(circle, 'reader', 'PUT', JSON.stringify(cfg.sign?.proof ? { tokenHash: relayTokenHash(readToken), graceDays } : { token: readToken, graceDays }));
      if (!r.ok) throw new CircleChannelError('設定親友圈唯讀權杖失敗', r.status);
    },
    async remove(circle: string): Promise<void> {
      const r = await send(circle, 'feed', 'DELETE');
      if (!r.ok && r.status !== 404) throw new CircleChannelError('刪除親友圈發布內容失敗', r.status);
    },
  };
}

/** 雲端硬碟：在自家資料夾建立或更新 circle-<圈>.json，並以連結分享為檢視者 */
export function circleDrivePublisher(cfg: { folderId: string; getToken: (force?: boolean) => Promise<string> }, f: typeof fetch = fetch) {
  const client = gdriveClient({ getToken: cfg.getToken }, f);
  const API = 'https://www.googleapis.com/drive/v3';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
  return {
    /** 回傳檔案 id（第一次建立時產生；之後同一個 id 更新內容） */
    async publish(circle: string, env: CircleEnvelope, fileId?: string | null): Promise<string> {
      const body = new TextEncoder().encode(JSON.stringify(env));
      if (fileId) {
        const r = await client.call(`${UPLOAD}/files/${encodeURIComponent(fileId)}?uploadType=media&supportsAllDrives=true`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: body as unknown as BodyInit });
        if (!r.ok) throw new CircleChannelError('更新親友圈檔案失敗', r.status);
        return fileId;
      }
      const id = await client.upload(cfg.folderId, `circle-${circle}.json`, body, 'application/json');
      const p = await client.call(`${API}/files/${encodeURIComponent(id)}/permissions?supportsAllDrives=true`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'reader', type: 'anyone' }) });
      if (!p.ok) throw new CircleChannelError('分享親友圈檔案失敗', p.status);
      return id;
    },
    /** 撤銷唯讀存取：刪除檔案（之後重新發布會是新的檔案 id） */
    async remove(fileId: string): Promise<void> {
      await client.remove(fileId);
    },
  };
}

/** 讀取某家的發布內容（唯讀）；沒有內容回傳 null */
export async function fetchCircleFeed(circle: string, ch: CircleChannel, f: typeof fetch = fetch, driveToken?: () => Promise<string | null>): Promise<CircleEnvelope | null> {
  let r: Response;
  if (ch.kind === 'relay') {
    r = await call(f, `${base(ch.url, ch.household, circle)}/feed`, { headers: { Authorization: `Bearer ${ch.token}` } });
  } else {
    const token = driveToken ? await driveToken().catch(() => null) : null;
    r = await call(f, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(ch.fileId)}?alt=media&supportsAllDrives=true`, token ? { headers: { Authorization: `Bearer ${token}` } } : {});
  }
  if (r.status === 404) return null;
  if (r.status === 401 || r.status === 403) throw new CircleChannelError('對方已停止分享或你已不在這個親友圈', r.status);
  if (!r.ok) throw new CircleChannelError('讀取親友圈內容失敗', r.status);
  return (await r.json()) as CircleEnvelope;
}
