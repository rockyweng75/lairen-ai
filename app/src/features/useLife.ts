import {
  fetchCwaAlerts, fetchRail, fetchWeather, oilHistory, refreshLife, taipeiDate, weatherKey,
  type CwaAlert, type Departure, type Forecast, type LifeKeys, type LifeResult, type LifeSettings, type LifeSourceId, type OilPrice,
} from '@home/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { emitLifeChange, lifeFetcher, loadLifeKeys, loadLifeSettings, onLifeChange, setLifeEnabled } from '../data/life';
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
}

const EMPTY: LifeData = { settings: null, keys: {}, weather: {}, rails: {}, oil: [], alerts: null, usage: {}, paused: {} };

/** 只讀快取組成畫面資料（不發請求） */
async function readAll(settings: LifeSettings, keys: LifeKeys, nowMs: number): Promise<Omit<LifeData, 'settings' | 'keys'>> {
  const today = taipeiDate(nowMs);
  const weather: Record<string, LifeResult<Forecast>> = {};
  for (const loc of settings.locations) {
    const r = await fetchWeather(lifeFetcher, loc, 'cacheOnly');
    if (r) weather[weatherKey(loc)] = r;
  }
  const rails: Record<string, LifeResult<Departure[]>> = {};
  for (const r of settings.rails) rails[r.id] = await fetchRail(lifeFetcher, r.kind, r.from, r.to, today, 'cacheOnly');
  const alerts = keys.cwa ? await fetchCwaAlerts(lifeFetcher, keys.cwa, 'cacheOnly') : null;
  const usage = await lifeFetcher.usage();
  const paused: Partial<Record<LifeSourceId, number>> = {};
  for (const s of ['weather', 'tdxTimetable', 'tdxBus', 'oil', 'cwaAlert'] as LifeSourceId[]) {
    const u = await lifeFetcher.pausedUntil(s);
    if (u) paused[s] = u;
  }
  return { weather, rails, oil: await oilHistory(lifeFetcher), alerts, usage, paused };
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
