import {
  cachedCalendar, cachedDraws, categoriesOf, tdxReady, fetchAirQuality, fetchCwaAlerts, fetchRail, fetchRecalls, fetchSuspension, fetchWeather, oilHistory, taipeiDate, weatherKey,
  type AirQuality, type CalendarDay, type InvoiceDraw, type RecallNotice, type Suspension,
  type CwaAlert, type Departure, type Forecast, type LifeKeys, type LifeResult, type LifeSettings, type LifeSourceId, type OilPrice,
  type Entitlement, type MeteoAccessArg, type SubscriptionUsage, type TdxAccessArg, type GpsState, GPS_INITIAL,
} from '@home/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { emitLifeChange, lifeFetcher, loadClaimed, loadEffectiveLifeKeys, loadLifeSettings, loadRecallIgnored, onLifeChange, setLifeEnabled } from '../data';
import { loadGps, updateGps } from '../../../data/gps';
import { setLifeCategories } from '../sections';
import { lifeAuto, lifeJobs, meteoAccessFor, onLifeProgress, runLifeRefresh, tdxAccessFor, whenLifeReady, type LifeJobProgress } from '../refresh';
import { loadEntitlement, loadSubscriptionUsage } from '../../../data/entitlement';
import { isModuleOn } from '../../../data/modules';
import { useSession } from '../../../data/session';

export interface LifeData {
  settings: LifeSettings | null;
  /** 實際使用的金鑰（自己的優先，沒有才用家人分享的，#93） */
  keys: LifeKeys;
  /** 這台自己的金鑰（設定表單用） */
  ownKeys: LifeKeys;
  /** 用到家人分享金鑰的服務 → 分享的成員 id */
  sharedBy: Partial<Record<'tdx' | 'cwa' | 'openMeteo', string>>;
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
  /** #92 目前位置（只在這台裝置） */
  gps: GpsState;
}

const EMPTY: LifeData = { settings: null, keys: {}, ownKeys: {}, sharedBy: {}, weather: {}, rails: {}, oil: [], alerts: null, usage: {}, paused: {}, air: {}, draws: [], calendar: [], recalls: null, suspension: null, claimed: {}, recallIgnored: new Set(), entitlement: null, subscriptionUsage: null, tdx: { rail: { blocked: 'needKey' }, bus: { blocked: 'needKey' } }, meteo: { weather: null, air: null }, gps: GPS_INITIAL };

export { meteoAccessFor, tdxAccessFor };

/** 不能查且沒有快取時，把原因放進結果（畫面顯示提示） */
function withBlocked<T>(res: LifeResult<T>, access: TdxAccessArg | MeteoAccessArg): LifeResult<T> {
  return access && 'blocked' in access && !res.data ? { ...res, status: 'error', error: access.blocked } : res;
}

/** 只讀快取組成畫面資料（不發請求） */
async function readAll(settings: LifeSettings, keys: LifeKeys, nowMs: number): Promise<Omit<LifeData, 'settings' | 'keys' | 'ownKeys' | 'sharedBy' | 'gps'>> {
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
 * #92：開啟生活資訊（或回前景）時，距上次定位超過 30 分鐘才重新定位；目前位置的鄉鎮區換了才重查天氣
 * （等 App 準備好，只查新的鄉鎮區，其他資料依原本的快取時間）。
 */
async function locate(): Promise<void> {
  const r = await updateGps().catch(() => null);
  if (!r?.located) return;
  emitLifeChange();
  if (r.changed) { await whenLifeReady(); await runLifeRefresh('auto').catch(() => null); }
}

/**
 * 生活資訊畫面資料（#87）：畫面一打開就顯示快取（含過期資料與更新時間），背景再更新；
 * 每個來源一完成就重讀快取更新那張卡片（jobs 是各來源的進度：更新中、完成、失敗）。
 * 自動更新只在 App 首頁畫好、互動結束後，且模組開啟時才跑；回前景距離上次不到 30 秒不再觸發。
 * 下拉／按鈕手動更新（每個資料 ≥ 60 秒）。模組停用時不發任何查詢，只顯示快取。
 */
export function useLife() {
  const { sync } = useSession();
  const on = isModuleOn(sync, 'life');
  setLifeEnabled(on);
  const [data, setData] = useState<LifeData>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [jobs, setJobs] = useState<Readonly<Record<string, LifeJobProgress>>>(lifeJobs);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  // 重讀快取：同時只跑一次，期間又有來源完成就再讀一次（不會疊很多次）
  const reading = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const reload = useCallback(async (): Promise<void> => {
    if (reading.current) { again.current = true; return reading.current; }
    const p = (async () => {
      do {
        again.current = false;
        const [settings, eff, gps] = await Promise.all([loadLifeSettings(), loadEffectiveLifeKeys(), loadGps()]);
        const rest = await readAll(settings, eff.keys, Date.now());
        // #64 分類列（頁首）跟著設定與金鑰更新
        setLifeCategories(categoriesOf(settings, tdxReady(rest.tdx.rail) || tdxReady(rest.tdx.bus)));
        if (alive.current) setData({ settings, keys: eff.keys, ownKeys: eff.own, sharedBy: eff.sharedBy, gps, ...rest });
      } while (again.current && alive.current);
    })().finally(() => { reading.current = null; });
    reading.current = p;
    return p;
  }, []);

  const refresh = useCallback(async (mode: 'auto' | 'manual' = 'auto') => {
    if (!on) { await reload(); return; }
    if (mode === 'auto') { await lifeAuto.trigger('open'); return; }
    setBusy(true);
    try {
      await runLifeRefresh('manual');
    } finally {
      if (alive.current) setBusy(false);
      await reload();
    }
  }, [on, reload]);

  useEffect(() => {
    // 先顯示快取，再（App 準備好之後）背景更新
    void reload();
    if (on) { void lifeAuto.trigger('open'); void locate(); }
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active' && on) { void lifeAuto.trigger('foreground'); void locate(); } });
    return () => sub.remove();
  }, [on, reload]);
  useEffect(() => onLifeChange(() => { void reload(); }), [reload]);
  useEffect(() => onLifeProgress(() => {
    if (alive.current) setJobs(lifeJobs());
    void reload();
  }), [reload]);

  return { ...data, on, busy, jobs, refresh, reload };
}
