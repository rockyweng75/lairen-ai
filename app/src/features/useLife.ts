import {
  cachedCalendar, cachedDraws, fetchAirQuality, fetchCwaAlerts, fetchRail, fetchRecalls, fetchSuspension, fetchWeather, oilHistory, refreshLife, taipeiDate, weatherKey,
  type AirQuality, type CalendarDay, type InvoiceDraw, type RecallNotice, type Suspension,
  type CwaAlert, type Departure, type Forecast, type LifeKeys, type LifeResult, type LifeSettings, type LifeSourceId, type OilPrice,
  accessModeOf, resolveMeteoAccess, resolveTdxAccess, type Entitlement, type MeteoAccessArg, type SubscriptionUsage, type TdxAccessArg,
} from '@home/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { emitLifeChange, lifeFetcher, loadClaimed, loadLifeKeys, loadLifeSettings, loadRecallIgnored, onLifeChange, setLifeEnabled } from '../data/life';
import { loadEntitlement, loadSubscriptionUsage, subscriptionUrl } from '../data/entitlement';
import { isModuleOn } from '../data/modules';
import { useSession } from '../data/session';

export interface LifeData {
  settings: LifeSettings | null;
  keys: LifeKeys;
  weather: Record<string, LifeResult<Forecast>>;
  rails: Record<string, LifeResult<Departure[]>>;
  oil: OilPrice[];
  alerts: LifeResult<CwaAlert[]> | null;
  usage: Partial<Record<LifeSourceId, number>>;
  paused: Partial<Record<LifeSourceId, number>>;
  /** #49 */
  air: Record<string, LifeResult<AirQuality>>;
  draws: InvoiceDraw[];
  calendar: CalendarDay[];
  recalls: LifeResult<RecallNotice[]> | null;
  suspension: LifeResult<Suspension> | null;
  claimed: Record<string, string>;
  recallIgnored: Set<string>;
  /** 付費平台：解鎖狀態、本月訂閱用量；TDX 各功能怎麼查（或不能查的原因） */
  entitlement: Entitlement | null;
  subscriptionUsage: SubscriptionUsage | null;
  tdx: Record<'rail' | 'bus', TdxAccessArg>;
  /** 天氣與空品怎麼查（免費方案、自己的金鑰、訂閱，或不能查的原因） */
  meteo: Record<'weather' | 'air', MeteoAccessArg>;
}

const EMPTY: LifeData = { settings: null, keys: {}, weather: {}, rails: {}, oil: [], alerts: null, usage: {}, paused: {}, air: {}, draws: [], calendar: [], recalls: null, suspension: null, claimed: {}, recallIgnored: new Set(), entitlement: null, subscriptionUsage: null, tdx: { rail: { blocked: 'needKey' }, bus: { blocked: 'needKey' } }, meteo: { weather: null, air: null } };

/** 依模式（自己的金鑰／訂閱線上平台）決定台鐵高鐵與公車怎麼查 */
export function tdxAccessFor(settings: LifeSettings, keys: LifeKeys, entitlement: Entitlement | null, today: string): Record<'rail' | 'bus', TdxAccessArg> {
  const one = (feature: 'rail' | 'bus'): TdxAccessArg => {
    const r = resolveTdxAccess({ mode: accessModeOf(settings, 'tdx'), keys: keys.tdx, entitlement, subscriptionUrl: subscriptionUrl(), today, feature });
    return 'access' in r ? r.access : r;
  };
  return { rail: one('rail'), bus: one('bus') };
}

/** 依模式決定天氣與空品怎麼查（預設免費方案） */
export function meteoAccessFor(settings: LifeSettings, keys: LifeKeys, entitlement: Entitlement | null, today: string): Record<'weather' | 'air', MeteoAccessArg> {
  const one = (feature: 'weather' | 'air'): MeteoAccessArg => {
    const r = resolveMeteoAccess({ mode: accessModeOf(settings, 'openMeteo'), apiKey: keys.openMeteo, entitlement, subscriptionUrl: subscriptionUrl(), today, feature });
    return 'access' in r ? r.access : r;
  };
  return { weather: one('weather'), air: one('air') };
}

/** 不能查且沒有快取時，把原因放進結果（畫面顯示提示） */
function withBlocked<T>(res: LifeResult<T>, access: TdxAccessArg | MeteoAccessArg): LifeResult<T> {
  return access && 'blocked' in access && !res.data ? { ...res, status: 'error', error: access.blocked } : res;
}

