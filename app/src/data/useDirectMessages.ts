// issue 104-A 私訊的加密與解密（由 SessionProvider 使用）
import { directRecipients, dmMembers, openDirect as openSealed, sealDirect as sealFor, trustedMessageSender, type DirectPayload, type MessageLike } from '@home/shared';
import { useCallback, useRef } from 'react';
import { trustState } from './householdRotation';
import { deviceSelf, type SessionCore } from './sessionCore';
import type { Session } from './sessionTypes';
import { random } from './syncManager';

export function useDirectMessages({ profileRef, state }: SessionCore): Pick<Session, 'sealDirect' | 'openDirect'> {
  /** 解開的私訊（只在記憶體） */
  const cache = useRef(new Map<string, DirectPayload>());

  const sealDirect = useCallback<Session['sealDirect']>((payload) => {
    const p = profileRef.current;
    const pair = dmMembers(payload.thread);
    if (!p || !pair || !pair.includes(p.memberId)) return '只能傳私訊給家人';
    if (!p.householdId || !p.keys) return '這台裝置還沒有加密金鑰';
    const s = state();
    const peer = pair.find((x) => x !== p.memberId);
    if (peer && (!s.entities.member?.[peer] || s.entities.member[peer].isDeleted)) return '對方已不在這個家庭，不能再傳私訊';
    const tr = trustState(s);
    const recips = directRecipients(tr.members, tr.revokes, pair);
    if (!recips.some((r) => r.member !== p.memberId)) return '對方的裝置還沒有加密金鑰，請對方更新 App 後再試';
    return { seals: sealFor(p.householdId, deviceSelf(p, p.keys), recips, payload, random), fromPub: p.keys.publicKey };
  }, [profileRef, state]);

  const openDirect = useCallback((m: MessageLike): DirectPayload | null => {
    const p = profileRef.current;
    if (!p || !p.householdId || !p.keys || !m.fromPub || !m.seals?.[p.deviceId]) return null;
    const hit = cache.current.get(m.id);
    if (hit) return hit;
    const head = { id: m.id, thread: m.thread, from: m.from, fromDevice: m.fromDevice, fromPub: m.fromPub };
    let out: DirectPayload | null = null;
    try {
      const tr = trustState(state());
      if (trustedMessageSender(tr.members, tr.revokes, head)) out = openSealed(p.householdId, { deviceId: p.deviceId, privateKey: p.keys.privateKey }, head, m.seals);
    } catch { out = null; }
    // 只快取解得開的（成員資料還沒同步到時，下次再試）
    if (out) cache.current.set(m.id, out);
    return out;
  }, [profileRef, state]);

  return { sealDirect, openDirect };
}
