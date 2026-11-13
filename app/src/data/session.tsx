import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import type { AuthResponse, CurrentHouseholdResponse, HouseholdDto, LoginInput, RegisterInput, SyncResponse, UserDto } from '@home/shared';
import { api, ApiError, API_URL, tokens } from './api';
import { applySync, emptySync, SyncState } from './sync';

type Status = 'loading' | 'signedOut' | 'noHousehold' | 'ready';

interface Session {
  status: Status;
  user: UserDto | null;
  household: HouseholdDto | null;
  sync: SyncState;
  /** 即時連線狀態 */
  live: boolean;
  register: (input: RegisterInput) => Promise<void>;
  login: (input: LoginInput) => Promise<void>;
  logout: () => Promise<void>;
  /** 加入或建立家庭後重新讀取 */
  reloadHousehold: () => Promise<void>;
  pull: () => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<UserDto | null>(null);
  const [household, setHousehold] = useState<HouseholdDto | null>(null);
  const [sync, setSync] = useState<SyncState>(emptySync);
  const [live, setLive] = useState(false);
  const cursor = useRef<string | null>(null);
  const socket = useRef<Socket | null>(null);

  const signOutLocal = useCallback(() => {
    socket.current?.close();
    socket.current = null;
    cursor.current = null;
    setUser(null);
    setHousehold(null);
    setSync(emptySync);
    setStatus('signedOut');
  }, []);

  const pull = useCallback(async () => {
    const q = cursor.current ? `?since=${encodeURIComponent(cursor.current)}` : '';
    const res = await api<SyncResponse>('GET', `/sync${q}`);
    cursor.current = res.cursor;
    setSync((s) => applySync(s, res));
    const hh = res.changes.household?.[0] as { name?: string; isDeleted?: boolean } | undefined;
    if (hh?.name) setHousehold((h) => (h ? { ...h, name: hh.name! } : h));
  }, []);

  const reloadHousehold = useCallback(async () => {
    const { household } = await api<CurrentHouseholdResponse>('GET', '/households/current');
    setHousehold(household);
    cursor.current = null;
    setSync(emptySync);
    setStatus(household ? 'ready' : 'noHousehold');
    socket.current?.disconnect().connect(); // 重新分房
    if (household) await pull();
  }, [pull]);

  const afterAuth = useCallback(
    async (r: AuthResponse) => {
      await tokens.save(r);
      setUser(r.user);
      await reloadHousehold();
    },
    [reloadHousehold],
  );

  useEffect(() => {
    tokens.onSignedOut(signOutLocal);
    (async () => {
      if (!(await tokens.load())) return setStatus('signedOut');
      try {
        setUser(await api<UserDto>('GET', '/auth/me'));
        await reloadHousehold();
      } catch {
        await tokens.clear();
        setStatus('signedOut');
      }
    })();
    return () => tokens.onSignedOut(null);
  }, [signOutLocal, reloadHousehold]);

  // 即時通知：收到 changed 後拉增量
  useEffect(() => {
    if (!user) return;
    const s = io(`${API_URL}/household`, { auth: (cb) => cb({ token: tokens.access }), transports: ['websocket'] });
    socket.current = s;
    s.on('ready', () => {
      setLive(true);
      pull().catch(() => {});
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
  }, [user, pull, reloadHousehold]);

  const value = useMemo<Session>(
    () => ({
      status, user, household, sync, live, pull, reloadHousehold,
      register: async (input) => afterAuth(await api<AuthResponse>('POST', '/auth/register', input)),
      login: async (input) => afterAuth(await api<AuthResponse>('POST', '/auth/login', input)),
      logout: async () => {
        await tokens.clear();
        signOutLocal();
      },
    }),
    [status, user, household, sync, live, pull, reloadHousehold, afterAuth, signOutLocal],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession 需要在 SessionProvider 內使用');
  return s;
}
