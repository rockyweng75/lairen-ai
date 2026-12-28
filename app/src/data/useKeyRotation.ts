// 移除裝置或成員時換金鑰（#45 個人帳金鑰、#52 家庭金鑰與同步權杖；由 SessionProvider 使用）
import { checkAdminRetention, planHouseholdKeyRotation, planPersonalKeyRotation, type PersonalKeyProof, type Role, type RotationPlan } from '@home/shared';
import { type MutableRefObject, useCallback } from 'react';
import { isRevoked } from './devices';
import { hardwareAgree, recipientLabels, seenUpTo, trustState } from './householdRotation';
import type { Profile } from './localStore';
import { mutations, type Mutation } from './mutations';
import { opStore } from './opstore';
import { persist } from './persist';
import { forgetRelayDevices } from './relayAuth';
import { deviceSelf, orThrow, relayConfig, type SessionCore } from './sessionCore';
import type { RotationResult, Session } from './sessionTypes';
import { getRow, liveRows, type SyncState } from './sync';
import { personalRing, random, snapshotKey, withRing, type HouseholdSecret, type SnapshotStore } from './syncManager';

const NO_ROTATION: RotationResult = { householdRotated: false, recipients: [], missingMembers: [], pending: false };

const pendingOf = (plan: RotationPlan): HouseholdSecret['pendingRotation'] => ({ epoch: plan.epoch, rotation: plan.rotation, key: plan.key, sync: plan.sync });

/** 這些裝置的紀錄已收到第幾號（之後的忽略） */
async function seenSeq(hid: string, deviceIds: string[]): Promise<Record<string, number>> {
  const snap = await persist.read<SnapshotStore>(snapshotKey(hid));
  return seenUpTo(await opStore.load(hid), snap?.vector, deviceIds);
}

