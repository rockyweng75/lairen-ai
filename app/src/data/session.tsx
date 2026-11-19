import {
  applyOp, checkAdminRetention, decodeInvite, emptyMaterialized, encodeInvite, generateDeviceKeyPair, generateKey, HlcClock, materialize, registerHousehold,
  openJson, DriveError, gdriveClient, generatePairingToken, pairingProof, planPersonalKeyGrants, prepareDriveFolder, receivePersonalKey, RelayError, rotateRelayToken, sealJson, toBase64Url, unwrapGrant, wrapGrant,
  parseHlc, planPersonalKeyRotation, possessionProof, receiveRotatedKeys,
  type DeviceClaim, type DeviceKeyPair, type PersonalKeyGrant, type PersonalKeyProof, type Materialized, type ModuleKey, type Op, type Role,
} from '@home/shared';
import { todayTaipei } from '@home/shared';
import { AppState, Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { mutations, type Mutation } from './mutations';
import { opStore } from './opstore';
import { persist } from './persist';
import { getRow, liveRows, type SyncState } from './sync';
import type { EntryFields } from './ledger';
import { getDriveToken } from './gdriveAuth';
import { PROFILE_KEY, setLiveSession, type Profile } from './localStore';
import { widgetData } from './widgets';
import { refreshWidgets } from '../widgets/bridge';
import { isRevoked } from './devices';
import { normalizeSecret, personalKeysToTry, personalRing, random, runSync, withRing, secretKey, snapshotKey, subscribe, type HouseholdSecret, type SnapshotStore, type SyncStatusInfo } from './syncManager';

type Status = 'loading' | 'noHousehold' | 'ready';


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
  /** 連結 Google 雲端硬碟資料夾（先登入 Google）；folder 為 null 時建立新資料夾 */
  configureDrive: (folderId: string | null) => Promise<{ name: string }>;
  disableSync: () => Promise<void>;
  /** 邀請碼（QR Code 內容）；尚未設定同步時為 null */
  inviteCode: string | null;
  /** 「加入我的另一台裝置」的 QR Code 內容（附 10 分鐘有效的一次性配對碼）；尚未設定同步時為 null */
  deviceInviteCode: () => Promise<string | null>;
  /** 用邀請碼加入家庭 */
  joinWithInvite: (code: string, displayName: string) => Promise<void>;
  /** 個人帳加密與解密（金鑰只在這台裝置） */
  sealPersonal: (value: EntryFields) => string;
  openPersonal: (sealed: string) => EntryFields | null;
  /** 只有本人看得到的資料（例：用車預約的備註），同一把個人金鑰 */
  sealPrivate: (value: unknown) => string;
  openPrivate: <T>(sealed: string) => T | null;
  /** 移除成員；有設定同步時一併更換家庭金鑰與中繼權杖 */
  removeMember: (memberId: string) => Promise<{ rotated: boolean; missingDevices: string[] }>;
  /** 移除本人的另一台裝置並輪換個人帳金鑰（#45）；missing＝沒拿到新金鑰、需要重新配對的本人裝置 */
  removeMyDevice: (deviceId: string) => Promise<{ missing: string[] }>;
  /** 這台裝置已被本人的其他裝置移除 */
  deviceRevoked: boolean;
  /** 各裝置最後送來變更的時間（裝置 id → ISO） */
  lastSeenByDevice: () => Record<string, string>;
}

const PLATFORM_NAME: Record<string, string> = { android: 'Android', ios: 'iPhone', web: '網頁版' };

