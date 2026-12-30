// 工作階段：載入這台裝置的家庭資料、寫入與收下變更紀錄，並把各部分組成 useSession() 的內容。
// 各部分在自己的 hook：同步 useSessionSync／useSyncSettings、加入 useJoinHousehold／useInvites、金鑰 usePersonalKeys／useKeyShares／useKeyRotation、
// 安全 useHouseholdSecurity／useDeviceIdentity、私訊 useDirectMessages；共用的核心在 sessionCore.ts。
import { applyOp, emptyMaterialized, generateDeviceKeyPair, generateKey, HlcClock, materialize, parseHlc, todayTaipei, type Materialized, type Op, type RelaySigner, type Role } from '@home/shared';
import * as Crypto from 'expo-crypto';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { resetCirclesCache } from '../modules/inventory/circles';
import type { EntryFields } from '../modules/ledger/data';
import { appModules } from '../modules/registry';
import { refreshWidgets } from '../widgets/bridge';
import { isRevoked } from './devices';
import { attachDiagStorage } from './diagLog';
import { opFilter } from './householdRotation';
import { loadKeyShare, saveKeyShare } from './keyShare';
import { setLiveSession, type Profile } from './localStore';
import { mutations, type Mutation } from './mutations';
import { opStore } from './opstore';
import { persist } from './persist';
import { recordPetReact } from './petReact';
import { forgetPhotos } from './photos';
import { loadProfile, saveProfile as saveProfileRecord } from './profileStore';
import { clearHouseholdLocal, prepareSecurity, readModuleLock, readSecret, writeSecret } from './secrets';
import { reloadMaterialized, snapshotBase, type SessionCore, type SessionView } from './sessionCore';
import type { Session, Status } from './sessionTypes';
import { suggestMemoryKey } from './suggest';
import { getRow, type SyncState } from './sync';
import { normalizeSecret, random, secretKey, type HouseholdSecret, type SnapshotStore } from './syncManager';
import { useDeviceIdentity } from './useDeviceIdentity';
import { useDirectMessages } from './useDirectMessages';
import { useDeviceExclusions, useHouseholdSecurity } from './useHouseholdSecurity';
import { useInvites } from './useInvites';
import { useJoinHousehold } from './useJoinHousehold';
import { useKeyRotation } from './useKeyRotation';
import { useKeyShares } from './useKeyShares';
import { usePersonalKeys } from './usePersonalKeys';
import { useSessionSync } from './useSessionSync';
import { useSyncSettings } from './useSyncSettings';
import { widgetData } from './widgets';

export type { MemberView, RotationResult } from './sessionTypes';