export function useKeyRotation({ profileRef, secretRef, state, commit, saveSecret }: SessionCore, { doSync, rotationConflict, exclusionsNow }: {
  doSync: () => Promise<void>;
  /** 這台發起的換金鑰被別台搶先（同步時設定） */
  rotationConflict: MutableRefObject<boolean>;
  exclusionsNow: (s: SyncState, hid: string) => string[];
}) {
  /** 新家庭金鑰與同步權杖，封裝給其餘成員的每台有效裝置 */
  const planHousehold = useCallback((p: Profile, sec: HouseholdSecret, s: SyncState, drop: { revoke?: string[]; removeMember?: string } = {}): RotationPlan => {
    const hid = p.householdId!;
    return orThrow(planHouseholdKeyRotation({ householdId: hid, me: deviceSelf(p, p.keys!), epoch: sec.epoch, ...trustState(s), agree: hardwareAgree(s, hid), exclude: exclusionsNow(s, hid), ...drop, sync: sec.sync, random }));
  }, [exclusionsNow]);

  /** 換金鑰的變更紀錄（只有密文封裝） */
  const rotationOps = useCallback((p: Profile, s: SyncState, plan: RotationPlan, drop: Pick<Parameters<typeof mutations.rotateHouseholdKey>[1], 'revoke' | 'removeMember'> = {}): Mutation =>
    orThrow(mutations.rotateHouseholdKey(s, { memberId: p.memberId, myDeviceId: p.deviceId, epoch: plan.epoch, rotation: plan.rotation, grants: plan.grants, ...drop })), []);

  /** #59 中繼上它們的簽章公鑰一併刪掉（盡力而為） */
  const forgetOnRelay = useCallback((p: Profile, deviceIds: string[]) => {
    const sync = secretRef.current?.sync;
    if (sync?.kind === 'relay') void forgetRelayDevices(relayConfig(sync, p.householdId!), p.deviceId, deviceIds);
  }, [secretRef]);

  /**
   * 寫入換家庭金鑰的紀錄並完成（#52）：新金鑰、新權杖先存進這台的 household.<id>（pendingRotation），
   * 再寫紀錄、用舊金鑰送出、中繼換權杖、切換。離線時保留 pending，下次同步成功自動完成。
   * 同時輪換被搶先、而且對方那次包含要排除的裝置時，再換一次（只一次）。
   */
  const runRotation = useCallback(async (plan: RotationPlan, m: Mutation, saveFirst?: (sec: HouseholdSecret) => HouseholdSecret): Promise<RotationResult> => {
    const p = profileRef.current!;
    const hid = p.householdId!;
    const start = async (sec: HouseholdSecret, next: RotationPlan, ops: Mutation) => {
      await saveSecret(hid, { ...sec, pendingRotation: pendingOf(next) });
      commit(ops);
      rotationConflict.current = false;
      await doSync();
    };
    const result = (recipients: string[], missing: string[], pending: boolean): RotationResult => ({
      householdRotated: true, recipients, pending,
      missingMembers: missing.map((id) => getRow<{ displayName: string }>(state(), 'member', id)?.displayName ?? '成員'),
    });
    const cur = secretRef.current!;
    await start(saveFirst ? saveFirst(cur) : cur, plan, m);
    const labels = recipientLabels(state(), plan.recipients);
    if (!rotationConflict.current) return result(labels, plan.missingMembers, secretRef.current?.pendingRotation?.rotation === plan.rotation);

    // 收下對方那次的金鑰後，若對方的封裝包含已移除的裝置，就再換一次
    await doSync();
    const s = state();
    const sec = secretRef.current!;
    const latest = liveRows<{ epoch: number; recipients: string[] }>(s, 'householdRotation').filter((r) => r.epoch === sec.epoch);
    const revoked = new Set(liveRows<{ deviceId: string }>(s, 'deviceRevoke').map((r) => r.deviceId));
    if (!latest.some((r) => r.recipients.some((d) => revoked.has(d))) || !p.keys || !sec.sync) return result(labels, plan.missingMembers, false);
    const again = planHousehold(p, sec, s);
    await start(sec, again, rotationOps(p, s, again));
    if (rotationConflict.current) throw new Error('家裡另一台裝置也在換金鑰，請等同步完成後到「家庭與設定」確認，必要時再移除一次');
    return result(recipientLabels(state(), again.recipients), again.missingMembers, !!secretRef.current?.pendingRotation);
  }, [profileRef, secretRef, state, commit, saveSecret, doSync, rotationConflict, planHousehold, rotationOps]);

  /** 移除本人的另一台裝置：新版個人帳金鑰先存在這台，再寫移除紀錄與封裝（紀錄裡只有密文）；可一併換家庭金鑰（#52） */
  const removeMyDevice = useCallback<Session['removeMyDevice']>(async (deviceId, opts = {}) => {
    const p = profileRef.current;
    let sec = secretRef.current;
    if (!p?.householdId || !sec) throw new Error('還沒有加入家庭');
    if (isRevoked(state(), p.deviceId)) throw new Error('這台裝置已被移除');
    if (sec.pendingRotation) throw new Error('上一次換金鑰還沒完成，請連上網路同步後再試');
    // 先同步一次：拿到那台裝置最新送出的紀錄（移除之後的紀錄會被忽略）
    if (sec.sync) await doSync().catch(() => {});
    sec = secretRef.current!;
    const hid = p.householdId;
    const s = state();
    const me = getRow<{ devices?: Record<string, string> }>(s, 'member', p.memberId);
    const ring = personalRing(sec, p.personalKey);
    const personal = orThrow(planPersonalKeyRotation({ householdId: hid, member: p.memberId, myDeviceId: p.deviceId, revoke: deviceId, ring, devices: me?.devices ?? {}, proofs: liveRows<PersonalKeyProof & { id: string }>(s, 'personalKeyProof'), agree: hardwareAgree(s, hid), random }));
    const upToSeq = (await seenSeq(hid, [deviceId]))[deviceId];
    const newRing = { version: personal.version, keys: { ...ring.keys, [personal.version]: personal.key } };
    if (opts.rotateHousehold === false || !sec.sync || !p.keys) {
      const m = orThrow(mutations.revokeDevice(s, { memberId: p.memberId, myDeviceId: p.deviceId, deviceId, version: personal.version, grants: personal.grants, epoch: sec.epoch + 1, upToSeq }));
      await saveSecret(hid, withRing(sec, newRing));
      commit(m);
      return { missing: personal.missing, ...NO_ROTATION };
    }
    const plan = planHousehold(p, sec, s, { revoke: [deviceId] });
    const m = rotationOps(p, s, plan, { revoke: { deviceId, upToSeq, personalVersion: personal.version, personalGrants: personal.grants } });
    const r = await runRotation(plan, m, (cur) => withRing(cur, newRing));
    forgetOnRelay(p, [deviceId]);
    return { missing: personal.missing, ...r };
  }, [profileRef, secretRef, state, commit, saveSecret, doSync, planHousehold, rotationOps, runRotation, forgetOnRelay]);

  const removeMember = useCallback<Session['removeMember']>(async (memberId) => {
    const p = profileRef.current!;
    const sec = secretRef.current;
    const s = state();
    const members = liveRows<{ id: string; displayName: string; role: Role; devices?: Record<string, string> }>(s, 'member');
    const reason = checkAdminRetention(members.map((m) => ({ userId: m.id, role: m.role })), { kind: 'remove', userId: memberId });
    if (reason) throw new Error(reason);
    if (!sec?.sync || !p.keys || !p.householdId) {
      commit(mutations.removeMember(s, memberId));
      return { rotated: false, missingDevices: [], ...NO_ROTATION };
    }
    if (sec.pendingRotation) throw new Error('上一次換金鑰還沒完成，請連上網路同步後再試');
    // 新金鑰、新權杖，封裝給其餘成員的每台有效裝置（#52）
    const plan = planHousehold(p, sec, s, { removeMember: memberId });
    const deviceIds = Object.keys(members.find((m) => m.id === memberId)?.devices ?? {});
    const upToSeq = await seenSeq(p.householdId, deviceIds);
    const r = await runRotation(plan, rotationOps(p, s, plan, { removeMember: { memberId, upToSeq } }));
    forgetOnRelay(p, deviceIds);
    return { rotated: true, missingDevices: r.missingMembers, ...r };
  }, [profileRef, secretRef, state, commit, planHousehold, rotationOps, runRotation, forgetOnRelay]);

  return { removeMyDevice, removeMember };
}
