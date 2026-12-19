import { petLiveWeather, petWeatherMoods, resolvePetScene, weatherKey, type Forecast, type PetClimate, type PetLiveWeather, type PetScene, type PetWeatherMood } from '@home/shared';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { lifeFetcher, loadLifeSettings, onLifeChange } from '../../../data/life';
import { isModuleOn } from '../../../data/modules';
import { useSession } from '../../../data/session';
import { useModuleLocks } from '../../../features/AppLock';

/**
 * issue 197 寵物背景「跟著現在」：只讀首頁生活資訊已快取的預報（第一個地點），不另外抓網路、不送位置。
 * 生活資訊模組停用或上鎖時當作沒有天氣（退回晴）。所有畫面共用一份，每 10 分鐘與生活資訊更新時重讀。
 */
let live: PetLiveWeather | null = null;
let started = false;
const subs = new Set<() => void>();

async function reload() {
  try {
    const home = (await loadLifeSettings()).locations[0];
    const f = home ? (await lifeFetcher.cached<Forecast>(weatherKey(home)))?.data ?? null : null;
    const next = petLiveWeather(f, Date.now());
    if (JSON.stringify(next) !== JSON.stringify(live)) { live = next; subs.forEach((cb) => cb()); }
  } catch {
    // 讀不到快取：維持原本的
  }
}

function start() {
  if (started) return;
  started = true;
  void reload();
  onLifeChange(() => void reload());
  setInterval(() => void reload(), 10 * 60000);
}

const subscribe = (cb: () => void) => { subs.add(cb); return () => { subs.delete(cb); }; };
const snapshot = () => live;

/** 現在的天氣（模組停用、上鎖或沒有快取時 null） */
export function usePetLiveWeather(): PetLiveWeather | null {
  const { sync } = useSession();
  const { hidden } = useModuleLocks();
  useEffect(start, []);
  const w = useSyncExternalStore(subscribe, snapshot, snapshot);
  return isModuleOn(sync, 'life') && !hidden.has('life') ? w : null;
}

/** 畫得出來的背景（「跟著現在」換成實際天氣）、冷熱與天氣動作情境 */
export function usePetScene(scene: PetScene): { scene: PetScene; climate: PetClimate; moods: PetWeatherMood[] } {
  const w = usePetLiveWeather();
  return useMemo(() => {
    const r = resolvePetScene(scene, w);
    return { ...r, moods: petWeatherMoods(r.scene, r.climate) };
  }, [scene, w]);
}
