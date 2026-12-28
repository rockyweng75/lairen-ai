// 產生邀請碼：邀請家人、加入我的另一台裝置（由 SessionProvider 使用）
import { encodeInvite, generatePairingToken, INVITE_LONG_TTL_MS, INVITE_QR_TTL_MS, toBase64Url, trustedSelfHostActive, type InvitePayload } from '@home/shared';
import { useCallback } from 'react';
import { householdRuleOf } from './householdRules';
import type { SessionCore } from './sessionCore';
import type { Session } from './sessionTypes';
import { liveRows, type SyncState } from './sync';
import { random, type HouseholdSecret } from './syncManager';

/** 邀請碼共同的內容：家庭、金鑰與同步設定；尚未設定同步時為 null */
function inviteBase(s: SyncState, sec: HouseholdSecret | null): InvitePayload | null {
  const hh = liveRows<{ id: string; name: string }>(s, 'household')[0];
  if (!sec?.sync || !hh) return null;
  return { v: 1, householdId: hh.id, name: hh.name, key: sec.key, epoch: sec.epoch, keys: sec.keys, sync: sec.sync };
}

export function useInvites({ profileRef, secretRef, state, saveSecret }: SessionCore, selfHostMark: boolean): Pick<Session, 'deviceInviteCode' | 'newInviteCode'> {
  const deviceInviteCode = useCallback(async () => {
    const p = profileRef.current;
    const sec = secretRef.current;
    const base = inviteBase(state(), sec);
    if (!p?.householdId || !sec || !base) return null;
    const now = Date.now();
    const token = generatePairingToken(now, random);
    await saveSecret(p.householdId, { ...sec, pairing: [...(sec.pairing ?? []).filter((x) => Date.parse(x.expiresAt) > now), token] });
    return encodeInvite({ ...base, member: p.memberId, pair: token.token, exp: token.expiresAt });
  }, [profileRef, secretRef, state, saveSecret]);

  /** 家人邀請（#57）：每次產生新的 nonce 與 15 分鐘期限；不寫進紀錄 */
  const newInviteCode = useCallback((ttlMs?: number) => {
    const s = state();
    const base = inviteBase(s, secretRef.current);
    if (!base) return null;
    // #59：只有信任的自架環境生效時可以延長（最長 24 小時）
    const trusted = trustedSelfHostActive(householdRuleOf(s), base.sync, selfHostMark);
    const ttl = trusted && ttlMs ? Math.min(ttlMs, INVITE_LONG_TTL_MS) : INVITE_QR_TTL_MS;
    const exp = new Date(Date.now() + ttl).toISOString();
    const nonce = toBase64Url(random(12));
    return { code: encodeInvite({ ...base, exp, nonce, ...(ttl > INVITE_QR_TTL_MS ? { long: true as const } : {}) }), exp, nonce };
  }, [secretRef, state, selfHostMark]);

  return { deviceInviteCode, newInviteCode };
}
