import {
  applyOp, checkAdminRetention, decodeInvite, emptyMaterialized, encodeInvite, generateDeviceKeyPair, generateKey, HlcClock, materialize, registerHousehold,
  openJson, DriveError, gdriveClient, generatePairingToken, pairingProof, planPersonalKeyGrants, prepareDriveFolder, receivePersonalKey, RelayError, rotateRelayToken, sealJson, toBase64Url,
  parseHlc, planPersonalKeyRotation, possessionProof, receiveRotatedKeys, planHouseholdKeyRotation, receiveHouseholdKeys, relayRotations,
  householdV3Ephemerals, personalP256Ephemerals, precomputeP256, registerRelayDevice, type IdentitySigner, type RelaySigner,
  type RotationPlan,
  type DeviceClaim, type DeviceKeyPair, type PersonalKeyGrant, type PersonalKeyProof, type Materialized, type ModuleKey, type Op, type Role,
} from '@home/shared';
import { relayAltOf } from './relayAlt';
import { setRelayAlternates } from '@home/shared';
import { APP_NAME, decryptBackup, encryptBackup, checkUrlPolicy, INVITE_QR_TTL_MS, inviteFreshness, todayTaipei, type BackupPart, type HouseholdBackup, type InvitePayload } from '@home/shared';
import { attestationExclusions, basicLevelAllowed, INVITE_LONG_TTL_MS, selfHostEligible, trustedSelfHostActive, type DeviceTrust, type HouseholdSecurityRule } from '@home/shared';
import { attestationRevocations, householdDeviceTrust, householdRuleOf, readSelfHostMark, writeSelfHostMark } from './householdRules';
import { AppState, Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { mutations, type Mutation } from './mutations';
import { opStore } from './opstore';
import { persist } from './persist';
import { loadProfile, saveProfile as saveProfileRecord } from './profileStore';
import { clearHouseholdLocal, prepareSecurity, readLevel, readModuleLock, readSecret, setSecurityLevel, writeSecret, type IdentityHooks } from './secrets';
import { createHardwareIdentity, loadIdentitySigner, readStoredIdentity, removeIdentity } from './identity';
import { approveDevice, removeDevice, ensureRelayDevice, forgetRelayDevices, relaySignForSync, relaySignState, setSignedOnly, type RelaySignState } from './relayAuth';
import { attachDiagStorage } from './diagLog';
import { getRow, liveRows, type SyncState } from './sync';
import type { EntryFields } from './ledger';
import { getDriveToken } from './gdriveAuth';
import { setLiveSession, type Profile } from './localStore';
import { applyBackupExtras, buildBackup, collectBackupExtras, restorePlan } from './householdBackup';
import { widgetData } from './widgets';
import { refreshWidgets } from '../widgets/bridge';
import { isRevoked } from './devices';
import { loadKeyShare, loadOwnSecrets, onOwnKeyChange, reconcileKeyShares, saveKeyShare, toggleKeyShare } from './keyShare';
import type { KeyShareService } from '@home/shared';
import { directRecipients, dmMembers, openDirect, sealDirect, trustedMessageSender, type DirectPayload, type MessageLike, type MessageSeal } from '@home/shared';
import { resetCirclesCache } from './circles';
import { abandonRotation, applyReceived, finishRotation, hardwareAgree, householdGrants, legacyGrants, opFilter, recipientLabels, removedHere, seenUpTo, trustState } from './householdRotation';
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
  /** issue 105 opts.pair：掃中繼設定網頁 QR 的一次性配對碼（代替管理密碼）；opts.alt：外出用的外網位址 */
  configureRelay: (url: string, adminSecret?: string, opts?: { pair?: string; alt?: string }) => Promise<void>;
  /** issue 105 改這台裝置記住的外網位址（空字串＝移除） */
  setRelayAlt: (alt: string) => Promise<void>;
  /** 連結 Google 雲端硬碟資料夾（先登入 Google）；folder 為 null 時建立新資料夾 */
  configureDrive: (folderId: string | null) => Promise<{ name: string }>;
  disableSync: () => Promise<void>;
  /** 能不能出示邀請（已設定同步） */
  canInvite: boolean;
  /** 產生新的邀請碼（QR Code 內容，#57：15 分鐘有效、一次性；#59 信任的自架環境可延長到 24 小時）；尚未設定同步時為 null */
  newInviteCode: (ttlMs?: number) => { code: string; exp: string; nonce: string } | null;
  /** 「加入我的另一台裝置」的 QR Code 內容（附 10 分鐘有效的一次性配對碼）；尚未設定同步時為 null */
  deviceInviteCode: () => Promise<string | null>;
  /** 用邀請碼加入家庭 */
  joinWithInvite: (code: string, displayName: string) => Promise<void>;
  /** 加密匯出家庭金鑰（#56）：通關密語加密的備份碼（換手機用；不含裝置私鑰） */
  /** issue 112 parts：擁有者勾選要放入的項目（自備金鑰、親友圈） */
  exportBackup: (passphrase: string, parts?: BackupPart[]) => Promise<string>;
  /** 用備份碼還原：以同一位成員加入，收下個人帳金鑰 */
  restoreFromBackup: (code: string, passphrase: string) => Promise<void>;
  /** 個人帳加密與解密（金鑰只在這台裝置） */
  sealPersonal: (value: EntryFields) => string;
  openPersonal: (sealed: string) => EntryFields | null;
  /** issue 104-A 私訊：逐裝置封裝給對話雙方（含本人其他裝置）；對方沒有可用裝置時回傳錯誤訊息 */
  sealDirect: (payload: DirectPayload) => { seals: Record<string, MessageSeal>; fromPub: string } | string;
  /** 解開給這台的私訊；不是給這台、寄件裝置不可信、解不開回傳 null */
  openDirect: (m: MessageLike) => DirectPayload | null;
  /** 只有本人看得到的資料（例：用車預約的備註），同一把個人金鑰 */
  sealPrivate: (value: unknown) => string;
  openPrivate: <T>(sealed: string) => T | null;
  /** 移除成員；有設定同步時一併更換家庭金鑰與中繼權杖（#52） */
  removeMember: (memberId: string) => Promise<RotationResult & { rotated: boolean; missingDevices: string[] }>;
  /**
   * 移除本人的另一台裝置並輪換個人帳金鑰（#45）；missing＝沒拿到新金鑰、需要重新配對的本人裝置。
   * rotateHousehold（預設 true，需有同步設定）：一併更換全家的家庭金鑰與同步權杖（#52）
   */
  removeMyDevice: (deviceId: string, opts?: { rotateHousehold?: boolean }) => Promise<RotationResult & { missing: string[] }>;
  /** 這台裝置已被本人的其他裝置移除 */
  deviceRevoked: boolean;
  /** 各裝置最後送來變更的時間（裝置 id → ISO） */
  lastSeenByDevice: () => Record<string, string>;
  /** #93 開始／停止把這台的某把金鑰分享給家人（逐裝置封裝） */
  setKeyShare: (service: KeyShareService, on: boolean) => Promise<void>;
  /** #93 這台使用／不使用家人分享的金鑰 */
  setKeyShareOptOut: (optOut: boolean) => Promise<void>;
  /** #59「最高」等級：在安全晶片產生並發布身分金鑰、降級時刪除；沒有家庭時為 undefined */
  identityHooks: IdentityHooks | undefined;
  /** #59 同步中繼的裝置簽章：狀態、「只接受簽章」、核准新裝置（只有自架中繼） */
  /** #59 目前的中繼裝置簽章（已登記才有）；親友圈發布也要簽 */
  relaySigner: () => RelaySigner | null;
  relaySign: { state: () => Promise<RelaySignState>; setSignedOnly: (on: boolean) => Promise<void>; approve: (deviceId: string) => Promise<void>; remove: (deviceId: string) => Promise<void> } | null;
  /** #59 全家共用的安全規則與這台的自架判斷 */
  householdSecurity: {
    rule: HouseholdSecurityRule;
    /** 這台的同步目的地算自架（私有網段或標記為自架） */
    selfHost: boolean;
    /** 信任的自架環境在這台生效 */
    trustedActive: boolean;
    /** 這台標記為自架（主機名稱網址） */
    marked: boolean;
    setMarked: (on: boolean) => Promise<void>;
    /** 回傳錯誤訊息或 null */
    setRule: (patch: Partial<HouseholdSecurityRule>) => string | null;
    /** 全家裝置的硬體證明狀態（有網路時一併查撤銷清單） */
    trust: () => Promise<DeviceTrust[]>;
    /** 自動調整的通知（網址改成公網時關閉信任的自架環境、基本等級回到標準） */
    notice: string | null;
    clearNotice: () => void;
  };
}

