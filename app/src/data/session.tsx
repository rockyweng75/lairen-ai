import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import type { AuthResponse, CurrentHouseholdResponse, HouseholdDto, LoginInput, RegisterInput, SyncResponse, UserDto } from '@home/shared';
import { api, ApiError, API_URL, tokens } from './api';
import type { Mutation } from './inventory';
import { persist } from './persist';
import { applySync, dropOptimistic, emptySync, SyncState } from './sync';

type Status = 'loading' | 'signedOut' | 'noHousehold' | 'ready';

/** 待送佇列（不含 apply 函式，可存檔） */
export type QueuedMutation = Omit<Mutation, 'apply'>;

export interface SyncIssue {
  label: string;
  message: string;
}

interface Session {
  status: Status;
  user: UserDto | null;
  household: HouseholdDto | null;
  sync: SyncState;
  /** 即時連線狀態 */
  live: boolean;
  /** 最近一次連線失敗（離線） */
  offline: boolean;
  /** 尚未送到伺服器的變更 */
  outbox: QueuedMutation[];
  register: (input: RegisterInput) => Promise<void>;
  login: (input: LoginInput) => Promise<void>;
  logout: () => Promise<void>;
  reloadHousehold: () => Promise<void>;
  pull: () => Promise<void>;
  /** 寫入：先套用到本機，再依序送出；離線時保留到上線 */
  mutate: (m: Mutation) => void;
  /** 送出失敗（驗證錯誤、衝突）時呼叫，由畫面顯示提示 */
  onIssue: (cb: ((issue: SyncIssue) => void) | null) => void;
}

