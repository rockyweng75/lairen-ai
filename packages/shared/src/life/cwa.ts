import type { LifeFetcher, LifeMode, LifeResult } from './fetcher';
import { LIFE_SOURCES, LIFE_TTL } from './sources';

/**
 * 中央氣象署天氣特報（W-C0033-001，選用 BYOK：需授權碼，只存在裝置 life.keys）。
 * 欄位結構未能在 2026-11-19 實測，解析採寬鬆比對：找出縣市名稱（locationName）與特報現象（phenomena）。
 */
export function cwaAlertUrl(key: string): string {
  return `${LIFE_SOURCES.cwaAlert.endpoint}?Authorization=${encodeURIComponent(key)}&format=JSON`;
}

export interface CwaAlert { county: string; phenomena: string[] }

export function parseCwaAlerts(text: string): CwaAlert[] {
  const j = JSON.parse(text) as { success?: string | boolean; records?: { location?: unknown[] } };
  if (j.success === false || j.success === 'false') throw new Error('授權碼無效');
  const out: CwaAlert[] = [];
  for (const loc of (j.records?.location ?? []) as Array<Record<string, unknown>>) {
    const county = String(loc.locationName ?? '');
    const found = new Set<string>();
    const walk = (v: unknown) => {
      if (!v || typeof v !== 'object') return;
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (k === 'phenomena' && typeof x === 'string' && x) found.add(x);
        else walk(x);
      }
    };
    walk(loc);
    if (county && found.size) out.push({ county, phenomena: [...found] });
  }
  return out;
}

export function fetchCwaAlerts(f: LifeFetcher, key: string, mode: LifeMode = 'auto'): Promise<LifeResult<CwaAlert[]>> {
  return f.request({ key: 'cwa.alerts', source: 'cwaAlert', url: cwaAlertUrl(key), ttl: LIFE_TTL.cwaAlert, mode, parse: parseCwaAlerts });
}

/** 家裡所在縣市的特報標題，例：「臺北市 豪雨特報」 */
export function alertFor(list: CwaAlert[] | null, county: string | null): string | null {
  if (!list || !county) return null;
  const hit = list.find((a) => a.county === county || a.county.replace('台', '臺') === county);
  return hit ? `${hit.county} ${hit.phenomena.join('、')}特報` : null;
}
