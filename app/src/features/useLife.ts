import {
  cachedCalendar, cachedDraws, fetchAirQuality, fetchCwaAlerts, fetchRail, fetchRecalls, fetchSuspension, fetchWeather, oilHistory, refreshLife, taipeiDate, weatherKey,
  type AirQuality, type CalendarDay, type InvoiceDraw, type RecallNotice, type Suspension,
  type CwaAlert, type Departure, type Forecast, type LifeKeys, type LifeResult, type LifeSettings, type LifeSourceId, type OilPrice,
} from '@home/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { emitLifeChange, lifeFetcher, loadClaimed, loadLifeKeys, loadLifeSettings, loadRecallIgnored, onLifeChange, setLifeEnabled } from '../data/life';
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
}

const EMPTY: LifeData = { settings: null, keys: {}, weather: {}, rails: {}, oil: [], alerts: null, usage: {}, paused: {}, air: {}, draws: [], calendar: [], recalls: null, suspension: null, claimed: {}, recallIgnored: new Set() };

/** 只讀快取組成畫面資料（不發請求） */
async function readAll(settings: LifeSettings, keys: LifeKeys, nowMs: number): Promise<Omit<LifeData, 'settings' | 'keys'>> {
  const today = taipeiDate(nowMs);
  const weather: Record<string, LifeResult<Forecast>> = {};
  for (const loc of settings.locations) {
    const r = await fetchWeather(lifeFetcher, loc, 'cacheOnly');
    if (r) weather[weatherKey(loc)] = r;
  }
  const air: Record<string, LifeResult<AirQuality>> = {};
  for (const loc of settings.locations) {
    const r = await fetchAirQuality(lifeFetcher, loc.district, 'cacheOnly');
    if (r) air[loc.district] = r;
  }
  const rails: Record<string, LifeResult<Departure[]>> = {};
  for (const r of settings.rails) {
    const res = await fetchRail(lifeFetcher, r.kind, r.from, r.to, today, 'cacheOnly');
    // 高鐵只有 TDX（不帶權杖會拒絕）：沒有金鑰也沒有快取時直接提示要金鑰；台鐵沒金鑰時用官方每日時刻表
    rails[r.id] = r.kind === 'THSR' && !keys.tdx && !res.data ? { ...res, status: 'error', error: 'needKey' } : res;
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
      const [settings, keys] = await Promise.all([loadLifeSettings(), loadLifeKeys()]);
      await refreshLife(lifeFetcher, settings, keys, Date.now(), mode);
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
