// #59 裝置身分：「最高」等級的安全晶片身分金鑰、同步中繼的裝置簽章（由 SessionProvider 使用）
import { registerRelayDevice, type IdentitySigner } from '@home/shared';
import { useCallback, useEffect, useMemo } from 'react';
import { createHardwareIdentity, readStoredIdentity, removeIdentity } from './identity';
import { mutations } from './mutations';
import { approveDevice, relaySignState, removeDevice, setSignedOnly } from './relayAuth';
import { readLevel, type IdentityHooks } from './secrets';
import { orThrow, relayConfig, type SessionCore, type SessionView } from './sessionCore';
import type { Session } from './sessionTypes';
import { getRow } from './sync';

export function useDeviceIdentity({ profileRef, secretRef, state, commit }: SessionCore, { status, profile, secret }: SessionView): Pick<Session, 'identityHooks' | 'relaySign'> {
  /** 換身分金鑰時由舊金鑰替新金鑰在中繼背書（只接受簽章的家庭不用再等核准） */
  const endorseRelay = useCallback(async (old: IdentitySigner, pub: string) => {
    const p = profileRef.current;
    const sync = secretRef.current?.sync;
    if (!p?.householdId || sync?.kind !== 'relay') return;
    await registerRelayDevice({ ...relayConfig(sync, p.householdId), sign: { deviceId: p.deviceId, signer: old } }, { deviceId: p.deviceId, pub });
  }, [profileRef, secretRef]);

  const relaySign = useMemo<Session['relaySign']>(() => {
    const sync = secret?.sync;
    if (!profile?.householdId || sync?.kind !== 'relay') return null;
    const cfg = relayConfig(sync, profile.householdId);
    const { deviceId } = profile;
    return {
      state: () => relaySignState(cfg, deviceId),
      setSignedOnly: (on) => setSignedOnly(cfg, deviceId, on),
      approve: (target) => approveDevice(cfg, deviceId, target),
      remove: (target) => removeDevice(cfg, deviceId, target),
    };
  }, [secret?.sync, profile]);

  /**
   * 「最高」等級的身分金鑰：在安全晶片產生（challenge 綁家庭、裝置、X25519 公鑰）→ 發布身分紀錄（只有公鑰與憑證鏈）。
   * 家人裝置之後換家庭金鑰、轉交個人帳金鑰時改用 v3 封裝。降級時刪除晶片內的金鑰與身分紀錄。
   */
  const identityHooks = useMemo<IdentityHooks | undefined>(() => {
    if (!profile?.householdId || !profile.keys) return undefined;
    return {
      async publish() {
        const p = profileRef.current;
        if (!p?.householdId || !p.keys) throw new Error('加入家庭後才能選');
        const rec = await createHardwareIdentity({ householdId: p.householdId, member: p.memberId, deviceId: p.deviceId, devicePub: p.keys.publicKey }, new Date(), endorseRelay);
        commit(orThrow(mutations.deviceIdentity(rec, { memberId: p.memberId, deviceId: p.deviceId })));
      },
      async unpublish() {
        const p = profileRef.current;
        await removeIdentity(endorseRelay);
        if (p && getRow(state(), 'deviceIdentity', p.deviceId)) commit(mutations.removeDeviceIdentity(p.deviceId));
      },
    };
  }, [profile?.householdId, profile?.keys, profileRef, state, commit, endorseRelay]);

  // 離開「最高」時中斷（等級已改、身分還在）：補刪
  useEffect(() => {
    if (status !== 'ready' || !identityHooks) return;
    void (async () => {
      if ((await readStoredIdentity())?.kind === 'hardware' && (await readLevel()) !== 'highest') await identityHooks.unpublish();
    })().catch(() => undefined);
  }, [status, identityHooks]);

  return { identityHooks, relaySign };
}
