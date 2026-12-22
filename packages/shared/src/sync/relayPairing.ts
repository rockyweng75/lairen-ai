import { compareVersion } from '../legal';
import { isPrivateHost } from '../security';
import { trimTrailing } from '../trim';

/**
 * #105 NAS 中繼：配對 QR、版本、健康檢查、區網／外網位址切換。
 * 配對 QR 只含中繼位址與一次性配對碼（10 分鐘），不含家庭金鑰；配對碼只能拿來在中繼登記一次家庭。
 */

/** 中繼設定網頁 QR 的開頭（與 relay/src/pairing.ts 相同） */
export const RELAY_PAIR_PREFIX = 'LAIRENRELAY1:';
/** 目前發布的中繼版本；比這個舊就提示更新映像（與 relay/src/version.ts 相同） */
export const RELAY_LATEST_VERSION = '0.4.0';
/** #253 中繼 /health features：支援權杖證明（不送權杖本身） */
export const RELAY_FEATURE_PROOF = 'token-proof';

export interface RelayPair {
  /** 家裡網路的位址（例 http://192.168.1.10:8787） */
  lan: string;
  /** 外出用的位址（選填，例 Tailscale 的 https 網址） */
  wan?: string;
  /** 一次性配對碼 */
  code: string;
}

const b64urlToUtf8 = (s: string) => {
  const b = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b + '='.repeat((4 - (b.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};
const utf8ToB64url = (s: string) => {
  let bin = '';
  for (const x of new TextEncoder().encode(s)) bin += String.fromCharCode(x);
  return trimTrailing(btoa(bin).replace(/\+/g, '-').replace(/\//g, '_'), '=');
};

const cleanUrl = (u: unknown): string | null => {
  if (typeof u !== 'string') return null;
  try {
    const url = new URL(u.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return trimTrailing(url.toString(), '/');
  } catch {
    return null;
  }
};

export function encodeRelayPair(p: RelayPair): string {
  return RELAY_PAIR_PREFIX + utf8ToB64url(JSON.stringify({ v: 1, u: p.lan, ...(p.wan ? { x: p.wan } : {}), c: p.code }));
}

/** 解析配對 QR（或貼上的文字）；不是配對內容回 null */
export function parseRelayPair(text: string): RelayPair | null {
  const s = text.trim();
  if (!s.startsWith(RELAY_PAIR_PREFIX)) return null;
  try {
    const o = JSON.parse(b64urlToUtf8(s.slice(RELAY_PAIR_PREFIX.length))) as { v?: number; u?: unknown; x?: unknown; c?: unknown };
    const lan = cleanUrl(o.u);
    const wan = o.x === undefined ? undefined : cleanUrl(o.x);
    if (o.v !== 1 || !lan || wan === null || typeof o.c !== 'string' || !/^[A-Z0-9]{8}$/.test(o.c)) return null;
    return { lan, ...(wan ? { wan } : {}), code: o.c };
  } catch {
    return null;
  }
}

export interface RelayHealth {
  ok: boolean;
  /** 沒有版本＝0.2.0 以前的中繼 */
  version: string | null;
  outdated: boolean;
  /** 資料夾所在磁碟剩餘空間（位元組）；舊版中繼沒有 */
  free: number | null;
  total: number | null;
  /** #253 支援權杖證明 */
  proof: boolean;
}

export function parseRelayHealth(body: unknown): RelayHealth {
  const o = (body && typeof body === 'object' ? body : {}) as { ok?: unknown; version?: unknown; features?: unknown; disk?: { free?: unknown; total?: unknown } };
  const version = typeof o.version === 'string' && /^\d+\.\d+\.\d+$/.test(o.version) ? o.version : null;
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null);
  const proof = Array.isArray(o.features) && o.features.includes(RELAY_FEATURE_PROOF);
  return { ok: o.ok === true, version, outdated: !version || compareVersion(version, RELAY_LATEST_VERSION) < 0, free: num(o.disk?.free), total: num(o.disk?.total), proof };
}

/** 位元組轉「12.3 GB」 */
export function formatBytes(n: number): string {
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${i === 0 ? v : v.toFixed(v >= 100 ? 0 : 1)} ${u[i]}`;
}

/** 磁碟剩餘不到 1 GB 或 5% 時提醒 */
export const relayDiskLow = (h: RelayHealth) => h.free !== null && (h.free < 1024 ** 3 || (h.total ? h.free / h.total < 0.05 : false));

// ── 區網／外網位址自動切換 ─────────────────────────────
// 同步設定的 url 是家裡網路位址、alt 是外網位址；連不上時改用另一個並記住（只放記憶體）
const alternates = new Map<string, string[]>();
const active = new Map<string, string>();
const norm = (u: string) => trimTrailing(u.trim(), '/');

/** 登記同一台中繼的其他位址（換設定時重新登記；alt 空＝只有一個位址） */
export function setRelayAlternates(primary: string, alt?: string | null) {
  const p = norm(primary);
  const list = alt && norm(alt) !== p ? [p, norm(alt)] : [p];
  alternates.set(p, list);
  const cur = active.get(p);
  if (cur && !list.includes(cur)) active.delete(p);
}
/** 目前使用的位址（上次連得上的那個） */
export const relayActiveUrl = (primary: string) => active.get(norm(primary)) ?? norm(primary);
/** 試的順序：目前使用的優先，再試其他 */
export function relayCandidates(primary: string): string[] {
  const p = norm(primary);
  const list = alternates.get(p) ?? [p];
  const cur = relayActiveUrl(p);
  return [cur, ...list.filter((u) => u !== cur)];
}
export const markRelayActive = (primary: string, url: string) => { active.set(norm(primary), norm(url)); };
/** 測試用 */
export function resetRelayAlternates() { alternates.clear(); active.clear(); }

// ── #105-B 區網自動找到中繼（mDNS `_lairen._tcp`） ─────────────────
/** 原生模組回傳的服務（未驗證） */
export interface DiscoveredService { name?: string; host?: string; port?: number; txt?: Record<string, string> }
export interface FoundRelay {
  /** 中繼代號（設定網頁上也有，核對用） */
  id: string;
  url: string;
  version: string | null;
  outdated: boolean;
  setup: boolean;
}

/**
 * 整理區網找到的中繼：只收私有網段 IPv4（http 只允許家裡網路）、代號格式正確的；同一個代號只留一筆。
 * 注意：同一個 Wi-Fi 上的人也能廣播假的中繼，所以仍要輸入設定網頁上的配對碼，並核對代號。
 */
export function foundRelays(list: readonly DiscoveredService[]): FoundRelay[] {
  const out = new Map<string, FoundRelay>();
  for (const s of list) {
    const id = s.txt?.id;
    const host = (s.host ?? '').trim();
    const port = Number(s.port);
    if (!id || !/^[a-f0-9]{8}$/.test(id) || !/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('127.') || !isPrivateHost(host)) continue;
    if (!Number.isInteger(port) || port < 1 || port > 65535 || out.has(id)) continue;
    const v = s.txt?.v && /^\d+\.\d+\.\d+$/.test(s.txt.v) ? s.txt.v : null;
    out.set(id, { id, url: `http://${host}:${port}`, version: v, outdated: !v || compareVersion(v, RELAY_LATEST_VERSION) < 0, setup: s.txt?.setup === '/setup' });
  }
  return [...out.values()].sort((a, b) => a.url.localeCompare(b.url));
}

/** 使用者輸入的配對碼：去空白、轉大寫；格式不對回 null */
export function normalizePairCode(input: string): string | null {
  const c = input.replace(/[\s-]/g, '').toUpperCase();
  return /^[A-Z0-9]{8}$/.test(c) ? c : null;
}
