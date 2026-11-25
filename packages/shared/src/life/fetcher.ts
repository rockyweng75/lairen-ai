import {
  LIFE_AUTO_STOP_RATIO, LIFE_BACKOFF_BASE_MS, LIFE_BACKOFF_MAX_MS, LIFE_FAIL_PAUSE_AFTER, LIFE_FAIL_PAUSE_MS, LIFE_MANUAL_MIN_MS, LIFE_SOURCES,
  type LifeSourceId,
} from './sources';
import { taipeiDate } from './time';

/**
 * 生活資訊統一的請求排程器（lifeFetcher）：所有對外呼叫都經過這裡。
 * 負責快取（TTL 內不重送）、每台裝置每日預算（用到 80% 停止自動更新，只允許手動）、
 * 同一資料同時只發一個請求（去重）、429／5xx 退避（Retry-After 或指數退避，連續失敗暫停 15 分鐘）、
 * 離線與模組停用時不發請求、手動更新至少間隔 60 秒。純函式＋可注入 fetch、時鐘與儲存，方便用假時鐘測試。
 */

export interface LifeResponse {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}
export type LifeFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<LifeResponse>;

/** 裝置上的鍵值儲存（App 用 persist；測試用記憶體） */
export interface LifeStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string | null): Promise<void>;
}

export type LifeMode = 'auto' | 'manual' | 'cacheOnly';
export type LifeStatus = 'fresh' | 'cached' | 'stale' | 'disabled' | 'offline' | 'paused' | 'budget' | 'tooSoon' | 'error';

export interface LifeResult<T> {
  data: T | null;
  /** 資料取得時間（ms）；沒有資料時 null */
  at: number | null;
  status: LifeStatus;
  /** 失敗原因代碼：network（含網頁版 CORS）、http-<狀態>、parse、unauthorized */
  error?: string;
}

export interface LifeRequest<T> {
  /** 快取鍵（同一資料同一個鍵） */
  key: string;
  source: LifeSourceId;
  url: string;
  init?: { method?: string; headers?: Record<string, string>; body?: string };
  ttl: number;
  parse: (text: string) => T;
  mode?: LifeMode;
  /** 忽略 TTL（例：油價時程已判斷該抓） */
  force?: boolean;
}

interface FailState { count: number; until: number }
export interface LifeFetcherState {
  day: string;
  used: Partial<Record<LifeSourceId, number>>;
  fails: Partial<Record<LifeSourceId, FailState>>;
  lastManual: Record<string, number>;
}

export interface LifeFetcherOptions {
  fetch: LifeFetch;
  store: LifeStore;
  now?: () => number;
  isOnline?: () => boolean;
  /** 模組停用時回傳 false：不發出任何查詢 */
  enabled?: () => boolean;
  /** 不受模組開關影響的來源（#83 家庭計劃月曆的辦公日曆）：仍走同一套快取、預算與退避 */
  alwaysOn?: LifeSourceId[];
  /** 每次成功取得回應後通知（供應商服務用量統計：位元組數以 UTF-8 計） */
  onResponse?: (info: { source: LifeSourceId; url: string; bytes: number }) => void;
  /** 覆寫每日預算（測試用） */
  budgets?: Partial<Record<LifeSourceId, number>>;
}

const STATE_KEY = 'life.fetcher';
const cacheKey = (k: string) => `life.cache.${k}`;
const emptyState = (day: string): LifeFetcherState => ({ day, used: {}, fails: {}, lastManual: {} });

/** 自動更新的上限：每日預算的 80%（至少 1 次） */
export const autoLimit = (budget: number) => Math.max(1, Math.floor(budget * LIFE_AUTO_STOP_RATIO));

