import {
  accessModeOf, createLifeAutoRefresh, refreshLife, resolveMeteoAccess, resolveTdxAccess, taipeiDate,
  type Entitlement, type LifeJob, type LifeJobDone, type LifeJobKind, type LifeKeys, type LifeSettings, type MeteoAccessArg, type TdxAccessArg,
} from '@home/shared';
import { loadEntitlement, subscriptionUrl } from './entitlement';
import { emitLifeChange, isLifeEnabled, lifeFetcher, loadEffectiveLifeKeys, loadLifeSettings, setLifeNetworkReady } from './life';

/**
 * #87 生活資訊更新：整個 App 只有一份排程與進度。
 * - 每個來源一完成就通知畫面（onLifeProgress），畫面只重讀快取，不等其他來源
 * - App 啟動、首次設定期間不更新；首頁畫好且互動結束後才 markLifeReady()
 * - 自動更新（開畫面、回前景）距離上次不到 30 秒不再觸發；手動下拉照舊（每個資料 60 秒間隔由 lifeFetcher 判斷）
 */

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

export type LifeJobState = 'loading' | 'ok' | 'error';
export interface LifeJobProgress { kind: LifeJobKind; state: LifeJobState; error?: string }

let jobs: Record<string, LifeJobProgress> = {};
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((cb) => { try { cb(); } catch { /* 單一畫面錯誤不影響其他 */ } });

/** 每個來源的進度變了（開始、完成、失敗）就通知 */
export const onLifeProgress = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
/** 目前這一輪各工作的狀態（工作 id：weather:<區>、air:<區>、rail:<路線 id>、oil、invoice…） */
export const lifeJobs = (): Readonly<Record<string, LifeJobProgress>> => jobs;

/** 某一類卡片的狀態：有任何一個還在更新就是 loading；否則有失敗就是 error */
export function kindState(all: Readonly<Record<string, LifeJobProgress>>, kind: LifeJobKind, id?: string): LifeJobProgress | null {
  if (id) return all[id] ?? null;
  const list = Object.values(all).filter((j) => j.kind === kind);
  if (!list.length) return null;
  return list.find((j) => j.state === 'loading') ?? list.find((j) => j.state === 'error') ?? list[0];
}

/** 跑一輪更新（各來源各自完成、各自通知）；回傳各來源結果 */
export async function runLifeRefresh(mode: 'auto' | 'manual'): Promise<LifeJobDone[]> {
  const [settings, { keys }, entitlement] = await Promise.all([loadLifeSettings(), loadEffectiveLifeKeys(), loadEntitlement()]);
  const now = Date.now();
  const today = taipeiDate(now);
  const meteo = meteoAccessFor(settings, keys, entitlement, today);
  const access = { rail: tdxAccessFor(settings, keys, entitlement, today).rail, weather: meteo.weather, air: meteo.air };
  try {
    return await refreshLife(lifeFetcher, settings, keys, now, mode, access, {
      onStart: (list: LifeJob[]) => {
        jobs = Object.fromEntries(list.map((j) => [j.id, { kind: j.kind, state: 'loading' as const }]));
        notify();
      },
      onResult: (d) => {
        jobs = { ...jobs, [d.id]: { kind: d.kind, state: d.ok ? 'ok' : 'error', ...(d.error ? { error: d.error } : {}) } };
        notify();
      },
    });
  } finally {
    // 推播排程等只在一輪結束時重算一次（畫面已由 onLifeProgress 逐一更新）
    emitLifeChange();
  }
}

/** 自動更新排程（整個 App 一份）：模組開啟才跑 */
export const lifeAuto = createLifeAutoRefresh({ now: () => Date.now(), enabled: isLifeEnabled, run: () => runLifeRefresh('auto') });

/**
 * 首頁畫好、互動結束後才執行（RN 0.88 移除了 InteractionManager，官方建議改用 requestIdleCallback）：
 * 先等下一個畫格（畫面已畫出），再等主執行緒閒置（最多等 timeoutMs）。回傳取消函式。
 */
export function afterInteractions(cb: () => void, timeoutMs = 2000): () => void {
  let cancelled = false;
  let idle: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const run = () => { if (!cancelled) cb(); };
  const g = globalThis as { requestAnimationFrame?: (f: () => void) => number; requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (h: number) => void };
  const whenIdle = () => {
    if (cancelled) return;
    if (typeof g.requestIdleCallback === 'function') idle = g.requestIdleCallback(run, { timeout: timeoutMs });
    else timer = setTimeout(run, 0);
  };
  if (typeof g.requestAnimationFrame === 'function') g.requestAnimationFrame(whenIdle);
  else timer = setTimeout(whenIdle, 0);
  return () => {
    cancelled = true;
    if (idle !== null) g.cancelIdleCallback?.(idle);
    if (timer) clearTimeout(timer);
  };
}

let readyWaiters: Array<() => void> = [];
/** 首頁畫好且互動結束：允許生活資訊請求，補跑畫面先前要求的自動更新 */
export function markLifeReady(ready = true) {
  setLifeNetworkReady(ready);
  lifeAuto.setReady(ready);
  if (ready) {
    const w = readyWaiters;
    readyWaiters = [];
    w.forEach((cb) => cb());
  }
}
/** 等到可以發生活資訊請求（家庭計劃月曆的辦公日曆也等這個） */
export const whenLifeReady = (): Promise<void> => (lifeAuto.isReady() ? Promise.resolve() : new Promise((resolve) => { readyWaiters.push(resolve); }));
