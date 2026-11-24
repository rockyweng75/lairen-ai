import type { AccessBlocked } from './entitlement';
import type { LifeFetcher, LifeMode, LifeResult } from './fetcher';

/**
 * Open-Meteo（天氣預報、空氣品質）三種使用方式：
 * - free：免費方案（api.open-meteo.com），限非商業使用、免金鑰
 * - byok：使用者自己的商用金鑰（customer-api.open-meteo.com，網址加 apikey）
 * - subscription：訂閱線上平台（<訂閱網址>/openMeteo/<原主機名稱>/<原路徑>，帶解鎖碼）
 * 商用端點格式依 Open-Meteo 官方說明（customer- 前綴主機＋apikey 參數），尚未以實際金鑰驗證。
 */
export type MeteoAccess = { kind: 'free' } | { kind: 'byok'; apiKey: string } | { kind: 'subscription'; baseUrl: string; code: string };
/** 沒指定（null／undefined）＝免費方案 */
export type MeteoAccessArg = MeteoAccess | { blocked: AccessBlocked } | null | undefined;

const HOSTS: Record<string, { customer: string; seg: string }> = {
  'https://api.open-meteo.com': { customer: 'https://customer-api.open-meteo.com', seg: 'api' },
  'https://air-quality-api.open-meteo.com': { customer: 'https://customer-air-quality-api.open-meteo.com', seg: 'air-quality-api' },
};

/** 免費端點網址 → 依使用方式改寫成實際要送的網址與標頭 */
export function meteoRequest(freeUrl: string, access: MeteoAccess): { url: string; headers?: Record<string, string> } {
  if (access.kind === 'free') return { url: freeUrl };
  const host = Object.keys(HOSTS).find((h) => freeUrl.startsWith(`${h}/`));
  if (!host) return { url: freeUrl };
  const rest = freeUrl.slice(host.length);
  if (access.kind === 'byok') return { url: `${HOSTS[host].customer}${rest}${rest.includes('?') ? '&' : '?'}apikey=${encodeURIComponent(access.apiKey)}` };
  return { url: `${access.baseUrl}/${HOSTS[host].seg}${rest}`, headers: { 'x-unlock-code': access.code } };
}

export interface MeteoGet<T> { key: string; source: 'weather' | 'airQuality'; url: string; ttl: number; mode: LifeMode; parse: (t: string) => T }

export async function meteoGet<T>(f: LifeFetcher, arg: MeteoAccessArg, base: MeteoGet<T>): Promise<LifeResult<T>> {
  if (base.mode === 'cacheOnly') return f.request({ ...base, mode: 'cacheOnly' });
  const access: MeteoAccess | { blocked: AccessBlocked } = arg ?? { kind: 'free' };
  if ('blocked' in access) {
    const cached = await f.request({ ...base, mode: 'cacheOnly' });
    return cached.data ? cached : { ...cached, status: 'error', error: access.blocked };
  }
  const r = meteoRequest(base.url, access);
  return f.request({ ...base, url: r.url, ...(r.headers ? { init: { headers: r.headers } } : {}) });
}