const SessionContext = createContext<Session | null>(null);
const RETRY_MS = 5000;
const cacheKey = (householdId: string) => `cache.${householdId}`;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<UserDto | null>(null);
  const [household, setHousehold] = useState<HouseholdDto | null>(null);
  const [sync, setSync] = useState<SyncState>(emptySync);
  const [outbox, setOutbox] = useState<QueuedMutation[]>([]);
  const [live, setLive] = useState(false);
  const [offline, setOffline] = useState(false);
  const syncRef = useRef(sync);
  const outboxRef = useRef(outbox);
  const householdRef = useRef<string | null>(null);
  const socket = useRef<Socket | null>(null);
  const flushing = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const issueCb = useRef<((i: SyncIssue) => void) | null>(null);

  const setSyncBoth = useCallback((fn: (s: SyncState) => SyncState) => {
    syncRef.current = fn(syncRef.current);
    setSync(syncRef.current);
  }, []);
  const setOutboxBoth = useCallback((fn: (o: QueuedMutation[]) => QueuedMutation[]) => {
    outboxRef.current = fn(outboxRef.current);
    setOutbox(outboxRef.current);
  }, []);

  // 快取寫回（同步快照＋待送佇列）
  useEffect(() => {
    const hid = householdRef.current;
    if (!hid || status !== 'ready') return;
    const t = setTimeout(() => persist.write(cacheKey(hid), { sync, outbox }).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [sync, outbox, status]);

  const signOutLocal = useCallback(() => {
    socket.current?.close();
    socket.current = null;
    householdRef.current = null;
    setUser(null);
    setHousehold(null);
    setSyncBoth(() => emptySync);
    setOutboxBoth(() => []);
    setStatus('signedOut');
  }, [setSyncBoth, setOutboxBoth]);

  const pull = useCallback(async () => {
    const cursor = syncRef.current.cursor;
    const q = cursor ? `?since=${encodeURIComponent(cursor)}` : '';
    try {
      const res = await api<SyncResponse>('GET', `/sync${q}`);
      setOffline(false);
      setSyncBoth((s) => applySync(s, res));
      const hh = res.changes.household?.[0] as { name?: string } | undefined;
      if (hh?.name) setHousehold((h) => (h ? { ...h, name: hh.name! } : h));
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) setOffline(true);
      throw e;
    }
  }, [setSyncBoth]);

  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    let sentAny = false;
    try {
      while (outboxRef.current.length) {
        const m = outboxRef.current[0];
        try {
          await api('method' in m ? m.method : 'POST', m.path, m.body);
          setOffline(false);
        } catch (e) {
          if (e instanceof ApiError && e.status === 0) {
            setOffline(true);
            if (retryTimer.current) clearTimeout(retryTimer.current);
            retryTimer.current = setTimeout(() => flush().catch(() => {}), RETRY_MS);
            return;
          }
          // 伺服器拒絕：移除這筆，改用伺服器版本並通知畫面
          const message =
            e instanceof ApiError
              ? e.problem.type === 'conflict' ? `${e.problem.title}，已改用最新版本` : e.problem.title
              : '送出失敗';
          issueCb.current?.({ label: m.label, message });
        }
        setOutboxBoth((o) => o.filter((x) => x.id !== m.id));
        setSyncBoth((s) => dropOptimistic(s, m.id));
        sentAny = true;
      }
    } finally {
      flushing.current = false;
      if (sentAny) pull().catch(() => {});
    }
  }, [pull, setOutboxBoth, setSyncBoth]);

  const mutate = useCallback(
    (m: Mutation) => {
      const { apply, ...queued } = m;
      if (apply) setSyncBoth(apply);
      setOutboxBoth((o) => [...o, queued]);
      flush().catch(() => {});
    },
    [flush, setOutboxBoth, setSyncBoth],
  );

  const loadCache = useCallback(
    async (householdId: string) => {
      const cached = await persist.read<{ sync: SyncState; outbox: QueuedMutation[] }>(cacheKey(householdId));
      setSyncBoth(() => cached?.sync ?? emptySync);
      setOutboxBoth(() => cached?.outbox ?? []);
    },
    [setSyncBoth, setOutboxBoth],
  );

  const reloadHousehold = useCallback(async () => {
    let hh: HouseholdDto | null;
    try {
      hh = (await api<CurrentHouseholdResponse>('GET', '/households/current')).household;
      await persist.write('lastHousehold', hh);
    } catch (e) {
      // 離線開啟：沿用上次的家庭與快取
      if (e instanceof ApiError && e.status === 0) {
        setOffline(true);
        hh = await persist.read<HouseholdDto>('lastHousehold');
        if (!hh) throw e;
      } else throw e;
    }
    if (hh?.id !== householdRef.current) {
      householdRef.current = hh?.id ?? null;
      if (hh) await loadCache(hh.id);
      else {
        setSyncBoth(() => emptySync);
        setOutboxBoth(() => []);
      }
    }
    setHousehold(hh);
    setStatus(hh ? 'ready' : 'noHousehold');
    socket.current?.disconnect().connect(); // 重新分房
    if (hh) {
      await pull().catch(() => {});
      flush().catch(() => {});
    }
  }, [pull, flush, loadCache, setSyncBoth, setOutboxBoth]);

  const afterAuth = useCallback(
    async (r: AuthResponse) => {
      await tokens.save(r);
      setUser(r.user);
      await persist.write('lastUser', r.user);
      await reloadHousehold();
    },
    [reloadHousehold],
  );

  useEffect(() => {
    tokens.onSignedOut(signOutLocal);
    (async () => {
      if (!(await tokens.load())) return setStatus('signedOut');
      try {
        const me = await api<UserDto>('GET', '/auth/me').catch(async (e) => {
          if (e instanceof ApiError && e.status === 0) {
            const u = await persist.read<UserDto>('lastUser');
            if (u) return u;
          }
          throw e;
        });
        setUser(me);
        await reloadHousehold();
      } catch {
        await tokens.clear();
        setStatus('signedOut');
      }
    })();
    return () => tokens.onSignedOut(null);
  }, [signOutLocal, reloadHousehold]);

  // 即時通知：收到 changed 後拉增量；重新連上時送出待送佇列
  useEffect(() => {
    if (!user) return;
    const s = io(`${API_URL}/household`, { auth: (cb) => cb({ token: tokens.access }), transports: ['websocket'] });
    socket.current = s;
    s.on('ready', () => {
      setLive(true);
      setOffline(false);
      pull().catch(() => {});
      flush().catch(() => {});
    });
    s.on('disconnect', () => setLive(false));
    s.on('changed', () =>
      pull().catch((e) => {
        // 被移出家庭：回到開始設定
        if (e instanceof ApiError && e.problem.type === 'no-household') reloadHousehold().catch(() => {});
      }),
    );
    s.on('unauthorized', () => setLive(false));
    return () => {
      s.close();
      socket.current = null;
      setLive(false);
    };
  }, [user, pull, flush, reloadHousehold]);

  // 網頁版：瀏覽器回到線上時立即重送（手機版靠重試計時與即時連線恢復）
  useEffect(() => {
    const w = globalThis as unknown as { addEventListener?: (e: string, f: () => void) => void; removeEventListener?: (e: string, f: () => void) => void };
    const onOnline = () => {
      flush().catch(() => {});
      pull().catch(() => {});
    };
    w.addEventListener?.('online', onOnline);
    return () => {
      w.removeEventListener?.('online', onOnline);
      if (retryTimer.current) clearTimeout(retryTimer.current);
    };
  }, [flush, pull]);

  const value = useMemo<Session>(
    () => ({
      status, user, household, sync, live, offline, outbox, pull, reloadHousehold, mutate,
      onIssue: (cb) => (issueCb.current = cb),
      register: async (input) => afterAuth(await api<AuthResponse>('POST', '/auth/register', input)),
      login: async (input) => afterAuth(await api<AuthResponse>('POST', '/auth/login', input)),
      logout: async () => {
        await tokens.clear();
        signOutLocal();
      },
    }),
    [status, user, household, sync, live, offline, outbox, pull, reloadHousehold, mutate, afterAuth, signOutLocal],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession 需要在 SessionProvider 內使用');
  return s;
}
