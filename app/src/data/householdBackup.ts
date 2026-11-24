import type { HouseholdBackup, InvitePayload } from '@home/shared';
import type { Profile } from './localStore';
import { personalRing, withRing, type HouseholdSecret } from './syncManager';

/**
 * 加密匯出家庭金鑰（#56）的內容對應：只放換手機需要的金鑰，不含裝置私鑰、配對碼與待完成的換金鑰。
 */
export function buildBackup(p: Profile, sec: HouseholdSecret, householdName: string, now = new Date()): HouseholdBackup {
  if (!p.householdId) throw new Error('還沒有加入家庭');
  const ring = personalRing(sec, p.personalKey);
  return {
    v: 1, householdId: p.householdId, name: householdName, memberId: p.memberId,
    key: sec.key, epoch: sec.epoch, keys: { ...sec.keys }, sync: sec.sync,
    ...(ring.version ? { personal: { version: ring.version, keys: { ...ring.keys } } } : {}),
    ...(p.personalKey ? { ownPersonalKey: p.personalKey } : {}),
    createdAt: now.toISOString(),
  };
}

/** 還原：當成「以同一位成員加入」的邀請，加上個人帳金鑰環 */
export function restorePlan(b: HouseholdBackup): { invite: InvitePayload; secret: HouseholdSecret; ownPersonalKey?: string } {
  const invite: InvitePayload = { v: 1, householdId: b.householdId, name: b.name, key: b.key, epoch: b.epoch, keys: b.keys, sync: b.sync, member: b.memberId };
  const base: HouseholdSecret = { key: b.key, epoch: b.epoch, keys: { ...b.keys, [b.epoch]: b.key }, sync: b.sync };
  return { invite, secret: b.personal?.version ? withRing(base, b.personal) : base, ...(b.ownPersonalKey ? { ownPersonalKey: b.ownPersonalKey } : {}) };
}
