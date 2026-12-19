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
