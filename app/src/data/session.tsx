import {
  applyOp, decodeInvite, emptyMaterialized, encodeInvite, generateKey, HlcClock, materialize, registerHousehold, RelayError, toBase64Url,
  type Materialized, type ModuleKey, type Op, type Role,
} from '@home/shared';
import { AppState } from 'react-native';
import * as Crypto from 'expo-crypto';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { mutations, type Mutation } from './mutations';
import { opStore } from './opstore';
import { persist } from './persist';
import { getRow, liveRows, type SyncState } from './sync';
import { random, runSync, secretKey, subscribe, type HouseholdSecret, type SyncStatusInfo } from './syncManager';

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
  /** 同步設定與狀態 */
  secret: HouseholdSecret | null;
  syncStatus: SyncStatusInfo;
  syncNow: () => Promise<void>;
  /** 設定家裡的同步中繼 */
  configureRelay: (url: string, adminSecret?: string) => Promise<void>;
  disableSync: () => Promise<void>;
  /** 邀請碼（QR Code 內容）；尚未設定同步時為 null */
  inviteCode: string | null;
  /** 用邀請碼加入家庭 */
  joinWithInvite: (code: string, displayName: string) => Promise<void>;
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
  const [secret, setSecret] = useState<HouseholdSecret | null>(null);
  const secretRef = useRef<HouseholdSecret | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatusInfo>({ state: 'off', lastSyncAt: null, message: null, live: false });
  const syncing = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const saveSecret = useCallback(async (hid: string, s: HouseholdSecret | null) => {
    secretRef.current = s;
    setSecret(s);
    await persist.write(secretKey(hid), s);
  }, []);

  const saveProfile = useCallback(async (p: Profile) => {
    profileRef.current = p;
    setProfile(p);
    await persist.write(PROFILE_KEY, p);
  }, []);

  const loadHousehold = useCallback(async (p: Profile) => {
    mat.current = emptyMaterialized();
    secretRef.current = null;
    setSecret(null);
    if (p.householdId) {
      const ops = await opStore.load(p.householdId);
      mat.current = materialize(ops);
      const sec = await persist.read<HouseholdSecret>(secretKey(p.householdId));
      secretRef.current = sec;
      setSecret(sec);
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
      if (secretRef.current?.sync) {
        if (syncTimer.current) clearTimeout(syncTimer.current);
        syncTimer.current = setTimeout(() => doSyncRef.current?.().catch(() => {}), 800);
      }
    },
    [],
  );
  const doSyncRef = useRef<(() => Promise<void>) | null>(null);

  const createHousehold = useCallback<Session['createHousehold']>(
    async (input) => {
      const p = profileRef.current!;
      const m = mutations.createHousehold({ ...input, memberId: p.memberId });
      mat.current = emptyMaterialized();
      clock.current = new HlcClock(p.deviceId);
      commit(m, m.householdId);
      await saveSecret(m.householdId, { key: generateKey(random), sync: null });
      await writeChain.current;
      setStatus('ready');
    },
    [commit, saveSecret],
  );

  const leaveHousehold = useCallback(async () => {
    const p = profileRef.current!;
    if (p.householdId) {
      await opStore.clear(p.householdId);
      await persist.write(secretKey(p.householdId), null);
    }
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

  // ── 同步 ──
  const doSync = useCallback(async () => {
    const p = profileRef.current;
    const sec = secretRef.current;
    if (!p?.householdId || !sec?.sync) return;
    if (syncing.current) {
      again.current = true;
      return syncing.current;
    }
    const hid = p.householdId;
    syncing.current = (async () => {
      setSyncStatus((x) => ({ ...x, state: 'syncing', message: null }));
      try {
        do {
          again.current = false;
          await writeChain.current;
          await runSync({
            hid, secret: sec, device: p.deviceId, localOps: () => opStore.load(hid), receive: receiveOps,
            photoHashes: () => liveRows<{ photo: string }>({ entities: mat.current.entities }, 'document').map((d) => d.photo),
          });
        } while (again.current);
        setSyncStatus((x) => ({ ...x, state: 'idle', lastSyncAt: new Date().toISOString(), message: null }));
      } catch (e) {
        const offline = e instanceof RelayError && e.status === 0;
        setSyncStatus((x) => ({ ...x, state: offline ? 'offline' : 'error', message: e instanceof Error ? e.message : '同步失敗' }));
      } finally {
        syncing.current = null;
      }
    })();
    return syncing.current;
  }, [receiveOps]);

  doSyncRef.current = doSync;

  const scheduleSync = useCallback((ms = 800) => {
    if (!secretRef.current?.sync) return;
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(() => doSync().catch(() => {}), ms);
  }, [doSync]);

  // 有同步設定時：啟動同步、即時通知、定期與回到前景時同步
  useEffect(() => {
    const hid = profile?.householdId;
    const cfg = secret?.sync;
    if (status !== 'ready' || !hid || !cfg) {
      setSyncStatus((x) => ({ ...x, state: 'off', live: false }));
      return;
    }
    setSyncStatus((x) => ({ ...x, state: 'idle' }));
    doSync().catch(() => {});
    const unsub = subscribe(hid, cfg, () => scheduleSync(200), (live) => {
      setSyncStatus((x) => ({ ...x, live }));
      if (live) scheduleSync(200);
    });
    const timer = setInterval(() => doSync().catch(() => {}), 30_000);
    const app = AppState.addEventListener('change', (st) => st === 'active' && doSync().catch(() => {}));
    const w = globalThis as unknown as { addEventListener?: (e: string, f: () => void) => void; removeEventListener?: (e: string, f: () => void) => void };
    const onOnline = () => scheduleSync(100);
    w.addEventListener?.('online', onOnline);
    return () => {
      unsub();
      clearInterval(timer);
      app.remove();
      w.removeEventListener?.('online', onOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, profile?.householdId, secret?.sync, doSync, scheduleSync]);

  const configureRelay = useCallback(async (url: string, adminSecret?: string) => {
    const p = profileRef.current;
    const sec = secretRef.current;
    if (!p?.householdId || !sec) throw new Error('尚未建立家庭');
    const clean = url.trim().replace(/\/+$/, '');
    if (!/^https?:\/\/.+/.test(clean)) throw new Error('網址需以 http:// 或 https:// 開頭');
    const token = toBase64Url(random(24));
    await registerHousehold(clean, p.householdId, token, adminSecret?.trim() || undefined);
    await saveSecret(p.householdId, { ...sec, sync: { kind: 'relay', url: clean, token } });
  }, [saveSecret]);

  const disableSync = useCallback(async () => {
    const p = profileRef.current;
    const sec = secretRef.current;
    if (!p?.householdId || !sec) return;
    await saveSecret(p.householdId, { ...sec, sync: null });
  }, [saveSecret]);

  const joinWithInvite = useCallback(async (code: string, displayName: string) => {
    const inv = decodeInvite(code);
    if (!inv) throw new Error('邀請碼格式不正確，請重新掃描或貼上');
    if (!inv.sync) throw new Error('這個家庭還沒有設定同步方式，請家人先設定');
    if (!displayName.trim()) throw new Error('請輸入你的稱呼');
    const p = profileRef.current!;
    const next: Profile = { ...p, householdId: inv.householdId, memberId: Crypto.randomUUID() };
    // 先拉取家裡現有資料，確認邀請碼可用
    const sec: HouseholdSecret = { key: inv.key, sync: inv.sync };
    mat.current = emptyMaterialized();
    clock.current = new HlcClock(p.deviceId);
    const result = await runSync({
      hid: inv.householdId, secret: sec, device: p.deviceId,
      localOps: () => opStore.load(inv.householdId),
      receive: async (ops) => {
        const known = new Set((await opStore.load(inv.householdId)).map((o) => o.id));
        const fresh = ops.filter((o) => !known.has(o.id));
        for (const o of fresh) {
          applyOp(mat.current, o);
          clock.current?.receive(o.hlc);
        }
        await opStore.append(inv.householdId, fresh);
        return fresh.length;
      },
      photoHashes: () => liveRows<{ photo: string }>({ entities: mat.current.entities }, 'document').map((d) => d.photo),
    });
    if (!result.pulled) throw new Error('沒有收到家庭資料，請確認同步伺服器是否開著');
    await saveProfile(next);
    await saveSecret(inv.householdId, sec);
    commit(mutations.joinMember(next.memberId, displayName), inv.householdId);
    await writeChain.current;
    setStatus('ready');
  }, [commit, saveProfile, saveSecret]);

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
      secret, syncStatus, syncNow: doSync, configureRelay, disableSync, joinWithInvite,
      inviteCode: hh && secret?.sync ? encodeInvite({ v: 1, householdId: hh.id, name: hh.name, key: secret.key, sync: secret.sync }) : null,
    };
    // version 觸發重新計算（mat 為就地更新）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, profile, version, commit, createHousehold, leaveHousehold, allOps, receiveOps, secret, syncStatus, doSync, configureRelay, disableSync, joinWithInvite]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession 需要在 SessionProvider 內使用');
  return s;
}
