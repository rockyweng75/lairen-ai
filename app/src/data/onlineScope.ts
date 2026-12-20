import { scrubOnlineRequest, secretStrings, type GpsState, type OnlineForbidden, type OnlineRequest } from '@home/shared';
import { loadCircleCache, loadCircles, type CircleCache, type CircleState } from '../modules/inventory/circles';
import { loadGps } from './gps';
import { readSecret } from './secrets';
import { liveRows, type SyncState } from './sync';
import { contactForbidden, contactViews, type ContactView, type PrivateOpener } from './contacts';

/**
 * 線上模型「一律不送」的內容（docs/data-model.md §8，issue 112）：送出前最後一道過濾。
 * - 金鑰：家人分享的金鑰（keyshare.in）、自己的自備金鑰（ai.online、life.keys）、親友圈金鑰與唯讀權杖、邀請／回覆碼
 * - 親友圈資料：其他家庭的暱稱、物品名稱、備註、留言（圈快取）
 * - 目前位置：座標與鄉鎮區（life.gps）
 * - 通訊錄（issue 106）：聯絡人名稱、電話、通訊軟體帳號、Email（含私人聯絡人）
 * 自家物品名稱是允許送出的（§8：最多 200 個物品名稱）。
 */
export interface ForbiddenSources {
  shared?: unknown;
  own?: unknown[];
  circles?: CircleState[];
  cache?: CircleCache;
  gps?: GpsState | null;
  ownNames?: string[];
  /** issue 106 這台看得到的聯絡人（含私人） */
  contacts?: ContactView[];
}

/** 純函式：由各來源組出過濾清單 */
export function forbiddenFrom(src: ForbiddenSources): OnlineForbidden {
  const secrets = [...secretStrings({ secret: src.shared }), ...(src.own ?? []).flatMap((v) => secretStrings(v)), ...secretStrings(src.circles ?? [])];
  const circle: string[] = [];
  const mine = new Set((src.circles ?? []).map((c) => c.householdId));
  for (const st of src.circles ?? []) for (const m of st.members) circle.push(m.nick);
  for (const homes of Object.values(src.cache ?? {})) {
    for (const [h, v] of Object.entries(homes)) {
      if (mine.has(h)) continue;
      const f = v.feed;
      circle.push(f.nick, ...f.items.flatMap((i) => [i.name, i.note ?? '']), ...f.requests.map((r) => r.message ?? ''), ...f.members.map((m) => m.nick));
    }
  }
  const g = src.gps;
  const coords = [g?.fix, g?.anchor].filter((p): p is { lat: number; lon: number } => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lon));
  const ct = contactForbidden(src.contacts ?? []);
  return { secrets, circle: circle.filter(Boolean), allow: src.ownNames ?? [], coords, places: g?.district ? [g.district] : [], contacts: ct.contacts, contactInfo: ct.contactInfo };
}

/** 讀這台的加密區與快取，組出過濾清單 */
export async function collectOnlineForbidden(s: SyncState, householdId: string | null, me: { id: string | null; open: PrivateOpener } | null = null): Promise<OnlineForbidden> {
  const [shared, ai, life, circles, cache, gps] = await Promise.all([
    readSecret<unknown>('keyshare.in').catch(() => null),
    readSecret<unknown>('ai.online').catch(() => null),
    readSecret<unknown>('life.keys').catch(() => null),
    loadCircles().catch(() => ({ circles: [] as CircleState[] })),
    loadCircleCache().catch(() => ({} as CircleCache)),
    loadGps().catch(() => null),
  ]);
  return forbiddenFrom({
    shared, own: [ai, life], circles: circles.circles.filter((c) => !householdId || c.householdId === householdId), cache, gps,
    ownNames: liveRows<{ name: string }>(s, 'item').map((i) => i.name),
    contacts: contactViews(s, me?.id ?? null, me?.open ?? (() => null)),
  });
}

/** 包住線上模型呼叫：送出前過濾（給助手、收據、照片共用） */
export function guardOnlineCall<C>(call: (cfg: C, req: OnlineRequest) => Promise<string>, forbidden: () => Promise<OnlineForbidden>): (cfg: C, req: OnlineRequest) => Promise<string> {
  return async (cfg, req) => call(cfg, scrubOnlineRequest(req, await forbidden()).req);
}