/** 只讀快取組成畫面資料（不發請求） */
async function readAll(settings: LifeSettings, keys: LifeKeys, nowMs: number): Promise<Omit<LifeData, 'settings' | 'keys'>> {
  const today = taipeiDate(nowMs);
  const entitlement = await loadEntitlement();
  const tdx = tdxAccessFor(settings, keys, entitlement, today);
  const meteo = meteoAccessFor(settings, keys, entitlement, today);
  const weather: Record<string, LifeResult<Forecast>> = {};
  for (const loc of settings.locations) {
    const r = await fetchWeather(lifeFetcher, loc, 'cacheOnly');
    if (r) weather[weatherKey(loc)] = withBlocked(r, meteo.weather);
  }
  const air: Record<string, LifeResult<AirQuality>> = {};
  for (const loc of settings.locations) {
    const r = await fetchAirQuality(lifeFetcher, loc.district, 'cacheOnly');
    if (r) air[loc.district] = withBlocked(r, meteo.air);
  }
  const rails: Record<string, LifeResult<Departure[]>> = {};
  for (const r of settings.rails) {
    const res = await fetchRail(lifeFetcher, r.kind, r.from, r.to, today, 'cacheOnly');
    // 不能查（沒金鑰、未解鎖、服務未開通）且沒有快取時直接提示原因
    rails[r.id] = withBlocked(res, tdx.rail);
  }
  const alerts = keys.cwa ? await fetchCwaAlerts(lifeFetcher, keys.cwa, 'cacheOnly') : null;
  const usage = await lifeFetcher.usage();
  const paused: Partial<Record<LifeSourceId, number>> = {};
  for (const s of ['weather', 'airQuality', 'tdxTimetable', 'tdxBus', 'oil', 'cwaAlert', 'invoice', 'calendar', 'recall', 'suspension'] as LifeSourceId[]) {
    const u = await lifeFetcher.pausedUntil(s);
    if (u) paused[s] = u;
  }
  return {
    weather, rails, oil: await oilHistory(lifeFetcher), alerts, usage, paused, air,
    draws: await cachedDraws(lifeFetcher), calendar: await cachedCalendar(lifeFetcher, nowMs),
    recalls: await fetchRecalls(lifeFetcher, 'cacheOnly'), suspension: await fetchSuspension(lifeFetcher, 'cacheOnly'),
    claimed: await loadClaimed(), recallIgnored: await loadRecallIgnored(),
    entitlement, subscriptionUsage: await loadSubscriptionUsage(), tdx, meteo,
  };
}

/**
 * 生活資訊畫面資料：開畫面與回到前景時依排程更新（TTL 內用快取），下拉／按鈕可手動更新（≥ 60 秒）。
 * 模組停用時不發任何查詢，只顯示快取。
 */
export function useLife() {
  const { sync } = useSession();
  const on = isModuleOn(sync, 'life');
  setLifeEnabled(on);
  const [data, setData] = useState<LifeData>(EMPTY);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const reload = useCallback(async () => {
    const [settings, keys] = await Promise.all([loadLifeSettings(), loadLifeKeys()]);
    const rest = await readAll(settings, keys, Date.now());
    if (alive.current) setData({ settings, keys, ...rest });
  }, []);

  const refresh = useCallback(async (mode: 'auto' | 'manual' = 'auto') => {
    if (!on) { await reload(); return; }
    setBusy(true);
    try {
      const [settings, keys, entitlement] = await Promise.all([loadLifeSettings(), loadLifeKeys(), loadEntitlement()]);
      const now = Date.now();
      const today = taipeiDate(now);
      const meteo = meteoAccessFor(settings, keys, entitlement, today);
      await refreshLife(lifeFetcher, settings, keys, now, mode, { rail: tdxAccessFor(settings, keys, entitlement, today).rail, weather: meteo.weather, air: meteo.air });
      emitLifeChange();
    } finally {
      if (alive.current) setBusy(false);
      await reload();
    }
  }, [on, reload]);

  useEffect(() => {
    void refresh('auto');
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void refresh('auto'); });
    return () => sub.remove();
  }, [refresh]);
  useEffect(() => onLifeChange(() => { void reload(); }), [reload]);

  return { ...data, on, busy, refresh, reload };
}