/** 換家庭金鑰的結果：收到新金鑰的裝置（給使用者核對）、沒有公鑰的成員、是否還在等連線完成 */
export interface RotationResult {
  householdRotated: boolean;
  recipients: string[];
  missingMembers: string[];
  pending: boolean;
}
const NO_ROTATION: RotationResult = { householdRotated: false, recipients: [], missingMembers: [], pending: false };

const PLATFORM_NAME: Record<string, string> = { android: 'Android', ios: 'iPhone', web: '網頁版' };

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [version, setVersion] = useState(0);
  const mat = useRef<Materialized>(emptyMaterialized());
  const clock = useRef<HlcClock | null>(null);
  const profileRef = useRef<Profile | null>(null);
  /** issue 104-A 解開的私訊（只在記憶體） */
  const directCache = useRef(new Map<string, DirectPayload>());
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
  /** #59 目前同步用的裝置簽章（已在中繼登記才有） */
  const relaySignRef = useRef<RelaySigner | null>(null);
  const relaySigner = useCallback(() => relaySignRef.current, []);
  /** #59 這台把同步目的地標記為自架 */
  const [selfHostMark, setSelfHostMark] = useState(false);
  const selfHostMarkRef = useRef(false);
  selfHostMarkRef.current = selfHostMark;
  const again = useRef(false);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
      // 先套用快照（若有），再套用本機紀錄
      const snap = await persist.read<SnapshotStore>(snapshotKey(p.householdId));
      const ops = await opStore.load(p.householdId);
      const base = snap ? (JSON.parse(JSON.stringify(snap.data)) as Materialized) : emptyMaterialized();
      // 被移除裝置在移除之後的紀錄不套用（#52）
      mat.current = materialize(ops.filter(opFilter({ entities: base.entities }, ops)), base);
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
        await saveProfileRecord(profileRef.current!);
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
      // 刪掉這個家庭的機密、快照與變更紀錄（#56：不留明文殘留）
      await clearHouseholdLocal(p.householdId);
      const ks = await loadKeyShare().catch(() => null);
      if (ks) await saveKeyShare({ ...ks, householdId: null, in: [], waiting: [], out: {} }).catch(() => null);
      resetCirclesCache();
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
      const snap = await persist.read<SnapshotStore>(snapshotKey(hid));
      const base = snap ? (JSON.parse(JSON.stringify(snap.data)) as Materialized) : emptyMaterialized();
      const all = await opStore.load(hid);
      mat.current = materialize(all.filter(opFilter({ entities: base.entities }, all)), base);
    }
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

  /** 同時換金鑰：中繼採用的輪換（只在出現新的封裝時查一次） */
  const arbitrated = useRef(new Set<string>());
  /** 這台發起的換金鑰被別台搶先 */
  const rotationConflict = useRef(false);

  /**
   * 收到給這台裝置的新家庭金鑰（#52）：只收可信裝置寄的封裝，切換到新金鑰與新同步權杖。
   * 回傳 true 表示金鑰有變（需要再同步一次）。被移除的裝置不收。
   */
  const applyGrants = useCallback(async (): Promise<boolean> => {
    const p = profileRef.current;
    const sec = secretRef.current;
    if (!p?.householdId || !p.keys || !sec) return false;
    const s: SyncState = { entities: mat.current.entities };
    if (removedHere(s, p.memberId, p.deviceId)) return false;
    const grants = householdGrants(s);
    const ring = { epoch: sec.epoch, keys: sec.keys, rotations: sec.rotations, alt: sec.alt };
    let winners: Record<number, string> | undefined;
    const fresh = grants.filter((g) => g.recipient === p.deviceId && g.epoch >= sec.epoch && sec.rotations?.[g.epoch] !== g.rotation && !arbitrated.current.has(`${g.epoch}:${g.rotation}`));
    if (fresh.length && sec.sync?.kind === 'relay') {
      try {
        winners = await relayRotations({ url: sec.sync.url, token: sec.sync.token, householdId: p.householdId, sign: relaySignRef.current });
        for (const g of fresh) arbitrated.current.add(`${g.epoch}:${g.rotation}`);
      } catch {
        return false; // 問不到中繼：下次再試，避免選錯
      }
    }
    // #59 v3 封裝：先請安全晶片算 ECDH
    const signer = await loadIdentitySigner();
    const v3 = signer?.hw ? householdV3Ephemerals(fresh, p.deviceId) : [];
    const p256 = v3.length && signer ? await precomputeP256(v3, signer) : undefined;
    const got = receiveHouseholdKeys({ householdId: p.householdId, deviceId: p.deviceId, privateKey: p.keys.privateKey, publicKey: p.keys.publicKey, grants, legacy: legacyGrants(s), ...trustState(s), ring, winners, ...(signer?.hw ? { agree: signer.agree, p256 } : {}) });
    if (got.ring === ring) return false;
    const next = applyReceived(sec, got);
    if (sec.pendingRotation && !next.pendingRotation) rotationConflict.current = true;
    await saveSecret(p.householdId, next);
    return got.adopted.length > 0;
  }, [saveSecret]);

  /**
   * 完成這台發起的換金鑰：紀錄已用舊金鑰送出 → 中繼換權杖（compare-and-swap）→ 切換新金鑰。
   * 被別台搶先（409／舊權杖 403）就放棄，等收到對方的新金鑰。
   */
  const finishPending = useCallback(async (hid: string): Promise<boolean> => {
    const sec = secretRef.current;
    const pend = sec?.pendingRotation;
    if (!sec || !pend) return false;
    if (sec.sync?.kind === 'relay' && pend.sync?.kind === 'relay') {
      try {
        await rotateRelayToken({ url: sec.sync.url, token: sec.sync.token, householdId: hid, sign: relaySignRef.current }, pend.sync.token, fetch, { epoch: pend.epoch, rotation: pend.rotation });
      } catch (e) {
        if (e instanceof RelayError && (e.status === 409 || e.status === 403)) {
          rotationConflict.current = true;
          await saveSecret(hid, abandonRotation(sec));
          return true;
        }
        throw e;
      }
    }
    await saveSecret(hid, finishRotation(sec));
    return true;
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
          // 被移除的裝置：停止同步（本機資料保留）
          if (removedHere({ entities: mat.current.entities }, p.memberId, p.deviceId)) break;
          try {
            const cur = secretRef.current ?? sec;
            // #59 裝置簽章：已登記才簽；舊版中繼照舊只用權杖
            relaySignRef.current = cur.sync?.kind === 'relay' ? await relaySignForSync({ url: cur.sync.url, token: cur.sync.token, householdId: hid }, p.deviceId) : null;
            await runSync({
              hid, secret: cur, device: p.deviceId, sign: relaySignRef.current, localOps: () => opStore.load(hid), receive: receiveOps,
              photoHashes: () => liveRows<{ photo: string }>({ entities: mat.current.entities }, 'document').map((d) => d.photo),
              materialized: () => mat.current, loadSnapshot,
            });
          } catch (e) {
            // 權杖已被換掉（舊權杖只能讀）：拉到的紀錄裡可能有給這台的新金鑰與新權杖，收下後重試
            if (e instanceof RelayError && (e.status === 401 || e.status === 403) && (await applyGrants())) {
              again.current = true;
              continue;
            }
            throw e;
          }
          if (removedHere({ entities: mat.current.entities }, p.memberId, p.deviceId)) break;
          if (await finishPending(hid)) again.current = true;
          if (await applyGrants()) again.current = true;
        } while (again.current);
        if (removedHere({ entities: mat.current.entities }, p.memberId, p.deviceId)) setSyncStatus((x) => ({ ...x, state: 'off', live: false, message: '這台裝置已被移除，已停止同步' }));
        else setSyncStatus((x) => ({ ...x, state: 'idle', lastSyncAt: new Date().toISOString(), message: null }));
      } catch (e) {
        if (removedHere({ entities: mat.current.entities }, p.memberId, p.deviceId)) {
          setSyncStatus((x) => ({ ...x, state: 'off', live: false, message: '這台裝置已被移除，已停止同步' }));
          return;
        }
        const offline = (e instanceof RelayError || e instanceof DriveError) && e.status === 0;
        setSyncStatus((x) => ({ ...x, state: offline ? 'offline' : 'error', message: e instanceof Error ? e.message : '同步失敗' }));
      } finally {
        syncing.current = null;
      }
    })();
    return syncing.current;
  }, [receiveOps, loadSnapshot, applyGrants, finishPending, setSyncStatus]);

  doSyncRef.current = doSync;

  const scheduleSync = useCallback((ms = 800) => {
    if (!secretRef.current?.sync) return;
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(() => doSync().catch(() => {}), ms);
  }, [doSync]);

  const removed = !!profile?.householdId && removedHere({ entities: mat.current.entities }, profile.memberId, profile.deviceId);
  // 有同步設定時：啟動同步、即時通知、定期與回到前景時同步；被移除的裝置不同步
  useEffect(() => {
    const hid = profile?.householdId;
    const cfg = secret?.sync;
    if (status !== 'ready' || !hid || !cfg) {
      setSyncStatus((x) => ({ ...x, state: 'off', live: false, message: null }));
      return;
    }
    if (removed) {
      setSyncStatus((x) => ({ ...x, state: 'off', live: false, message: '這台裝置已被移除，已停止同步' }));
      return;
    }
    setSyncStatus((x) => ({ ...x, state: 'idle' }));
    doSync().catch(() => {});
    const unsub = subscribe(hid, cfg, () => scheduleSync(200), (live) => {
      setSyncStatus((x) => ({ ...x, live }));
      if (live) scheduleSync(200);
    }, () => relaySignRef.current);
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
  }, [status, profile?.householdId, secret?.sync, doSync, scheduleSync, removed]);

  const configureRelay = useCallback(async (url: string, adminSecret?: string, opts?: { pair?: string; alt?: string }) => {
    const p = profileRef.current;
    const sec = secretRef.current;
    if (!p?.householdId || !sec) throw new Error('尚未建立家庭');
    const clean = url.trim().replace(/\/+$/, '');
    // #57：只允許 HTTPS；http:// 只限私有網段（畫面另外提示同步權杖會明文傳送）
    const policy = checkUrlPolicy(clean, 'sync');
    if (!policy.ok) throw new Error(policy.reason);
    const alt = relayAltOf(opts?.alt);
    const token = toBase64Url(random(24));
    await registerHousehold(clean, p.householdId, token, adminSecret?.trim() || undefined, fetch, opts?.pair);
    setRelayAlternates(clean, alt);
    await saveSecret(p.householdId, { ...sec, sync: { kind: 'relay', url: clean, token, ...(alt ? { alt } : {}) } });
  }, [saveSecret]);

  const setRelayAlt = useCallback(async (altIn: string) => {
    const p = profileRef.current;
    const sec = secretRef.current;
    if (!p?.householdId || sec?.sync?.kind !== 'relay') return;
    const alt = relayAltOf(altIn);
    const { alt: _old, ...rest } = sec.sync;
    setRelayAlternates(rest.url, alt);
    await saveSecret(p.householdId, { ...sec, sync: { ...rest, ...(alt ? { alt } : {}) } });
  }, [saveSecret]);

  // issue 105 區網／外網兩組位址：同步、照片、即時通知連不上時自動改用另一個
  useEffect(() => {
    const sy = secret?.sync;
    if (sy?.kind === 'relay') setRelayAlternates(sy.url, sy.alt);
  }, [secret?.sync]);

  const configureDrive = useCallback(async (folderId: string | null) => {
    const p = profileRef.current;
    const sec = secretRef.current;
    if (!p?.householdId || !sec) throw new Error('尚未建立家庭');
    const hname = liveRows<{ name: string }>({ entities: mat.current.entities }, 'household')[0]?.name ?? '家';
    const id = folderId ?? (await gdriveClient({ getToken: getDriveToken }).createFolder(`${APP_NAME}-${hname}`));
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

  const joinCore = useCallback(async (inv: InvitePayload, displayName: string, restore?: HouseholdBackup) => {
    if (!inv.sync) throw new Error(restore ? '這個備份沒有同步設定，無法從家人那邊取回資料' : '這個家庭還沒有設定同步方式，請家人先設定');
    if (!displayName.trim() && !(inv.member && inv.pair) && !restore) throw new Error('請輸入你的稱呼');
    // #57：邀請碼 15 分鐘有效（舊版 App 產生的沒有期限，先接受）
    // 沒有 exp 的舊版邀請（legacy）1.0 前先接受；TODO(1.0)：1.0 起拒收（見 @home/shared inviteFreshness）
    if (!restore && inviteFreshness(inv.exp, Date.now(), inv.long ? INVITE_LONG_TTL_MS : undefined) === 'expired') throw new Error('這組邀請碼已過期，請家人重新產生');
    const p0 = profileRef.current!;
    // 從備份還原：沿用原本裝置自己的個人帳金鑰作為解密備援（這台是新安裝，自己的金鑰還沒用過）
    const p: Profile = restore?.ownPersonalKey ? { ...p0, personalKey: restore.ownPersonalKey } : p0;
    // 「加入我的另一台裝置」：沿用 QR 上的成員（稱呼不用重填）
    const asDevice = !!(inv.member && inv.pair);
    const next: Profile = { ...p, householdId: inv.householdId, memberId: asDevice || restore ? inv.member! : Crypto.randomUUID() };
    // 先拉取家裡現有資料，確認邀請碼可用
    const epoch = inv.epoch ?? 1;
    const base: HouseholdSecret = { key: inv.key, epoch, keys: { ...(inv.keys ?? {}), [epoch]: inv.key }, sync: inv.sync };
    const sec: HouseholdSecret = restore ? restorePlan(restore).secret : base;
    // #59 自架中繼：先登記這台的簽章公鑰；家庭只接受簽章時要等家人核准
    let joinSign: RelaySigner | null = null;
    if (sec.sync?.kind === 'relay') {
      joinSign = await relaySignForSync({ url: sec.sync.url, token: sec.sync.token, householdId: inv.householdId }, p.deviceId);
      if (joinSign && (await ensureRelayDevice({ url: sec.sync.url, token: sec.sync.token, householdId: inv.householdId }, joinSign)) === 'pending') {
        throw new Error('家裡的伺服器只接受已核准的裝置。已送出這台的加入要求，請家人到「安全性 → 同步簽章」核准後，再按一次加入。');
      }
    }
    await persist.write(snapshotKey(inv.householdId), null);
    mat.current = emptyMaterialized();
    clock.current = new HlcClock(p.deviceId);
    const result = await runSync({
      hid: inv.householdId, secret: sec, device: p.deviceId, sign: joinSign,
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
    // #57：一次性——同一組邀請已經有人用來加入
    if (!restore && !asDevice && inv.nonce && liveRows<{ inviteNonce?: string }>({ entities: mat.current.entities }, 'member').some((m) => m.inviteNonce === inv.nonce)) {
      mat.current = emptyMaterialized();
      throw new Error('這組邀請碼已經使用過了，請家人重新產生');
    }
    if (restore) {
      const meRow = getRow<{ devices?: Record<string, string> }>({ entities: mat.current.entities }, 'member', next.memberId);
      if (!meRow) throw new Error('家裡找不到備份裡的成員，可能已被移除；請請家人重新邀請');
      await saveProfile(next);
      await saveSecret(inv.householdId, sec);
      // issue 112：備份 v2 勾選的自備金鑰與親友圈寫回加密區；需要重新設定的項目存成一次性提示
      await applyBackupExtras(restore).catch(() => undefined);
      // 登記這台裝置的公鑰；個人帳金鑰已從備份取得，之後自動寫持有證明
      commit(mutations.publishDevice(next.memberId, { ...(meRow.devices ?? {}), [p.deviceId]: p.keys!.publicKey }), inv.householdId);
      await writeChain.current;
      setStatus('ready');
      return;
    }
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
    commit(mutations.joinMember(next.memberId, displayName, { [p.deviceId]: p.keys!.publicKey }, inv.nonce), inv.householdId);
    await writeChain.current;
    setStatus('ready');
  }, [commit, saveProfile, saveSecret]);

  const joinWithInvite = useCallback(async (code: string, displayName: string) => {
    const inv = decodeInvite(code);
    if (!inv) throw new Error('邀請碼格式不正確，請重新掃描或貼上');
    await joinCore(inv, displayName);
  }, [joinCore]);

  const restoreFromBackup = useCallback(async (code: string, passphrase: string) => {
    const b = await decryptBackup(code, passphrase);
    await joinCore(restorePlan(b).invite, '', b);
  }, [joinCore]);

  const exportBackup = useCallback(async (passphrase: string, parts: BackupPart[] = []) => {
    const p = profileRef.current;
    const sec = secretRef.current;
    if (!p?.householdId || !sec) throw new Error('還沒有加入家庭');
    const hh = getRow<{ name: string }>({ entities: mat.current.entities }, 'household', p.householdId);
    const extras = parts.length ? await collectBackupExtras() : {};
    return encryptBackup(buildBackup(p, sec, hh?.name ?? '', new Date(), { parts, extras }), passphrase, { random });
  }, []);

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

  // #59 個人帳金鑰 p256 封裝：安全晶片的 ECDH 是非同步的，先算好放快取，再觸發下面的轉交處理
  const p256Ref = useRef<{ agree?: string; shared: Record<string, Uint8Array> }>({ shared: {} });
  const [p256Tick, setP256Tick] = useState(0);
  useEffect(() => {
    const p = profileRef.current;
    if (status !== 'ready' || !p?.householdId) return;
    const need = personalP256Ephemerals(liveRows<PersonalKeyGrant & { id: string }>({ entities: mat.current.entities }, 'personalKeyGrant'), p.deviceId).filter((e) => !p256Ref.current.shared[e]);
    void loadIdentitySigner().then(async (signer) => {
      if (!signer?.hw) return;
      const fresh = need.length ? await precomputeP256(need, signer) : {};
      const changed = p256Ref.current.agree !== signer.agree || Object.keys(fresh).length > 0;
      p256Ref.current = { agree: signer.agree, shared: { ...p256Ref.current.shared, ...fresh } };
      if (changed) setP256Tick((t) => t + 1);
    }).catch(() => undefined);
  }, [status, version]);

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
      const got = receivePersonalKey({ householdId: p.householdId, member: p.memberId, deviceId: p.deviceId, privateKey: p.keys.privateKey, grants, agree: p256Ref.current.agree, p256: p256Ref.current.shared });
      if (got) { void saveSecret(p.householdId, { ...sec, personalKey: got }); return; }
    }
    const ring = personalRing(sec, p.personalKey);
    const next = receiveRotatedKeys({ householdId: p.householdId, member: p.memberId, deviceId: p.deviceId, privateKey: p.keys.privateKey, grants, ring, agree: p256Ref.current.agree, p256: p256Ref.current.shared });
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
    // #59 家庭規則：未通過硬體證明的新裝置不轉交個人帳金鑰（有人標記仍然信任除外）
    const excluded = new Set(exclusionsNow(s, p.householdId));
    const claims = liveRows<DeviceClaim & { id: string }>(s, 'deviceClaim').filter((c) => !excluded.has(c.deviceId));
    const plan = planPersonalKeyGrants({ householdId: p.householdId, member: p.memberId, myDeviceId: p.deviceId, personalKey: key, claims, grants, tokens, now, agree: hardwareAgree(s, p.householdId), random });
    if (plan.grants.length) commit(mutations.personalKeyGrants(plan.grants));
    if (plan.used.length || tokens.length !== (sec.pairing ?? []).length) void saveSecret(p.householdId, { ...sec, pairing: tokens.filter((x) => !plan.used.includes(x.token)) });
  }, [status, version, secret, commit, saveSecret, p256Tick]);

  /**
   * #93 金鑰分享：每次資料有變（同步、寫入）或自己的金鑰改了，整理一次——
   * 收下給這台的封裝、刪掉撤銷或被移除後的副本；這台分享出去的金鑰換了就出新版本、補封給新裝置。
   */
  const keyShareRun = useRef<Promise<void> | null>(null);
  const keyShareAgain = useRef(false);
  const runKeyShares = useCallback(async () => {
    if (keyShareRun.current) { keyShareAgain.current = true; return keyShareRun.current; }
    keyShareRun.current = (async () => {
      do {
        keyShareAgain.current = false;
        const p = profileRef.current;
        if (!p?.householdId || !p.keys) return;
        const local = await loadKeyShare();
        const own = await loadOwnSecrets();
        const r = reconcileKeyShares({ householdId: p.householdId, s: { entities: mat.current.entities }, me: { member: p.memberId, deviceId: p.deviceId, privateKey: p.keys.privateKey, publicKey: p.keys.publicKey }, local, own });
        for (const plan of r.plans) {
          const m = mutations.keyShare(plan);
          if (typeof m !== 'string') commit(m);
        }
        if (r.local !== local) await saveKeyShare(r.local);
      } while (keyShareAgain.current);
    })().catch(() => {}).finally(() => { keyShareRun.current = null; });
    return keyShareRun.current;
  }, [commit]);
  useEffect(() => {
    if (status !== 'ready') return;
    void runKeyShares();
  }, [status, version, secret, runKeyShares]);
  useEffect(() => onOwnKeyChange(() => { void runKeyShares(); }), [runKeyShares]);

  const setKeyShare = useCallback(async (service: KeyShareService, on: boolean) => {
    const p = profileRef.current;
    if (!p?.householdId || !p.keys) throw new Error('還沒有加入家庭');
    await keyShareRun.current;
    const local = await loadKeyShare();
    const r = toggleKeyShare({ householdId: p.householdId, s: { entities: mat.current.entities }, me: { member: p.memberId, deviceId: p.deviceId, privateKey: p.keys.privateKey, publicKey: p.keys.publicKey }, local, own: await loadOwnSecrets(), service, on });
    if (typeof r === 'string') throw new Error(r);
    if (r.plan) {
      const m = mutations.keyShare(r.plan);
      if (typeof m === 'string') throw new Error(m);
      commit(m);
    }
    await saveKeyShare(r.local);
  }, [commit]);

  const setKeyShareOptOut = useCallback(async (optOut: boolean) => {
    const local = await loadKeyShare();
    await saveKeyShare({ ...local, optOut });
  }, []);

  /**
   * 寫入換家庭金鑰的紀錄並完成（#52）：新金鑰、新權杖先存進這台的 household.<id>（pendingRotation），
   * 再寫紀錄、用舊金鑰送出、中繼換權杖、切換。離線時保留 pending，下次同步成功自動完成。
   * 同時輪換被搶先、而且對方那次包含要排除的裝置時，再換一次（只一次）。
   */
  const runRotation = useCallback(async (plan: RotationPlan, m: Mutation, saveFirst?: (sec: HouseholdSecret) => HouseholdSecret): Promise<RotationResult> => {
    const p = profileRef.current!;
    const hid = p.householdId!;
    const cur = secretRef.current!;
    await saveSecret(hid, { ...(saveFirst ? saveFirst(cur) : cur), pendingRotation: { epoch: plan.epoch, rotation: plan.rotation, key: plan.key, sync: plan.sync } });
    commit(m);
    rotationConflict.current = false;
    await doSync();
    const labels = recipientLabels({ entities: mat.current.entities }, plan.recipients);
    const names = (ids: string[]) => ids.map((id) => getRow<{ displayName: string }>({ entities: mat.current.entities }, 'member', id)?.displayName ?? '成員');
    if (rotationConflict.current) {
      // 收下對方那次的金鑰後，若對方的封裝包含已移除的裝置，就再換一次
      await doSync();
      const s: SyncState = { entities: mat.current.entities };
      const sec = secretRef.current!;
      const latest = liveRows<{ epoch: number; recipients: string[] }>(s, 'householdRotation').filter((r) => r.epoch === sec.epoch);
      const revoked = new Set(liveRows<{ deviceId: string }>(s, 'deviceRevoke').map((r) => r.deviceId));
      if (latest.some((r) => r.recipients.some((d) => revoked.has(d))) && p.keys && sec.sync) {
        const tr = trustState(s);
        const again = planHouseholdKeyRotation({ householdId: hid, me: { member: p.memberId, deviceId: p.deviceId, privateKey: p.keys.privateKey, publicKey: p.keys.publicKey }, epoch: sec.epoch, ...tr, agree: hardwareAgree(s, hid), exclude: exclusionsNow(s, hid), sync: sec.sync, random });
        if (typeof again === 'string') throw new Error(again);
        const m2 = mutations.rotateHouseholdKey(s, { memberId: p.memberId, myDeviceId: p.deviceId, epoch: again.epoch, rotation: again.rotation, grants: again.grants });
        if (typeof m2 === 'string') throw new Error(m2);
        await saveSecret(hid, { ...sec, pendingRotation: { epoch: again.epoch, rotation: again.rotation, key: again.key, sync: again.sync } });
        commit(m2);
        rotationConflict.current = false;
        await doSync();
        if (rotationConflict.current) throw new Error('家裡另一台裝置也在換金鑰，請等同步完成後到「家庭與設定」確認，必要時再移除一次');
        return { householdRotated: true, recipients: recipientLabels({ entities: mat.current.entities }, again.recipients), missingMembers: names(again.missingMembers), pending: !!secretRef.current?.pendingRotation };
      }
      return { householdRotated: true, recipients: labels, missingMembers: names(plan.missingMembers), pending: false };
    }
    return { householdRotated: true, recipients: labels, missingMembers: names(plan.missingMembers), pending: secretRef.current?.pendingRotation?.rotation === plan.rotation };
  }, [commit, doSync, saveSecret]);

  /** 移除本人的另一台裝置：新版個人帳金鑰先存在這台，再寫移除紀錄與封裝（紀錄裡只有密文）；可一併換家庭金鑰（#52） */
  const removeMyDevice = useCallback(async (deviceId: string, opts: { rotateHousehold?: boolean } = {}) => {
    const p = profileRef.current;
    let sec = secretRef.current;
    if (!p?.householdId || !sec) throw new Error('還沒有加入家庭');
    if (isRevoked({ entities: mat.current.entities }, p.deviceId)) throw new Error('這台裝置已被移除');
    if (sec.pendingRotation) throw new Error('上一次換金鑰還沒完成，請連上網路同步後再試');
    // 先同步一次：拿到那台裝置最新送出的紀錄（移除之後的紀錄會被忽略）
    if (sec.sync) await doSync().catch(() => {});
    sec = secretRef.current!;
    const hid = p.householdId;
    const s: SyncState = { entities: mat.current.entities };
    const me = getRow<{ devices?: Record<string, string> }>(s, 'member', p.memberId);
    const ring = personalRing(sec, p.personalKey);
    const plan = planPersonalKeyRotation({ householdId: hid, member: p.memberId, myDeviceId: p.deviceId, revoke: deviceId, ring, devices: me?.devices ?? {}, proofs: liveRows<PersonalKeyProof & { id: string }>(s, 'personalKeyProof'), agree: hardwareAgree(s, hid), random });
    if (typeof plan === 'string') throw new Error(plan);
    const snap = await persist.read<SnapshotStore>(snapshotKey(hid));
    const upToSeq = seenUpTo(await opStore.load(hid), snap?.vector, [deviceId])[deviceId];
    const newRing = { version: plan.version, keys: { ...ring.keys, [plan.version]: plan.key } };
    if (opts.rotateHousehold === false || !sec.sync || !p.keys) {
      const m = mutations.revokeDevice(s, { memberId: p.memberId, myDeviceId: p.deviceId, deviceId, version: plan.version, grants: plan.grants, epoch: sec.epoch + 1, upToSeq });
      if (typeof m === 'string') throw new Error(m);
      await saveSecret(hid, withRing(sec, newRing));
      commit(m);
      return { missing: plan.missing, ...NO_ROTATION };
    }
    const tr = trustState(s);
    const hp = planHouseholdKeyRotation({ householdId: hid, me: { member: p.memberId, deviceId: p.deviceId, privateKey: p.keys.privateKey, publicKey: p.keys.publicKey }, epoch: sec.epoch, ...tr, agree: hardwareAgree(s, hid), exclude: exclusionsNow(s, hid), revoke: [deviceId], sync: sec.sync, random });
    if (typeof hp === 'string') throw new Error(hp);
    const m = mutations.rotateHouseholdKey(s, { memberId: p.memberId, myDeviceId: p.deviceId, epoch: hp.epoch, rotation: hp.rotation, grants: hp.grants, revoke: { deviceId, upToSeq, personalVersion: plan.version, personalGrants: plan.grants } });
    if (typeof m === 'string') throw new Error(m);
    const r = await runRotation(hp, m, (cur) => withRing(cur, newRing));
    // #59 中繼上它的簽章公鑰一併刪掉（盡力而為）
    const sy = secretRef.current?.sync;
    if (sy?.kind === 'relay') void forgetRelayDevices({ url: sy.url, token: sy.token, householdId: hid }, p.deviceId, [deviceId]);
    return { missing: plan.missing, ...r };
  }, [commit, doSync, saveSecret, runRotation]);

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
    return encodeInvite({ v: 1, householdId: hh.id, name: hh.name, key: sec.key, epoch: sec.epoch, keys: sec.keys, sync: sec.sync, member: p.memberId, pair: token.token, exp: token.expiresAt });
  }, [saveSecret]);

  /** 家人邀請（#57）：每次產生新的 nonce 與 15 分鐘期限；不寫進紀錄 */
  const newInviteCode = useCallback((ttlMs?: number) => {
    const sec = secretRef.current;
    const hh = liveRows<{ id: string; name: string }>({ entities: mat.current.entities }, 'household')[0];
    if (!sec?.sync || !hh) return null;
    // #59：只有信任的自架環境生效時可以延長（最長 24 小時）
    const trusted = trustedSelfHostActive(householdRuleOf({ entities: mat.current.entities }), sec.sync, selfHostMark);
    const ttl = trusted && ttlMs ? Math.min(ttlMs, INVITE_LONG_TTL_MS) : INVITE_QR_TTL_MS;
    const exp = new Date(Date.now() + ttl).toISOString();
    const nonce = toBase64Url(random(12));
    return { code: encodeInvite({ v: 1, householdId: hh.id, name: hh.name, key: sec.key, epoch: sec.epoch, keys: sec.keys, sync: sec.sync, exp, nonce, ...(ttl > INVITE_QR_TTL_MS ? { long: true as const } : {}) }), exp, nonce };
  }, [selfHostMark]);

  const removeMember = useCallback(async (memberId: string) => {
    const p = profileRef.current!;
    const sec = secretRef.current;
    const s: SyncState = { entities: mat.current.entities };
    const members = liveRows<{ id: string; displayName: string; role: Role; devices?: Record<string, string> }>(s, 'member');
    const reason = checkAdminRetention(members.map((m) => ({ userId: m.id, role: m.role })), { kind: 'remove', userId: memberId });
    if (reason) throw new Error(reason);
    if (!sec?.sync || !p.keys || !p.householdId) {
      commit(mutations.removeMember(memberId));
      return { rotated: false, missingDevices: [], ...NO_ROTATION };
    }
    if (sec.pendingRotation) throw new Error('上一次換金鑰還沒完成，請連上網路同步後再試');
    const hid = p.householdId;
    // 新金鑰、新權杖，封裝給其餘成員的每台有效裝置（#52）
    const tr = trustState(s);
    const plan = planHouseholdKeyRotation({ householdId: hid, me: { member: p.memberId, deviceId: p.deviceId, privateKey: p.keys.privateKey, publicKey: p.keys.publicKey }, epoch: sec.epoch, ...tr, agree: hardwareAgree(s, hid), exclude: exclusionsNow(s, hid), removeMember: memberId, sync: sec.sync, random });
    if (typeof plan === 'string') throw new Error(plan);
    const target = members.find((m) => m.id === memberId);
    const snap = await persist.read<SnapshotStore>(snapshotKey(hid));
    const upToSeq = seenUpTo(await opStore.load(hid), snap?.vector, Object.keys(target?.devices ?? {}));
    const m = mutations.rotateHouseholdKey(s, { memberId: p.memberId, myDeviceId: p.deviceId, epoch: plan.epoch, rotation: plan.rotation, grants: plan.grants, removeMember: { memberId, upToSeq } });
    if (typeof m === 'string') throw new Error(m);
    const r = await runRotation(plan, m);
    const sy = secretRef.current?.sync;
    if (sy?.kind === 'relay') void forgetRelayDevices({ url: sy.url, token: sy.token, householdId: hid }, p.deviceId, Object.keys(target?.devices ?? {}));
    return { rotated: true, missingDevices: r.missingMembers, ...r };
  }, [commit, runRotation]);

  // 桌面小工具：App 開著時，小工具的寫入交給這個工作階段；資料變動後更新小工具（網頁版不載入小工具模組）
  useEffect(() => {
    setLiveSession({ sync: () => ({ entities: mat.current.entities }), memberId: () => profileRef.current?.householdId ? profileRef.current.memberId : null, commit: (m) => commit(m) });
    return () => setLiveSession(null);
  }, [commit]);
  useEffect(() => {
    if (status === 'loading') return;
    const timer = setTimeout(() => {
      const p = profileRef.current;
      void readModuleLock().catch(() => null).then((lock) => refreshWidgets(widgetData({ entities: mat.current.entities }, { meId: p?.householdId ? p.memberId : null, today: todayTaipei(), lockedModules: lock?.modules ?? [] })));
    }, 400);
    return () => clearTimeout(timer);
  }, [status, version]);

  /**
   * #59「最高」等級的身分金鑰：在安全晶片產生（challenge 綁家庭、裝置、X25519 公鑰）→ 發布身分紀錄（只有公鑰與憑證鏈）。
   * 家人裝置之後換家庭金鑰、轉交個人帳金鑰時改用 v3 封裝。降級時刪除晶片內的金鑰與身分紀錄。
   */
  // ── #59 家庭規則與信任的自架環境 ──
  const [securityNotice, setSecurityNotice] = useState<string | null>(null);
  const revokedRef = useRef<Set<string> | undefined>(undefined);
  useEffect(() => {
    const hid = profile?.householdId;
    if (!hid) { setSelfHostMark(false); return; }
    void readSelfHostMark(hid).then(setSelfHostMark);
  }, [profile?.householdId]);
  const ruleNow = (): HouseholdSecurityRule => householdRuleOf({ entities: mat.current.entities });
  const selfHostNow = () => selfHostEligible(secretRef.current?.sync, selfHostMarkRef.current);
  /** 換金鑰時排除的裝置（規則開啟、未驗證、沒有人標記仍然信任；信任的自架環境生效時不排除） */
  const exclusionsNow = (s: SyncState, hid: string) => {
    const rule = householdRuleOf(s);
    if (!rule.requireAttestation) return [];
    return attestationExclusions(householdDeviceTrust(s, hid, revokedRef.current), rule, trustedSelfHostActive(rule, secretRef.current?.sync, selfHostMarkRef.current));
  };
  // 規則開啟時（有網路）查 Google 撤銷清單，快取 24 小時
  const ruleOn = status === 'ready' && householdRuleOf({ entities: mat.current.entities }).requireAttestation;
  useEffect(() => {
    if (!ruleOn) return;
    void attestationRevocations().then((r) => { revokedRef.current = r; }).catch(() => undefined);
  }, [ruleOn]);
  // 網址改成公網：自動關閉信任的自架環境、基本等級回到標準（並重新加密本機資料）
  useEffect(() => {
    const p = profileRef.current;
    const sync = secret?.sync;
    if (status !== 'ready' || !p?.householdId || !sync) return;
    const eligible = selfHostEligible(sync, selfHostMark);
    if (!eligible && ruleNow().trustedSelfHost) {
      const m = mutations.setHouseholdRule({ entities: mat.current.entities }, { trustedSelfHost: false }, p.memberId, { selfHost: false, reason: '同步網址不是私有網段，自動關閉「信任的自架環境」' });
      if (typeof m !== 'string') commit(m);
      setSecurityNotice('同步網址不是家裡的私有網段，已自動關閉「信任的自架環境」，並通知全家。');
    }
    if (!basicLevelAllowed(sync, selfHostMark)) {
      void readLevel().then(async (lv) => {
        if (lv !== 'basic') return;
        await setSecurityLevel('standard', { sync: sync.kind, selfHost: false });
        setSecurityNotice('同步網址不是家裡的私有網段，這台已自動回到「標準」並重新加密本機資料。');
      }).catch(() => undefined);
    }
  }, [status, version, secret?.sync, selfHostMark, commit]); // eslint-disable-line react-hooks/exhaustive-deps

  const householdSecurity = useMemo<Session['householdSecurity']>(() => {
    const s: SyncState = { entities: mat.current.entities };
    const rule = householdRuleOf(s);
    const selfHost = selfHostEligible(secret?.sync, selfHostMark);
    return {
      rule, selfHost, marked: selfHostMark, trustedActive: rule.trustedSelfHost && selfHost,
      setMarked: async (on) => {
        const hid = profileRef.current?.householdId;
        if (!hid) return;
        await writeSelfHostMark(hid, on);
        setSelfHostMark(on);
      },
      setRule: (patch) => {
        const p = profileRef.current;
        const m = mutations.setHouseholdRule({ entities: mat.current.entities }, patch, p?.memberId ?? null, { selfHost: selfHostNow() });
        if (typeof m === 'string') return m;
        commit(m);
        return null;
      },
      trust: async () => {
        const hid = profileRef.current?.householdId;
        if (!hid) return [];
        if (rule.requireAttestation) revokedRef.current = await attestationRevocations().catch(() => revokedRef.current);
        return householdDeviceTrust({ entities: mat.current.entities }, hid, revokedRef.current);
      },
      notice: securityNotice,
      clearNotice: () => setSecurityNotice(null),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, secret?.sync, selfHostMark, securityNotice, commit]);

  /** #59 換身分金鑰時由舊金鑰替新金鑰在中繼背書（只接受簽章的家庭不用再等核准） */
  const endorseRelay = useCallback(async (old: IdentitySigner, pub: string) => {
    const p = profileRef.current;
    const sync = secretRef.current?.sync;
    if (!p?.householdId || sync?.kind !== 'relay') return;
    await registerRelayDevice({ url: sync.url, token: sync.token, householdId: p.householdId, sign: { deviceId: p.deviceId, signer: old } }, { deviceId: p.deviceId, pub });
  }, []);

  const relaySign = useMemo<Session['relaySign']>(() => {
    const sync = secret?.sync;
    const p = profile;
    if (!p?.householdId || sync?.kind !== 'relay') return null;
    const cfg = { url: sync.url, token: sync.token, householdId: p.householdId };
    return {
      state: () => relaySignState(cfg, p.deviceId),
      setSignedOnly: (on) => setSignedOnly(cfg, p.deviceId, on),
      approve: (target) => approveDevice(cfg, p.deviceId, target),
      remove: (target) => removeDevice(cfg, p.deviceId, target),
    };
  }, [secret?.sync, profile]);

  const identityHooks = useMemo<IdentityHooks | undefined>(() => {
    if (!profile?.householdId || !profile.keys) return undefined;
    return {
      async publish() {
        const p = profileRef.current;
        if (!p?.householdId || !p.keys) throw new Error('加入家庭後才能選');
        const rec = await createHardwareIdentity({ householdId: p.householdId, member: p.memberId, deviceId: p.deviceId, devicePub: p.keys.publicKey }, new Date(), endorseRelay);
        const m = mutations.deviceIdentity(rec, { memberId: p.memberId, deviceId: p.deviceId });
        if (typeof m === 'string') throw new Error(m);
        commit(m);
      },
      async unpublish() {
        const p = profileRef.current;
        await removeIdentity(endorseRelay);
        if (p && getRow({ entities: mat.current.entities }, 'deviceIdentity', p.deviceId)) commit(mutations.removeDeviceIdentity(p.deviceId));
      },
    };
  }, [profile?.householdId, profile?.keys, commit, endorseRelay]);

  // 離開「最高」時中斷（等級已改、身分還在）：補刪
  useEffect(() => {
    if (status !== 'ready' || !identityHooks) return;
    void (async () => {
      if ((await readStoredIdentity())?.kind === 'hardware' && (await readLevel()) !== 'highest') await identityHooks.unpublish();
    })().catch(() => undefined);
  }, [status, identityHooks]);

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
      secret, syncStatus, syncNow: doSync, configureRelay, setRelayAlt, configureDrive, disableSync, joinWithInvite, exportBackup, restoreFromBackup, removeMember,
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
      sealDirect: (payload) => {
        const p = profileRef.current;
        const pair = dmMembers(payload.thread);
        if (!p || !pair || !pair.includes(p.memberId)) return '只能傳私訊給家人';
        if (!p.householdId || !p.keys) return '這台裝置還沒有加密金鑰';
        const tr = trustState({ entities: mat.current.entities });
        const recips = directRecipients(tr.members, tr.revokes, pair);
        if (!recips.some((r) => r.member !== p.memberId)) return '對方的裝置還沒有加密金鑰，請對方更新 App 後再試';
        return { seals: sealDirect(p.householdId, { member: p.memberId, deviceId: p.deviceId, privateKey: p.keys.privateKey, publicKey: p.keys.publicKey }, recips, payload, random), fromPub: p.keys.publicKey };
      },
      openDirect: (m) => {
        const p = profileRef.current;
        if (!p || !p.householdId || !p.keys || !m.fromPub || !m.seals?.[p.deviceId]) return null;
        const hit = directCache.current.get(m.id);
        if (hit) return hit;
        const head = { id: m.id, thread: m.thread, from: m.from, fromDevice: m.fromDevice, fromPub: m.fromPub };
        let out: DirectPayload | null = null;
        try {
          const tr = trustState({ entities: mat.current.entities });
          if (trustedMessageSender(tr.members, tr.revokes, head)) out = openDirect(p.householdId, { deviceId: p.deviceId, privateKey: p.keys.privateKey }, head, m.seals);
        } catch { out = null; }
        // 只快取解得開的（成員資料還沒同步到時，下次再試）
        if (out) directCache.current.set(m.id, out);
        return out;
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
