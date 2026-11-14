import { applyOp, emptyMaterialized, HlcClock, materialize, type Materialized, type ModuleKey, type Op, type Role } from '@home/shared';
import * as Crypto from 'expo-crypto';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { mutations, type Mutation } from './mutations';
import { opStore } from './opstore';
import { persist } from './persist';
import { getRow, type SyncState } from './sync';

type Status = 'loading' | 'noHousehold' | 'ready';

/** 這台裝置的身分（不需要帳號） */
interface Profile {
  deviceId: string;
  memberId: string;
  /** 目前家庭 id */
  householdId: string | null;
  /** 這台裝置的流水號 */
  seq: number;
}

export interface MemberView {
  id: string;
  displayName: string;
  role: Role;
}

interface Session {
  status: Status;
  /** 目前使用者（這台裝置的成員） */
  me: MemberView | null;
  household: { id: string; name: string; role: Role } | null;
  /** 本機資料（由變更紀錄套用而來） */
  sync: SyncState;
  deviceId: string | null;
  /** 寫入：產生變更紀錄、套用、保存 */
  mutate: (m: Mutation) => void;
  createHousehold: (input: { name: string; displayName: string; modules: ModuleKey[]; spaces: string[]; items: string[] }) => Promise<void>;
  /** 離開家庭：清除這台裝置上的資料 */
  leaveHousehold: () => Promise<void>;
  /** 取出全部變更紀錄（同步管道與匯出用） */
  allOps: () => Promise<Op[]>;
  /** 收到其他裝置的紀錄 */
  receiveOps: (ops: Op[]) => Promise<number>;
}

const SessionContext = createContext<Session | null>(null);
const PROFILE_KEY = 'profile';

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [version, setVersion] = useState(0);
  const mat = useRef<Materialized>(emptyMaterialized());
  const clock = useRef<HlcClock | null>(null);
  const profileRef = useRef<Profile | null>(null);
  const writeChain = useRef<Promise<void>>(Promise.resolve());

  const saveProfile = useCallback(async (p: Profile) => {
    profileRef.current = p;
    setProfile(p);
    await persist.write(PROFILE_KEY, p);
  }, []);

  const loadHousehold = useCallback(async (p: Profile) => {
    mat.current = emptyMaterialized();
    if (p.householdId) {
      const ops = await opStore.load(p.householdId);
      mat.current = materialize(ops);
    }
    clock.current = new HlcClock(p.deviceId, mat.current.maxHlc || undefined);
    setVersion((v) => v + 1);
    const hasHousehold = !!p.householdId && !!Object.values(mat.current.entities.household ?? {}).some((h) => !h.isDeleted);
    setStatus(hasHousehold ? 'ready' : 'noHousehold');
  }, []);

  useEffect(() => {
    (async () => {
      let p = await persist.read<Profile>(PROFILE_KEY);
      if (!p) {
        p = { deviceId: Crypto.randomUUID(), memberId: Crypto.randomUUID(), householdId: null, seq: 0 };
        await persist.write(PROFILE_KEY, p);
      }
      profileRef.current = p;
      setProfile(p);
      await loadHousehold(p);
    })();
  }, [loadHousehold]);

  const commit = useCallback(
    (m: Mutation, householdId?: string) => {
      const p = profileRef.current;
      const hid = householdId ?? p?.householdId;
      if (!p || !hid || !clock.current || !m.ops.length) return;
      let seq = p.seq;
      const ops: Op[] = m.ops.map((d) => ({ ...d, id: Crypto.randomUUID(), device: p.deviceId, seq: ++seq, hlc: clock.current!.tick(), author: p.memberId }));
      for (const o of ops) applyOp(mat.current, o);
      const next = { ...p, seq, householdId: hid };
      profileRef.current = next;
      setProfile(next);
      setVersion((v) => v + 1);
      // 依序寫入，避免並行寫入打亂順序
      writeChain.current = writeChain.current.then(async () => {
        await opStore.append(hid, ops);
        await persist.write(PROFILE_KEY, profileRef.current);
      }).catch(() => {});
    },
    [],
  );

  const createHousehold = useCallback<Session['createHousehold']>(
    async (input) => {
      const p = profileRef.current!;
      const m = mutations.createHousehold({ ...input, memberId: p.memberId });
      mat.current = emptyMaterialized();
      clock.current = new HlcClock(p.deviceId);
      commit(m, m.householdId);
      await writeChain.current;
      setStatus('ready');
    },
    [commit],
  );

  const leaveHousehold = useCallback(async () => {
    const p = profileRef.current!;
    if (p.householdId) await opStore.clear(p.householdId);
    const next = { ...p, householdId: null, memberId: Crypto.randomUUID() };
    await saveProfile(next);
    await loadHousehold(next);
  }, [saveProfile, loadHousehold]);

  const allOps = useCallback(async () => {
    const hid = profileRef.current?.householdId;
    await writeChain.current;
    return hid ? opStore.load(hid) : [];
  }, []);

  const receiveOps = useCallback(async (ops: Op[]) => {
    const hid = profileRef.current?.householdId;
    if (!hid || !ops.length) return 0;
    const known = await opStore.load(hid);
    const ids = new Set(known.map((o) => o.id));
    const fresh = ops.filter((o) => !ids.has(o.id));
    for (const o of fresh) {
      applyOp(mat.current, o);
      clock.current?.receive(o.hlc);
    }
    await opStore.append(hid, fresh);
    if (fresh.length) setVersion((v) => v + 1);
    return fresh.length;
  }, []);

  const value = useMemo<Session>(() => {
    const sync: SyncState = { entities: mat.current.entities };
    const hh = Object.values(mat.current.entities.household ?? {}).find((h) => !h.isDeleted) as { id: string; name: string } | undefined;
    const meRow = profile ? getRow<{ id: string; displayName: string; role: Role }>(sync, 'member', profile.memberId) : undefined;
    const me = meRow ? { id: meRow.id, displayName: meRow.displayName, role: meRow.role } : null;
    return {
      status, sync, me, deviceId: profile?.deviceId ?? null,
      household: hh ? { id: hh.id, name: hh.name, role: me?.role ?? 'Member' } : null,
      mutate: (m) => commit(m),
      createHousehold, leaveHousehold, allOps, receiveOps,
    };
    // version 觸發重新計算（mat 為就地更新）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, profile, version, commit, createHousehold, leaveHousehold, allOps, receiveOps]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession 需要在 SessionProvider 內使用');
  return s;
}
