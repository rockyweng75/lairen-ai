import { petLiveWeather, petSpaceScene, petStayNow, petTimeOfDay, petWeatherMoods, resolvePetScene, weatherKey, type Forecast, type PetClimate, type PetLiveWeather, type PetScene, type PetSky, type PetSpace, type PetStayWhy, type PetWeatherMood } from '@home/shared';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { lifeFetcher, loadLifeSettings, onLifeChange } from '../../life/data';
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

/** 每 5 分鐘換一次的時間（季節、時段、寵物進出屋跟著走） */
function useTick(ms = 5 * 60000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

export interface PetSceneView { scene: PetScene; climate: PetClimate; moods: PetWeatherMood[]; space: PetSpace; why: PetStayWhy }

/**
 * 畫得出來的背景：季節「依現在月份」、天氣「跟著現在」換成實際值，再依寵物待在哪（室內／戶外）取那個空間的場景。
 * - petId：給了才由寵物自己決定待在哪（petStayNow）；沒給時照傳進來的場景畫（自訂預覽用）
 * - sleeping：作息正在睡；freeze：玩遊戲、朋友來玩時先不換空間
 */
/** out：issue 284 背景散步中一律在戶外 */
export function usePetScene(scene: PetScene, o: { petId?: string; sleeping?: boolean; freeze?: boolean; out?: boolean } = {}): PetSceneView {
  const w = usePetLiveWeather();
  const now = useTick();
  const last = useRef<{ space: PetSpace; why: PetStayWhy } | null>(null);
  return useMemo(() => {
    const r = resolvePetScene(scene, w, now);
    const time = petTimeOfDay(scene, new Date(now));
    if (!o.petId) return { scene: r.scene, climate: r.climate, moods: petWeatherMoods(r.scene, r.climate), space: scene.far === 'window' ? 'in' : 'out', why: 'fixed' };
    let st: { space: PetSpace; why: PetStayWhy } = petStayNow({ petId: o.petId, stay: scene.stay, sky: r.scene.weather as PetSky, climate: r.climate, time, sleeping: o.sleeping, nowMs: now });
    if (o.out) st = { space: 'out', why: 'fixed' };
    else if (o.freeze && last.current) st = last.current;
    last.current = st;
    const drawn = petSpaceScene(r.scene, st.space);
    return { scene: drawn, climate: r.climate, moods: petWeatherMoods(drawn, r.climate), ...st };
  }, [scene, w, now, o.petId, o.sleeping, o.freeze, o.out]);
}
