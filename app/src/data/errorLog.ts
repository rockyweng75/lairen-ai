import { redact } from '@home/shared';

/**
 * 錯誤紀錄與記錄遮罩（#57；#86 診斷日誌經 onErrorCaptured 接收）：
 * - 只放在記憶體，最多 50 筆，不寫進儲存、不同步
 * - 每一筆都先經過 redact()（金鑰、權杖、邀請碼、發票號碼、Email、電話、金額）
 * - 正式版：console.log／info／debug 不輸出；warn／error 遮蔽後才輸出並記錄
 */
export interface ErrorEntry { at: string; level: 'error' | 'warn'; text: string }
export const ERROR_LOG_LIMIT = 50;

const entries: ErrorEntry[] = [];
const listeners = new Set<() => void>();
const captureListeners = new Set<(e: ErrorEntry) => void>();

/** 每記一筆就通知（#86 診斷日誌接這裡，持久保存在加密區） */
export function onErrorCaptured(cb: (e: ErrorEntry) => void): () => void {
  captureListeners.add(cb);
  return () => { captureListeners.delete(cb); };
}

export function captureError(level: ErrorEntry['level'], ...args: unknown[]): ErrorEntry {
  const text = redact(args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}${a.stack ? `\n${a.stack.split('\n').slice(1, 4).join('\n')}` : ''}` : typeof a === 'string' ? a : safe(a))).join(' ')).slice(0, 2000);
  const e = { at: new Date().toISOString(), level, text };
  entries.push(e);
  if (entries.length > ERROR_LOG_LIMIT) entries.splice(0, entries.length - ERROR_LOG_LIMIT);
  listeners.forEach((l) => l());
  captureListeners.forEach((l) => { try { l(e); } catch { /* 日誌失敗不影響原本的錯誤處理 */ } });
  return e;
}
const safe = (v: unknown) => { try { return JSON.stringify(v); } catch { return String(v); } };

export const errorLog = (): ErrorEntry[] => [...entries];
export function clearErrorLog(): void {
  entries.length = 0;
  listeners.forEach((l) => l());
}
export function subscribeErrorLog(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** 已遮蔽的錯誤紀錄文字（#86 回報問題改用診斷日誌 diagLog，這裡保留給安全性畫面） */
export const errorReportPreview = () => entries.map((e) => `${e.at} ${e.level === 'error' ? '錯誤' : '警告'}：${e.text}`).join('\n\n');

let installed = false;
/** 包裝 console 與全域錯誤處理；開 App 時呼叫一次 */
export function installLogGuards(opts: { production?: boolean; target?: Console; global?: typeof globalThis } = {}): void {
  if (installed && !opts.target) return;
  installed = true;
  const c = opts.target ?? console;
  const production = opts.production ?? (typeof __DEV__ !== 'undefined' ? !__DEV__ : process.env.NODE_ENV === 'production');
  const origWarn = c.warn.bind(c);
  const origError = c.error.bind(c);
  c.warn = (...args: unknown[]) => origWarn(captureError('warn', ...args).text);
  c.error = (...args: unknown[]) => origError(captureError('error', ...args).text);
  if (production) {
    const noop = () => undefined;
    c.log = noop;
    c.info = noop;
    c.debug = noop;
  }
  const g = (opts.global ?? globalThis) as typeof globalThis & {
    ErrorUtils?: { getGlobalHandler(): (e: unknown, fatal?: boolean) => void; setGlobalHandler(h: (e: unknown, fatal?: boolean) => void): void };
    addEventListener?: (t: string, h: (e: { error?: unknown; reason?: unknown; message?: string }) => void) => void;
  };
  if (g.ErrorUtils) {
    const prev = g.ErrorUtils.getGlobalHandler();
    g.ErrorUtils.setGlobalHandler((e, fatal) => {
      captureError('error', e);
      prev?.(e, fatal);
    });
  }
  // 網頁版：視窗層級的錯誤（ErrorUtils 在網頁收不到）
  if (typeof g.addEventListener === 'function') {
    g.addEventListener('error', (e) => { captureError('error', e.error ?? e.message); });
    g.addEventListener('unhandledrejection', (e) => { captureError('error', e.reason); });
  }
}