/** Retry-After：秒數或 HTTP 日期 */
export function retryAfterMs(header: string | null, now: number): number | null {
  if (!header) return null;
  const sec = Number(header);
  if (Number.isFinite(sec) && sec >= 0) return sec * 1000;
  const at = Date.parse(header);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

export function backoffMs(failCount: number): number {
  return Math.min(LIFE_BACKOFF_MAX_MS, LIFE_BACKOFF_BASE_MS * 2 ** Math.max(0, failCount - 1));
}

export function createLifeFetcher(opts: LifeFetcherOptions) {
  const now = opts.now ?? (() => Date.now());
  const online = opts.isOnline ?? (() => true);
  const enabled = opts.enabled ?? (() => true);
  const alwaysOn = new Set(opts.alwaysOn ?? []);
  const inflight = new Map<string, Promise<LifeResult<unknown>>>();
  let state: LifeFetcherState | null = null;
  /** 第一次讀狀態時同時進來的請求共用同一次讀取（否則各自建立狀態物件，用量與失敗紀錄會互相覆蓋） */
  let loading: Promise<LifeFetcherState> | null = null;
  /** 這個工作階段實際送出的請求（測試與除錯用） */
  const log: Array<{ at: number; source: LifeSourceId; key: string; mode: LifeMode }> = [];

  const budgetOf = (s: LifeSourceId) => opts.budgets?.[s] ?? LIFE_SOURCES[s].dailyBudget;

  async function load(): Promise<LifeFetcherState> {
    const day = taipeiDate(now());
    if (!state) {
      loading ??= (async () => {
        try {
          const raw = await opts.store.get(STATE_KEY);
          return raw ? (JSON.parse(raw) as LifeFetcherState) : emptyState(day);
        } catch {
          return emptyState(day);
        }
      })();
      const loaded = await loading;
      state ??= loaded;
    }
    // 換日：預算歸零（暫停與退避保留到期限）
    if (state.day !== day) state = { ...emptyState(day), fails: state.fails };
    return state;
  }
  const save = async () => { if (state) await opts.store.set(STATE_KEY, JSON.stringify(state)); };

  async function readCache<T>(key: string): Promise<{ data: T; at: number } | null> {
    try {
      const raw = await opts.store.get(cacheKey(key));
      return raw ? (JSON.parse(raw) as { data: T; at: number }) : null;
    } catch {
      return null;
    }
  }

  async function run<T>(req: LifeRequest<T>): Promise<LifeResult<T>> {
    const mode = req.mode ?? 'auto';
    const cached = await readCache<T>(req.key);
    const fromCache = (status: LifeStatus, error?: string): LifeResult<T> => ({ data: cached?.data ?? null, at: cached?.at ?? null, status, ...(error ? { error } : {}) });
    if (!enabled() && !alwaysOn.has(req.source)) return fromCache('disabled');
    if (mode === 'cacheOnly') return fromCache(cached ? 'cached' : 'stale');
    const t = now();
    if (cached && !req.force && mode === 'auto' && t - cached.at < req.ttl) return fromCache('cached');
    const st = await load();
    if (mode === 'manual') {
      const last = st.lastManual[req.key];
      if (last !== undefined && t - last < LIFE_MANUAL_MIN_MS) return fromCache('tooSoon');
      // 手動也尊重 TTL：資料還新就不重送（公車到站 TTL 30 秒）
      if (cached && !req.force && t - cached.at < Math.min(req.ttl, LIFE_MANUAL_MIN_MS)) return fromCache('cached');
    }
    if (!online()) return fromCache('offline');
    const fail = st.fails[req.source];
    if (fail && fail.until > t) return fromCache('paused');
    const used = st.used[req.source] ?? 0;
    const budget = budgetOf(req.source);
    if (used >= budget || (mode === 'auto' && used >= autoLimit(budget))) return fromCache('budget');

    st.used[req.source] = used + 1;
    if (mode === 'manual') st.lastManual[req.key] = t;
    log.push({ at: t, source: req.source, key: req.key, mode });
    await save();

    const failed = async (error: string, wait: number | null): Promise<LifeResult<T>> => {
      const count = (st.fails[req.source]?.count ?? 0) + 1;
      const until = count >= LIFE_FAIL_PAUSE_AFTER ? t + LIFE_FAIL_PAUSE_MS : t + (wait ?? backoffMs(count));
      st.fails[req.source] = { count, until };
      await save();
      return fromCache('error', error);
    };

    let res: LifeResponse;
    try {
      res = await opts.fetch(req.url, req.init);
    } catch {
      // 網頁版 CORS 失敗也會落在這裡
      return failed('network', null);
    }
    // 權杖過期：不退避，讓呼叫端換權杖後馬上重試（連續 3 次仍會暫停）
    if (res.status === 401 || res.status === 403) return failed('unauthorized', 0);
    if (res.status === 429 || res.status >= 500) return failed(`http-${res.status}`, retryAfterMs(res.headers.get('retry-after'), t));
    if (res.status < 200 || res.status >= 300) return failed(`http-${res.status}`, null);
    let data: T;
    try {
      const text = await res.text();
      opts.onResponse?.({ source: req.source, url: req.url, bytes: utf8Length(text) });
      data = req.parse(text);
    } catch {
      return failed('parse', null);
    }
    delete st.fails[req.source];
    await save();
    await opts.store.set(cacheKey(req.key), JSON.stringify({ data, at: t }));
    return { data, at: t, status: 'fresh' };
  }

  return {
    /** 取資料：TTL 內用快取；同一個鍵同時只發一個請求 */
    request<T>(req: LifeRequest<T>): Promise<LifeResult<T>> {
      // 只讀快取不參與去重：否則畫面讀快取時剛好開始更新，更新會併進「只讀快取」而沒有真的發出請求
      if (req.mode === 'cacheOnly') return run(req);
      const running = inflight.get(req.key);
      if (running) return running as Promise<LifeResult<T>>;
      const p = run(req).finally(() => inflight.delete(req.key));
      inflight.set(req.key, p as Promise<LifeResult<unknown>>);
      return p;
    },
    /** 只讀快取（桌面小工具、推播用，不發請求） */
    cached<T>(key: string) {
      return readCache<T>(key);
    },
    async writeCache<T>(key: string, data: T) {
      await opts.store.set(cacheKey(key), JSON.stringify({ data, at: now() }));
    },
    /** 今天各來源已用請求數（設定頁「今天已用 N 次」） */
    async usage(): Promise<Partial<Record<LifeSourceId, number>>> {
      return { ...(await load()).used };
    },
    /** 該來源目前是否因連續失敗暫停（15 分鐘）與到何時；一般退避不算 */
    async pausedUntil(source: LifeSourceId): Promise<number | null> {
      const f = (await load()).fails[source];
      return f && f.count >= LIFE_FAIL_PAUSE_AFTER && f.until > now() ? f.until : null;
    },
    log,
  };
}

export type LifeFetcher = ReturnType<typeof createLifeFetcher>;

/** 字串的 UTF-8 位元組數（不依賴 TextEncoder） */
export function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; }
    else n += 3;
  }
  return n;
}

/** 記憶體儲存（測試、網頁版沒有 localStorage 時） */
export function memoryLifeStore(): LifeStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    async get(k) { return data.get(k) ?? null; },
    async set(k, v) { if (v === null) data.delete(k); else data.set(k, v); },
  };
}
