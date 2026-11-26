import { LIFE_FOREGROUND_DEBOUNCE_MS } from './sources';

/**
 * #87 生活資訊自動更新排程（App 只有一份）：
 * - 還沒 ready（App 啟動、首次設定、首頁還沒畫好）時不跑，只記下「有畫面想更新」，ready 後補跑一次
 * - 模組停用（enabled() 為 false）時不跑
 * - 同時只跑一輪；正在跑時再觸發就併進同一輪
 * - 距離上次自動更新不到 30 秒不再觸發（回前景去抖動；多個生活資訊分頁同時開也只跑一次）
 * 手動下拉不經過這裡（照舊 60 秒間隔，由 lifeFetcher 判斷）。
 */
export type LifeAutoReason = 'open' | 'foreground';

export interface LifeAutoRefreshOptions {
  now: () => number;
  run: () => Promise<unknown>;
  enabled?: () => boolean;
  debounceMs?: number;
}

export function createLifeAutoRefresh(o: LifeAutoRefreshOptions) {
  const debounce = o.debounceMs ?? LIFE_FOREGROUND_DEBOUNCE_MS;
  const enabled = o.enabled ?? (() => true);
  let ready = false;
  let pending = false;
  let last: number | null = null;
  let running: Promise<boolean> | null = null;
  const runs: Array<{ at: number; reason: LifeAutoReason }> = [];

  function start(reason: LifeAutoReason): Promise<boolean> {
    const at = o.now();
    last = at;
    runs.push({ at, reason });
    const p = (async () => {
      try {
        await o.run();
      } catch {
        // 各來源的錯誤已記在結果裡；這裡只確保排程不會卡住
      }
      return true;
    })().finally(() => { running = null; });
    running = p;
    return p;
  }

  /** 觸發一次自動更新；回傳 true 表示真的跑了（或併進正在跑的一輪） */
  function trigger(reason: LifeAutoReason): Promise<boolean> {
    if (!ready) { pending = true; return Promise.resolve(false); }
    if (!enabled()) return Promise.resolve(false);
    if (running) return running;
    if (last !== null && o.now() - last < debounce) return Promise.resolve(false);
    return start(reason);
  }

  return {
    trigger,
    /** 首頁畫好且互動結束後設為 true；回到首次設定（離開家庭）時設回 false */
    setReady(v: boolean) {
      ready = v;
      if (!v) return;
      if (pending) {
        pending = false;
        void trigger('open');
      }
    },
    isReady: () => ready,
    /** 實際跑過的紀錄（測試與除錯用） */
    runs,
  };
}

export type LifeAutoRefresh = ReturnType<typeof createLifeAutoRefresh>;