const SessionContext = createContext<Session | null>(null);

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
  const [syncStatus, setSyncStatusRaw] = useState<SyncStatusInfo>({ state: 'off', lastSyncAt: null, message: null, live: false });
  const syncStatusRef = useRef(syncStatus);
  const setSyncStatus = useCallback((fn: (x: SyncStatusInfo) => SyncStatusInfo) => {
    setSyncStatusRaw((x) => {
      const n = fn(x);
      syncStatusRef.current = n;
      return n;
    });
  }, []);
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
      // 先套用快照（若有），再套用本機紀錄
      const snap = await persist.read<SnapshotStore>(snapshotKey(p.householdId));
      const ops = await opStore.load(p.householdId);
      mat.current = materialize(ops, snap ? (JSON.parse(JSON.stringify(snap.data)) as Materialized) : emptyMaterialized());
      const sec = normalizeSecret(await persist.read<HouseholdSecret>(secretKey(p.householdId)));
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
      if (!p.keys || !p.personalKey) {
        p = { ...p, keys: p.keys ?? generateDeviceKeyPair(random), personalKey: p.personalKey ?? generateKey(random) };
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
  const loadSnapshot = useCallback(async (snap: SnapshotStore) => {
    const hid = profileRef.current?.householdId;
    if (!hid) return;
    mat.current = materialize(await opStore.load(hid), JSON.parse(JSON.stringify(snap.data)) as Materialized);
    if (mat.current.maxHlc) clock.current?.receive(mat.current.maxHlc);
    setVersion((v) => v + 1);
  }, []);

  /** 收到給這台裝置的新金鑰：解開並切換（之後的批次用新金鑰） */
  const applyGrants = useCallback(async (): Promise<boolean> => {
    const p = profileRef.current;
    const sec = secretRef.current;
    if (!p?.householdId || !p.keys || !sec) return false;
    const mine = liveRows<{ epoch: number; recipient: string; from: string; wrapped: string }>({ entities: mat.current.entities }, 'keyring')
      .filter((g) => g.recipient === p.deviceId && g.epoch > sec.epoch)
      .sort((a, b) => b.epoch - a.epoch);
    for (const g of mine) {
      try {
        const grant = unwrapGrant(p.keys.privateKey, g.from, g.wrapped);
        await saveSecret(p.householdId, { ...sec, key: grant.key, epoch: grant.epoch, keys: { ...sec.keys, [grant.epoch]: grant.key }, sync: grant.sync ?? sec.sync });
        return true;
      } catch {
        /* 不是給我的或已損壞 */
      }
    }
    return false;
  }, [saveSecret]);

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
            hid, secret: secretRef.current ?? sec, device: p.deviceId, localOps: () => opStore.load(hid), receive: receiveOps,
            photoHashes: () => liveRows<{ photo: string }>({ entities: mat.current.entities }, 'document').map((d) => d.photo),
            materialized: () => mat.current, loadSnapshot,
          });
          if (await applyGrants()) again.current = true;
        } while (again.current);
        setSyncStatus((x) => ({ ...x, state: 'idle', lastSyncAt: new Date().toISOString(), message: null }));
      } catch (e) {
        const offline = (e instanceof RelayError || e instanceof DriveError) && e.status === 0;
        setSyncStatus((x) => ({ ...x, state: offline ? 'offline' : 'error', message: e instanceof Error ? e.message : '同步失敗' }));
      } finally {
        syncing.current = null;
      }
    })();
    return syncing.current;
  }, [receiveOps, loadSnapshot, applyGrants, setSyncStatus]);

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

  const configureDrive = useCallback(async (folderId: string | null) => {
    const p = profileRef.current;
    const sec = secretRef.current;
    if (!p?.householdId || !sec) throw new Error('尚未建立家庭');
    const hname = liveRows<{ name: string }>({ entities: mat.current.entities }, 'household')[0]?.name ?? '家';
    const id = folderId ?? (await gdriveClient({ getToken: getDriveToken }).createFolder(`居家倉管-${hname}`));
    const r = await prepareDriveFolder({ folderId: id, householdId: p.householdId, getToken: getDriveToken });
    await saveSecret(p.householdId, { ...sec, sync: { kind: 'gdrive', folderId: id } });
    return { name: r.name };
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
    if (!displayName.trim() && !(inv.member && inv.pair)) throw new Error('請輸入你的稱呼');
    const p = profileRef.current!;
    // 「加入我的另一台裝置」：沿用 QR 上的成員（稱呼不用重填）
    const asDevice = !!(inv.member && inv.pair);
    const next: Profile = { ...p, householdId: inv.householdId, memberId: asDevice ? inv.member! : Crypto.randomUUID() };
    // 先拉取家裡現有資料，確認邀請碼可用
    const epoch = inv.epoch ?? 1;
    const sec: HouseholdSecret = { key: inv.key, epoch, keys: { ...(inv.keys ?? {}), [epoch]: inv.key }, sync: inv.sync };
    await persist.write(snapshotKey(inv.householdId), null);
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
      materialized: () => mat.current,
      loadSnapshot: async (snap) => {
        mat.current = materialize(await opStore.load(inv.householdId), JSON.parse(JSON.stringify(snap.data)) as Materialized);
        if (mat.current.maxHlc) clock.current?.receive(mat.current.maxHlc);
      },
    });
    if (!result.pulled && !result.snapshotLoaded) throw new Error(inv.sync.kind === 'gdrive' ? '資料夾裡沒有家庭資料，請確認家人已把資料夾分享給這個 Google 帳號' : '沒有收到家庭資料，請確認同步伺服器是否開著');
    if (asDevice) {
      const meRow = getRow<{ devices?: Record<string, string> }>({ entities: mat.current.entities }, 'member', next.memberId);
      if (!meRow) throw new Error('家裡找不到這位成員，請在原本的裝置重新產生 QR Code');
      await saveProfile(next);
      await saveSecret(inv.householdId, sec);
      // 登記這台裝置：公鑰＋配對碼證明（配對碼本身不寫進紀錄），原本的裝置驗證後才轉交個人帳金鑰
      const claim: DeviceClaim = { member: next.memberId, deviceId: p.deviceId, publicKey: p.keys!.publicKey, proof: pairingProof(inv.pair!, { householdId: inv.householdId, member: next.memberId, deviceId: p.deviceId, publicKey: p.keys!.publicKey }) };
      commit({ label: '加入我的另一台裝置', ops: [...mutations.publishDevice(next.memberId, { ...(meRow.devices ?? {}), [p.deviceId]: p.keys!.publicKey }).ops, ...mutations.deviceClaim(claim).ops] }, inv.householdId);
      await writeChain.current;
      setStatus('ready');
      return;
    }
    await saveProfile(next);
    await saveSecret(inv.householdId, sec);
    commit(mutations.joinMember(next.memberId, displayName, { [p.deviceId]: p.keys!.publicKey }), inv.householdId);
    await writeChain.current;
    setStatus('ready');
  }, [commit, saveProfile, saveSecret]);

  // 發布這台裝置的公鑰到成員資料（舊資料或新裝置）
  useEffect(() => {
    const p = profileRef.current;
    if (status !== 'ready' || !p?.keys) return;
    // 被移除的裝置不再把自己登記回去
    if (isRevoked({ entities: mat.current.entities }, p.deviceId)) return;
    const me = getRow<{ devices?: Record<string, string> }>({ entities: mat.current.entities }, 'member', p.memberId);
    if (me && me.devices?.[p.deviceId] !== p.keys.publicKey) commit(mutations.publishDevice(p.memberId, { ...(me.devices ?? {}), [p.deviceId]: p.keys.publicKey }));
  }, [status, version, commit]);

  /** 這台裝置目前用的個人帳金鑰：最新版本（轉交或輪換來的，與本人其他裝置共用），否則用這台自己的 */
  const personalKeyNow = () => {
    const ring = personalRing(secretRef.current, profileRef.current?.personalKey);
    return ring.keys[ring.version] ?? null;
  };

  // 個人帳金鑰轉交：收下給這台的封裝（配對轉交與輪換的新版）；有待用配對碼時，為通過驗證的本人新裝置封裝；
  // 發布「持有目前版本」的證明（輪換時只封裝給有證明的本人裝置）。被移除的裝置都不做。
  useEffect(() => {
    const p = profileRef.current;
    const sec = secretRef.current;
    if (status !== 'ready' || !p?.householdId || !p.keys || !sec) return;
    const s: SyncState = { entities: mat.current.entities };
    if (isRevoked(s, p.deviceId)) return;
    const grants = liveRows<PersonalKeyGrant & { id: string }>(s, 'personalKeyGrant');
    if (!sec.personalKey) {
      const got = receivePersonalKey({ householdId: p.householdId, member: p.memberId, deviceId: p.deviceId, privateKey: p.keys.privateKey, grants });
      if (got) { void saveSecret(p.householdId, { ...sec, personalKey: got }); return; }
    }
    const ring = personalRing(sec, p.personalKey);
    const next = receiveRotatedKeys({ householdId: p.householdId, member: p.memberId, deviceId: p.deviceId, privateKey: p.keys.privateKey, grants, ring });
    if (next !== ring) { void saveSecret(p.householdId, withRing(sec, next)); return; }
    const cur = ring.keys[ring.version];
    if (cur) {
      const proof = getRow<PersonalKeyProof>(s, 'personalKeyProof', `${p.memberId}:${p.deviceId}`);
      if (!proof || proof.version !== ring.version || proof.publicKey !== p.keys.publicKey) {
        commit(mutations.personalKeyProof({ member: p.memberId, deviceId: p.deviceId, publicKey: p.keys.publicKey, version: ring.version, proof: possessionProof(cur, { householdId: p.householdId, member: p.memberId, deviceId: p.deviceId, publicKey: p.keys.publicKey, version: ring.version }), name: PLATFORM_NAME[Platform.OS] ?? '裝置' }));
      }
    }
    const now = Date.now();
    const tokens = (sec.pairing ?? []).filter((x) => Date.parse(x.expiresAt) > now);
    const key = personalKeyNow();
    if (!tokens.length || !key) {
      if ((sec.pairing ?? []).length !== tokens.length) void saveSecret(p.householdId, { ...sec, pairing: tokens });
      return;
    }
    const claims = liveRows<DeviceClaim & { id: string }>(s, 'deviceClaim');
    const plan = planPersonalKeyGrants({ householdId: p.householdId, member: p.memberId, myDeviceId: p.deviceId, personalKey: key, claims, grants, tokens, now, random });
    if (plan.grants.length) commit(mutations.personalKeyGrants(plan.grants));
    if (plan.used.length || tokens.length !== (sec.pairing ?? []).length) void saveSecret(p.householdId, { ...sec, pairing: tokens.filter((x) => !plan.used.includes(x.token)) });
  }, [status, version, secret, commit, saveSecret]);

  /** 移除本人的另一台裝置：新版個人帳金鑰先存在這台，再寫移除紀錄與封裝（紀錄裡只有密文） */
  const removeMyDevice = useCallback(async (deviceId: string) => {
    const p = profileRef.current;
    const sec = secretRef.current;
    if (!p?.householdId || !sec) throw new Error('還沒有加入家庭');
    const s: SyncState = { entities: mat.current.entities };
    if (isRevoked(s, p.deviceId)) throw new Error('這台裝置已被移除');
    const me = getRow<{ devices?: Record<string, string> }>(s, 'member', p.memberId);
    const ring = personalRing(sec, p.personalKey);
    const plan = planPersonalKeyRotation({ householdId: p.householdId, member: p.memberId, myDeviceId: p.deviceId, revoke: deviceId, ring, devices: me?.devices ?? {}, proofs: liveRows<PersonalKeyProof & { id: string }>(s, 'personalKeyProof'), random });
    if (typeof plan === 'string') throw new Error(plan);
    const m = mutations.revokeDevice(s, { memberId: p.memberId, myDeviceId: p.deviceId, deviceId, version: plan.version, grants: plan.grants });
    if (typeof m === 'string') throw new Error(m);
    await saveSecret(p.householdId, withRing(sec, { version: plan.version, keys: { ...ring.keys, [plan.version]: plan.key } }));
    commit(m);
    return { missing: plan.missing };
  }, [commit, saveSecret]);

  const lastSeenByDevice = useCallback(() => {
    const out: Record<string, number> = {};
    for (const ent of Object.values(mat.current.clocks)) for (const row of Object.values(ent)) for (const h of Object.values(row)) {
      const { ms, device } = parseHlc(h);
      if (!out[device] || out[device] < ms) out[device] = ms;
    }
    return Object.fromEntries(Object.entries(out).map(([d, ms]) => [d, new Date(ms).toISOString()]));
  }, []);

  const deviceInviteCode = useCallback(async () => {
    const p = profileRef.current;
    const sec = secretRef.current;
    const hh = liveRows<{ id: string; name: string }>({ entities: mat.current.entities }, 'household')[0];
    if (!p?.householdId || !sec?.sync || !hh) return null;
    const now = Date.now();
    const token = generatePairingToken(now, random);
    await saveSecret(p.householdId, { ...sec, pairing: [...(sec.pairing ?? []).filter((x) => Date.parse(x.expiresAt) > now), token] });
    return encodeInvite({ v: 1, householdId: hh.id, name: hh.name, key: sec.key, epoch: sec.epoch, keys: sec.keys, sync: sec.sync, member: p.memberId, pair: token.token });
  }, [saveSecret]);

  const removeMember = useCallback(async (memberId: string) => {
    const p = profileRef.current!;
    const sec = secretRef.current;
    const s: SyncState = { entities: mat.current.entities };
    const members = liveRows<{ id: string; displayName: string; role: Role; devices?: Record<string, string> }>(s, 'member');
    const reason = checkAdminRetention(members.map((m) => ({ userId: m.id, role: m.role })), { kind: 'remove', userId: memberId });
    if (reason) throw new Error(reason);
    if (!sec?.sync || !p.keys || !p.householdId) {
      commit(mutations.removeMember(memberId));
      return { rotated: false, missingDevices: [] };
    }
    // 1. 新金鑰、新權杖，包裝給其餘成員的每台裝置
    const epoch = sec.epoch + 1;
    const key = generateKey(random);
    const sync = sec.sync.kind === 'relay' ? { ...sec.sync, token: toBase64Url(random(24)) } : sec.sync;
    const grants: Array<{ epoch: number; recipient: string; from: string; wrapped: string }> = [];
    const missing: string[] = [];
    for (const m of members.filter((x) => x.id !== memberId)) {
      const devs = Object.entries(m.devices ?? {});
      if (!devs.length) missing.push(m.displayName);
      for (const [deviceId, pub] of devs) {
        grants.push({ epoch, recipient: deviceId, from: p.keys.publicKey, wrapped: wrapGrant(p.keys.privateKey, pub, { epoch, key, sync }, random) });
      }
    }
    commit({ label: '移除成員並更換金鑰', ops: [...mutations.removeMember(memberId).ops, ...mutations.keyGrants(grants).ops] });
    // 2. 用舊金鑰把移除與新金鑰包裝送出
    await doSync();
    if (syncStatusRef.current.state === 'error' || syncStatusRef.current.state === 'offline') throw new Error('目前無法連上同步伺服器，已在這台裝置移除，連線後請再試一次換金鑰');
    // 3. 中繼換權杖：舊權杖之後只能讀取
    if (sec.sync.kind === 'relay' && sync.kind === 'relay') await rotateRelayToken({ url: sec.sync.url, token: sec.sync.token, householdId: p.householdId }, sync.token);
    // 4. 這台裝置切換到新金鑰
    await saveSecret(p.householdId, { ...(secretRef.current ?? sec), key, epoch, keys: { ...sec.keys, [epoch]: key }, sync });
    await doSync();
    return { rotated: true, missingDevices: missing };
  }, [commit, doSync, saveSecret]);

  // 桌面小工具：App 開著時，小工具的寫入交給這個工作階段；資料變動後更新小工具（網頁版不載入小工具模組）
  useEffect(() => {
    setLiveSession({ sync: () => ({ entities: mat.current.entities }), memberId: () => profileRef.current?.householdId ? profileRef.current.memberId : null, commit: (m) => commit(m) });
    return () => setLiveSession(null);
  }, [commit]);
  useEffect(() => {
    if (status === 'loading') return;
    const timer = setTimeout(() => {
      const p = profileRef.current;
      refreshWidgets(widgetData({ entities: mat.current.entities }, { meId: p?.householdId ? p.memberId : null, today: todayTaipei() }));
    }, 400);
    return () => clearTimeout(timer);
  }, [status, version]);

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
      secret, syncStatus, syncNow: doSync, configureRelay, configureDrive, disableSync, joinWithInvite, removeMember,
      sealPersonal: (v) => sealJson(personalKeyNow()!, v, random),
      openPersonal: (sealed) => {
        // 新版到舊版（移除裝置後的新帳目用新版，舊帳目用舊版）；這台自己的金鑰作為備援（收到轉交前在這台記的個人帳）
        for (const k of personalKeysToTry(secretRef.current, profileRef.current?.personalKey)) {
          if (!k) continue;
          try {
            return openJson<EntryFields>(k, sealed);
          } catch {
            /* 換下一把 */
          }
        }
        return null;
      },
      sealPrivate: (v) => sealJson(personalKeyNow()!, v, random),
      openPrivate: <T,>(sealed: string): T | null => {
        for (const k of personalKeysToTry(secretRef.current, profileRef.current?.personalKey)) {
          if (!k) continue;
          try {
            return openJson<T>(k, sealed);
          } catch {
            /* 換下一把 */
          }
        }
        return null;
      },
      deviceInviteCode, removeMyDevice, lastSeenByDevice,
      deviceRevoked: !!profile?.householdId && isRevoked(sync, profile.deviceId),
      inviteCode: hh && secret?.sync ? encodeInvite({ v: 1, householdId: hh.id, name: hh.name, key: secret.key, epoch: secret.epoch, keys: secret.keys, sync: secret.sync }) : null,
    };
    // version 觸發重新計算（mat 為就地更新）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, profile, version, commit, createHousehold, leaveHousehold, allOps, receiveOps, secret, syncStatus, doSync, configureRelay, configureDrive, disableSync, joinWithInvite, removeMember, deviceInviteCode, removeMyDevice, lastSeenByDevice]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession 需要在 SessionProvider 內使用');
  return s;
}
