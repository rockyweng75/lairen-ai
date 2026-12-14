// #93 金鑰分享：同步後補封裝給家人、開關分享、不使用家人分享（由 SessionProvider 使用）
import type { KeyShareService, Materialized } from '@home/shared';
import { type MutableRefObject, useCallback, useEffect, useRef } from 'react';
import { loadKeyShare, loadOwnSecrets, onOwnKeyChange, reconcileKeyShares, saveKeyShare, toggleKeyShare } from './keyShare';
import type { Profile } from './localStore';
import { mutations, type Mutation } from './mutations';
import type { Status } from './sessionTypes';

export function useKeyShares({ status, version, secret, profileRef, mat, commit }: {
  status: Status;
  version: number;
  secret: unknown;
  profileRef: MutableRefObject<Profile | null>;
  mat: MutableRefObject<Materialized>;
  commit: (m: Mutation) => void;
}) {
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

  return { setKeyShare, setKeyShareOptOut };
}
