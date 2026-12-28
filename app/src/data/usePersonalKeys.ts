// 裝置公鑰與個人帳金鑰：發布公鑰、本人裝置之間轉交與輪換、加解密只有本人看得到的資料（由 SessionProvider 使用）
import {
  openJson, personalP256Ephemerals, planPersonalKeyGrants, possessionProof, precomputeP256, receivePersonalKey, receiveRotatedKeys, sealJson,
  type DeviceClaim, type PersonalKeyGrant, type PersonalKeyProof,
} from '@home/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { isRevoked } from './devices';
import { hardwareAgree } from './householdRotation';
import { loadIdentitySigner } from './identity';
import { mutations } from './mutations';
import type { SessionCore, SessionView } from './sessionCore';
import { getRow, liveRows, type SyncState } from './sync';
import { personalKeysToTry, personalRing, random, withRing } from './syncManager';

const PLATFORM_NAME: Record<string, string> = { android: 'Android', ios: 'iPhone', web: '網頁版' };

export function usePersonalKeys({ profileRef, secretRef, state, commit, saveSecret }: SessionCore, { status, version, secret }: SessionView, exclusionsNow: (s: SyncState, hid: string) => string[]) {
  // 發布這台裝置的公鑰到成員資料（舊資料或新裝置）
  useEffect(() => {
    const p = profileRef.current;
    if (status !== 'ready' || !p?.keys) return;
    const s = state();
    // 被移除的裝置不再把自己登記回去
    if (isRevoked(s, p.deviceId)) return;
    const me = getRow<{ devices?: Record<string, string> }>(s, 'member', p.memberId);
    if (me && me.devices?.[p.deviceId] !== p.keys.publicKey) commit(mutations.publishDevice(p.memberId, { ...(me.devices ?? {}), [p.deviceId]: p.keys.publicKey }));
  }, [status, version, profileRef, state, commit]);

  /** 這台裝置目前用的個人帳金鑰：最新版本（轉交或輪換來的，與本人其他裝置共用），否則用這台自己的 */
  const personalKeyNow = useCallback(() => {
    const ring = personalRing(secretRef.current, profileRef.current?.personalKey);
    return ring.keys[ring.version] ?? null;
  }, [profileRef, secretRef]);

  // #59 個人帳金鑰 p256 封裝：安全晶片的 ECDH 是非同步的，先算好放快取，再觸發下面的轉交處理
  const p256Ref = useRef<{ agree?: string; shared: Record<string, Uint8Array> }>({ shared: {} });
  const [p256Tick, setP256Tick] = useState(0);
  useEffect(() => {
    const p = profileRef.current;
    if (status !== 'ready' || !p?.householdId) return;
    const need = personalP256Ephemerals(liveRows<PersonalKeyGrant & { id: string }>(state(), 'personalKeyGrant'), p.deviceId).filter((e) => !p256Ref.current.shared[e]);
    void loadIdentitySigner().then(async (signer) => {
      if (!signer?.hw) return;
      const fresh = need.length ? await precomputeP256(need, signer) : {};
      const changed = p256Ref.current.agree !== signer.agree || Object.keys(fresh).length > 0;
      p256Ref.current = { agree: signer.agree, shared: { ...p256Ref.current.shared, ...fresh } };
      if (changed) setP256Tick((t) => t + 1);
    }).catch(() => undefined);
  }, [status, version, profileRef, state]);

  // 個人帳金鑰轉交：收下給這台的封裝（配對轉交與輪換的新版）；有待用配對碼時，為通過驗證的本人新裝置封裝；
  // 發布「持有目前版本」的證明（輪換時只封裝給有證明的本人裝置）。被移除的裝置都不做。
  useEffect(() => {
    const p = profileRef.current;
    const sec = secretRef.current;
    if (status !== 'ready' || !p?.householdId || !p.keys || !sec) return;
    const s = state();
    if (isRevoked(s, p.deviceId)) return;
    const hid = p.householdId;
    const grants = liveRows<PersonalKeyGrant & { id: string }>(s, 'personalKeyGrant');
    const device = { householdId: hid, member: p.memberId, deviceId: p.deviceId };
    const receive = { ...device, privateKey: p.keys.privateKey, grants, agree: p256Ref.current.agree, p256: p256Ref.current.shared };
    if (!sec.personalKey) {
      const got = receivePersonalKey(receive);
      if (got) { void saveSecret(hid, { ...sec, personalKey: got }); return; }
    }
    const ring = personalRing(sec, p.personalKey);
    const next = receiveRotatedKeys({ ...receive, ring });
    if (next !== ring) { void saveSecret(hid, withRing(sec, next)); return; }
    const cur = ring.keys[ring.version];
    if (cur) {
      const { publicKey } = p.keys;
      const proof = getRow<PersonalKeyProof>(s, 'personalKeyProof', `${p.memberId}:${p.deviceId}`);
      if (!proof || proof.version !== ring.version || proof.publicKey !== publicKey) {
        commit(mutations.personalKeyProof({ member: p.memberId, deviceId: p.deviceId, publicKey, version: ring.version, proof: possessionProof(cur, { ...device, publicKey, version: ring.version }), name: PLATFORM_NAME[Platform.OS] ?? '裝置' }));
      }
    }
    const now = Date.now();
    const pairing = sec.pairing ?? [];
    const tokens = pairing.filter((x) => Date.parse(x.expiresAt) > now);
    const key = personalKeyNow();
    if (!tokens.length || !key) {
      if (pairing.length !== tokens.length) void saveSecret(hid, { ...sec, pairing: tokens });
      return;
    }
    // #59 家庭規則：未通過硬體證明的新裝置不轉交個人帳金鑰（有人標記仍然信任除外）
    const excluded = new Set(exclusionsNow(s, hid));
    const claims = liveRows<DeviceClaim & { id: string }>(s, 'deviceClaim').filter((c) => !excluded.has(c.deviceId));
    const plan = planPersonalKeyGrants({ householdId: hid, member: p.memberId, myDeviceId: p.deviceId, personalKey: key, claims, grants, tokens, now, agree: hardwareAgree(s, hid), random });
    if (plan.grants.length) commit(mutations.personalKeyGrants(plan.grants));
    if (plan.used.length || tokens.length !== pairing.length) void saveSecret(hid, { ...sec, pairing: tokens.filter((x) => !plan.used.includes(x.token)) });
  }, [status, version, secret, p256Tick, profileRef, secretRef, state, commit, saveSecret, personalKeyNow, exclusionsNow]);

  const sealOwn = useCallback((value: unknown) => sealJson(personalKeyNow()!, value, random), [personalKeyNow]);

  /** 新版到舊版（移除裝置後的新資料用新版，舊資料用舊版）；這台自己的金鑰作為備援（收到轉交前在這台記的個人帳） */
  const openOwn = useCallback(<T,>(sealed: string): T | null => {
    for (const k of personalKeysToTry(secretRef.current, profileRef.current?.personalKey)) {
      if (!k) continue;
      try {
        return openJson<T>(k, sealed);
      } catch {
        /* 換下一把 */
      }
    }
    return null;
  }, [profileRef, secretRef]);

  return { sealOwn, openOwn };
}