/** 這個家庭引用的照片雜湊（各模組的 `photos` 掛勾；模組停用也照樣同步與清除） */
const photoHashesOf = (s: SyncState): string[] => Array.from(new Set(appModules().flatMap((m) => m.photos?.(s) ?? []).filter(Boolean)));

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [version, setVersion] = useState(0);
  const [secret, setSecret] = useState<HouseholdSecret | null>(null);
  const mat = useRef<Materialized>(emptyMaterialized());
  const clock = useRef<HlcClock | null>(null);
  const profileRef = useRef<Profile | null>(null);
  const secretRef = useRef<HouseholdSecret | null>(null);
  const writeChain = useRef<Promise<void>>(Promise.resolve());
  const relaySignRef = useRef<RelaySigner | null>(null);
  const relaySigner = useCallback(() => relaySignRef.current, []);
  const state = useCallback((): SyncState => ({ entities: mat.current.entities }), []);

  const saveSecret = useCallback(async (hid: string, s: HouseholdSecret | null) => {
    secretRef.current = s;
    setSecret(s);
    await writeSecret(secretKey(hid), s);
  }, []);

  const saveProfile = useCallback(async (p: Profile) => {
    profileRef.current = p;
    setProfile(p);
    await saveProfileRecord(p);
  }, []);

  const loadHousehold = useCallback(async (p: Profile) => {
    mat.current = emptyMaterialized();
    secretRef.current = null;
    setSecret(null);
    if (p.householdId) {
      await reloadMaterialized(mat, p.householdId);
      const sec = normalizeSecret(await readSecret<HouseholdSecret>(secretKey(p.householdId)));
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
      // 舊版明文機密搬進加密區、資料轉成加密（#56，可中斷重試）；失敗不擋住開啟，下次再試
      const secured = await prepareSecurity({ background: true }).then(() => true, () => false);
      // #86 診斷日誌：加密區準備好（「加強」等級已解鎖）後才寫入，之前先放記憶體
      if (secured) void attachDiagStorage({ read: readSecret, write: writeSecret }).catch(() => null);
      let p = await loadProfile();
      if (!p) {
        p = { deviceId: Crypto.randomUUID(), memberId: Crypto.randomUUID(), householdId: null, seq: 0 };
      }
      if (!p.keys || !p.personalKey) {
        p = { ...p, keys: p.keys ?? generateDeviceKeyPair(random), personalKey: p.personalKey ?? generateKey(random) };
      }
      await saveProfileRecord(p);
      profileRef.current = p;
      setProfile(p);
      await loadHousehold(p);
    })();
  }, [loadHousehold]);

  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const doSyncRef = useRef<(() => Promise<void>) | null>(null);
  /** 稍後同步（連續寫入只同步一次）；沒設定同步時不做 */
  const scheduleSync = useCallback((ms = 800) => {
    if (!secretRef.current?.sync) return;
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(() => doSyncRef.current?.().catch(() => {}), ms);
  }, []);

  const commit = useCallback(
    (m: Mutation, householdId?: string) => {
      const p = profileRef.current;
      const hid = householdId ?? p?.householdId;
      if (!p || !hid || !clock.current || !m.ops.length) return;
      let seq = p.seq;
      const ops: Op[] = m.ops.map((d) => ({ ...d, id: Crypto.randomUUID(), device: p.deviceId, seq: ++seq, hlc: clock.current!.tick(), author: p.memberId }));
      for (const o of ops) applyOp(mat.current, o);
      recordPetReact(m.ops); // issue 199 寵物對家事的即時反應（只在這台裝置）
      const next = { ...p, seq, householdId: hid };
      profileRef.current = next;
      setProfile(next);
      setVersion((v) => v + 1);
      // 依序寫入，避免並行寫入打亂順序
      writeChain.current = writeChain.current.then(async () => {
        await opStore.append(hid, ops);
        await saveProfileRecord(profileRef.current!);
      }).catch(() => {});
      scheduleSync();
    },
    [scheduleSync],
  );

  const core = useMemo<SessionCore>(
    () => ({ mat, clock, profileRef, secretRef, writeChain, relaySignRef, state, commit, saveProfile, saveSecret, setStatus }),
    [state, commit, saveProfile, saveSecret],
  );
  const view: SessionView = { status, version, profile, secret };

  const createHousehold = useCallback<Session['createHousehold']>(
    async (input) => {
      const p = profileRef.current!;
      const m = mutations.createHousehold({ ...input, memberId: p.memberId, devices: { [p.deviceId]: p.keys!.publicKey } });
      mat.current = emptyMaterialized();
      clock.current = new HlcClock(p.deviceId);
      commit(m, m.householdId);
      const key = generateKey(random);
      await saveSecret(m.householdId, { key, epoch: 1, keys: { 1: key }, sync: null });
      await writeChain.current;
      setStatus('ready');
    },
    [commit, saveSecret],
  );

  const leaveHousehold = useCallback(async () => {
    const p = profileRef.current!;
    if (p.householdId) {
      // 這個家庭引用的照片（保固憑證、車輛收據與保單）先記下，清完資料後一起刪
      const photos = photoHashesOf(state());
      // 刪掉這個家庭的機密、快照與變更紀錄（#56：不留明文殘留）
      await clearHouseholdLocal(p.householdId);
      await forgetPhotos(photos);
      // 模組自己存在這台的家庭資料（例：寫入手機月曆的行程）；失敗不擋離開
      for (const m of appModules()) await m.onLeaveHousehold?.(p.householdId).catch(() => undefined);
      // ＃109 主動建議的「已處理／稍後」紀錄只屬於這個家庭
      await persist.write(suggestMemoryKey(p.householdId, p.memberId), null).catch(() => undefined);
      const ks = await loadKeyShare().catch(() => null);
      if (ks) await saveKeyShare({ ...ks, householdId: null, in: [], waiting: [], out: {} }).catch(() => null);
      resetCirclesCache();
    }
    const next = { ...p, householdId: null, memberId: Crypto.randomUUID() };
    await saveProfile(next);
    await loadHousehold(next);
  }, [state, saveProfile, loadHousehold]);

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
    // 被移除裝置在移除之後的紀錄一律不收（#52：雲端硬碟無法撤銷它的寫入權限）
    const accept = opFilter({ entities: mat.current.entities }, ops);
    const fresh = ops.filter((o) => !ids.has(o.id) && accept(o));
    for (const o of fresh) {
      applyOp(mat.current, o);
      clock.current?.receive(o.hlc);
    }
    await opStore.append(hid, fresh);
    // 新的移除紀錄：之前已收下的、超過上限的紀錄也要拿掉（每台裝置結果一致）
    if (fresh.some((o) => o.entity === 'deviceRevoke' && o.kind === 'create' && o.fields?.upToSeq != null)) {
      await reloadMaterialized(mat, hid);
    }
    if (fresh.length) setVersion((v) => v + 1);
    return fresh.length;
  }, []);

  const loadSnapshot = useCallback(async (snap: SnapshotStore) => {
    const hid = profileRef.current?.householdId;
    if (!hid) return;
    mat.current = materialize(await opStore.load(hid), snapshotBase(snap));
    if (mat.current.maxHlc) clock.current?.receive(mat.current.maxHlc);
    setVersion((v) => v + 1);
  }, []);

  const photoHashes = useCallback(() => photoHashesOf(state()), [state]);

  // 以下 hook 的順序＝效果執行的順序（先同步、再整理金鑰、最後安全規則），不要任意調換
  const exclusions = useDeviceExclusions(core);
  const { syncStatus, doSync, rotationConflict } = useSessionSync(core, view, { receiveOps, loadSnapshot, photoHashes, scheduleSync, doSyncRef });
  const { configureRelay, setRelayAlt, configureDrive, disableSync } = useSyncSettings(core, view);
  const { joinWithInvite, restoreFromBackup, exportBackup } = useJoinHousehold(core, photoHashes);
  const { sealOwn, openOwn } = usePersonalKeys(core, view, exclusions.exclusionsNow);
  // #93 金鑰分享：資料有變或自己的金鑰改了就整理一次
  const { setKeyShare, setKeyShareOptOut } = useKeyShares({ status, version, secret, profileRef, mat, commit });
  const { removeMyDevice, removeMember } = useKeyRotation(core, { doSync, rotationConflict, exclusionsNow: exclusions.exclusionsNow });
  const { deviceInviteCode, newInviteCode } = useInvites(core, exclusions.selfHostMark);
  const { sealDirect, openDirect } = useDirectMessages(core);

  const lastSeenByDevice = useCallback(() => {
    const out: Record<string, number> = {};
    for (const ent of Object.values(mat.current.clocks)) for (const row of Object.values(ent)) for (const h of Object.values(row)) {
      const { ms, device } = parseHlc(h);
      if (!out[device] || out[device] < ms) out[device] = ms;
    }
    return Object.fromEntries(Object.entries(out).map(([d, ms]) => [d, new Date(ms).toISOString()]));
  }, []);

  // 桌面小工具：App 開著時，小工具的寫入交給這個工作階段；資料變動後更新小工具（網頁版不載入小工具模組）
  useEffect(() => {
    setLiveSession({ sync: state, memberId: () => profileRef.current?.householdId ? profileRef.current.memberId : null, commit: (m) => commit(m) });
    return () => setLiveSession(null);
  }, [state, commit]);
  useEffect(() => {
    if (status === 'loading') return;
    const timer = setTimeout(() => {
      const p = profileRef.current;
      void readModuleLock().catch(() => null).then((lock) => refreshWidgets(widgetData(state(), { meId: p?.householdId ? p.memberId : null, today: todayTaipei(), lockedModules: lock?.modules ?? [] })));
    }, 400);
    return () => clearTimeout(timer);
  }, [status, version]);

  const householdSecurity = useHouseholdSecurity(core, view, exclusions);
  const { identityHooks, relaySign } = useDeviceIdentity(core, view);

  const value = useMemo<Session>(() => {
    const sync = state();
    const hh = Object.values(mat.current.entities.household ?? {}).find((h) => !h.isDeleted) as { id: string; name: string } | undefined;
    const meRow = profile ? getRow<{ id: string; displayName: string; role: Role }>(sync, 'member', profile.memberId) : undefined;
    const me = meRow ? { id: meRow.id, displayName: meRow.displayName, role: meRow.role } : null;
    return {
      status, sync, me, deviceId: profile?.deviceId ?? null,
      household: hh ? { id: hh.id, name: hh.name, role: me?.role ?? 'Member' } : null,
      mutate: (m) => commit(m),
      createHousehold, leaveHousehold, allOps, receiveOps,
      secret, syncStatus, syncNow: doSync, configureRelay, setRelayAlt, configureDrive, disableSync, joinWithInvite, exportBackup, restoreFromBackup, removeMember,
      // 加解密每次都給新的函式：畫面以它們為 memo 相依，金鑰或成員資料變了要重新解密
      sealPersonal: (v) => sealOwn(v),
      openPersonal: (sealed) => openOwn<EntryFields>(sealed),
      sealPrivate: (v) => sealOwn(v),
      openPrivate: <T,>(sealed: string) => openOwn<T>(sealed),
      sealDirect: (payload) => sealDirect(payload),
      openDirect: (m) => openDirect(m),
      deviceInviteCode, removeMyDevice, lastSeenByDevice, setKeyShare, setKeyShareOptOut, identityHooks, relaySign, relaySigner, householdSecurity,
      deviceRevoked: !!profile?.householdId && isRevoked(sync, profile.deviceId),
      canInvite: !!(hh && secret?.sync), newInviteCode,
    };
    // version 觸發重新計算（mat 為就地更新）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, profile, version, commit, createHousehold, leaveHousehold, allOps, receiveOps, secret, syncStatus, doSync, configureRelay, setRelayAlt, configureDrive, disableSync, joinWithInvite, exportBackup, restoreFromBackup, removeMember, deviceInviteCode, newInviteCode, removeMyDevice, lastSeenByDevice, setKeyShare, setKeyShareOptOut, identityHooks, relaySign, householdSecurity]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession 需要在 SessionProvider 內使用');
  return s;
}
