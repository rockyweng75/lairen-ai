// 同步引擎：拉取與送出、收下新家庭金鑰、完成換金鑰、即時通知與定期同步（由 SessionProvider 使用）
import { DriveError, householdV3Ephemerals, precomputeP256, receiveHouseholdKeys, RelayError, relayRotations, rotateRelayToken, type Op } from '@home/shared';
import { type MutableRefObject, useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { abandonRotation, applyReceived, finishRotation, householdGrants, legacyGrants, removedHere, trustState } from './householdRotation';
import { loadIdentitySigner } from './identity';
import { opStore } from './opstore';
import { relaySignForSync } from './relayAuth';
import { deviceSelf, relayConfig, type SessionCore, type SessionView } from './sessionCore';
import { runSync, subscribe, type SnapshotStore, type SyncStatusInfo } from './syncManager';

const POLL_MS = 30_000;
const REMOVED_MESSAGE = '這台裝置已被移除，已停止同步';

export function useSessionSync(core: SessionCore, { status, profile, secret }: SessionView, { receiveOps, loadSnapshot, photoHashes, scheduleSync, doSyncRef }: {
  receiveOps: (ops: Op[]) => Promise<number>;
  loadSnapshot: (snap: SnapshotStore) => Promise<void>;
  photoHashes: () => string[];
  scheduleSync: (ms?: number) => void;
  /** 登記目前的同步函式，給 scheduleSync 呼叫 */
  doSyncRef: MutableRefObject<(() => Promise<void>) | null>;
}) {
  const { mat, profileRef, secretRef, writeChain, relaySignRef, state, saveSecret } = core;
  const [syncStatus, setSyncStatus] = useState<SyncStatusInfo>({ state: 'off', lastSyncAt: null, message: null, live: false });
  const syncing = useRef<Promise<void> | null>(null);
  const again = useRef(false);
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
    const s = state();
    if (removedHere(s, p.memberId, p.deviceId)) return false;
    const grants = householdGrants(s);
    const ring = { epoch: sec.epoch, keys: sec.keys, rotations: sec.rotations, alt: sec.alt };
    let winners: Record<number, string> | undefined;
    const fresh = grants.filter((g) => g.recipient === p.deviceId && g.epoch >= sec.epoch && sec.rotations?.[g.epoch] !== g.rotation && !arbitrated.current.has(`${g.epoch}:${g.rotation}`));
    if (fresh.length && sec.sync?.kind === 'relay') {
      try {
        winners = await relayRotations({ ...relayConfig(sec.sync, p.householdId), sign: relaySignRef.current });
        for (const g of fresh) arbitrated.current.add(`${g.epoch}:${g.rotation}`);
      } catch {
        return false; // 問不到中繼：下次再試，避免選錯
      }
    }
    // #59 v3 封裝：先請安全晶片算 ECDH
    const signer = await loadIdentitySigner();
    const v3 = signer?.hw ? householdV3Ephemerals(fresh, p.deviceId) : [];
    const p256 = v3.length && signer ? await precomputeP256(v3, signer) : undefined;
    const got = receiveHouseholdKeys({ householdId: p.householdId, ...deviceSelf(p, p.keys), grants, legacy: legacyGrants(s), ...trustState(s), ring, winners, ...(signer?.hw ? { agree: signer.agree, p256 } : {}) });
    if (got.ring === ring) return false;
    const next = applyReceived(sec, got);
    if (sec.pendingRotation && !next.pendingRotation) rotationConflict.current = true;
    await saveSecret(p.householdId, next);
    return got.adopted.length > 0;
  }, [profileRef, secretRef, relaySignRef, state, saveSecret]);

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
        await rotateRelayToken({ ...relayConfig(sec.sync, hid), sign: relaySignRef.current }, pend.sync.token, fetch, { epoch: pend.epoch, rotation: pend.rotation });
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
  }, [secretRef, relaySignRef, saveSecret]);

  const doSync = useCallback(async () => {
    const p = profileRef.current;
    const sec = secretRef.current;
    if (!p?.householdId || !sec?.sync) return;
    if (syncing.current) {
      again.current = true;
      return syncing.current;
    }
    const hid = p.householdId;
    const isRemoved = () => removedHere(state(), p.memberId, p.deviceId);
    const showRemoved = () => setSyncStatus((x) => ({ ...x, state: 'off', live: false, message: REMOVED_MESSAGE }));
    syncing.current = (async () => {
      setSyncStatus((x) => ({ ...x, state: 'syncing', message: null }));
      try {
        do {
          again.current = false;
          await writeChain.current;
          // 被移除的裝置：停止同步（本機資料保留）
          if (isRemoved()) break;
          try {
            const cur = secretRef.current ?? sec;
            // #59 裝置簽章：已登記才簽；舊版中繼照舊只用權杖
            relaySignRef.current = cur.sync?.kind === 'relay' ? await relaySignForSync(relayConfig(cur.sync, hid), p.deviceId) : null;
            await runSync({
              hid, secret: cur, device: p.deviceId, sign: relaySignRef.current, localOps: () => opStore.load(hid), receive: receiveOps,
              photoHashes, materialized: () => mat.current, loadSnapshot,
            });
          } catch (e) {
            // 權杖已被換掉（舊權杖只能讀）：拉到的紀錄裡可能有給這台的新金鑰與新權杖，收下後重試
            if (e instanceof RelayError && (e.status === 401 || e.status === 403) && (await applyGrants())) {
              again.current = true;
              continue;
            }
            throw e;
          }
          if (isRemoved()) break;
          if (await finishPending(hid)) again.current = true;
          if (await applyGrants()) again.current = true;
        } while (again.current);
        if (isRemoved()) showRemoved();
        else setSyncStatus((x) => ({ ...x, state: 'idle', lastSyncAt: new Date().toISOString(), message: null }));
      } catch (e) {
        if (isRemoved()) {
          showRemoved();
          return;
        }
        const offline = (e instanceof RelayError || e instanceof DriveError) && e.status === 0;
        setSyncStatus((x) => ({ ...x, state: offline ? 'offline' : 'error', message: e instanceof Error ? e.message : '同步失敗' }));
      } finally {
        syncing.current = null;
      }
    })();
    return syncing.current;
  }, [mat, profileRef, secretRef, writeChain, relaySignRef, state, receiveOps, loadSnapshot, photoHashes, applyGrants, finishPending]);

  doSyncRef.current = doSync;

  const removed = !!profile?.householdId && removedHere(state(), profile.memberId, profile.deviceId);
  // 有同步設定時：啟動同步、即時通知、定期與回到前景時同步；被移除的裝置不同步
  useEffect(() => {
    const hid = profile?.householdId;
    const cfg = secret?.sync;
    if (status !== 'ready' || !hid || !cfg) {
      setSyncStatus((x) => ({ ...x, state: 'off', live: false, message: null }));
      return;
    }
    if (removed) {
      setSyncStatus((x) => ({ ...x, state: 'off', live: false, message: REMOVED_MESSAGE }));
      return;
    }
    setSyncStatus((x) => ({ ...x, state: 'idle' }));
    const syncQuietly = () => { doSync().catch(() => {}); };
    syncQuietly();
    const unsub = subscribe(hid, cfg, () => scheduleSync(200), (live) => {
      setSyncStatus((x) => ({ ...x, live }));
      if (live) scheduleSync(200);
    }, () => relaySignRef.current);
    const timer = setInterval(syncQuietly, POLL_MS);
    const app = AppState.addEventListener('change', (st) => { if (st === 'active') syncQuietly(); });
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

  return { syncStatus, doSync, rotationConflict };
}
