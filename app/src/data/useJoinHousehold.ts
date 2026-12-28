// 加入家庭：邀請碼、加入我的另一台裝置、從備份還原；以及加密匯出備份（由 SessionProvider 使用）
import {
  applyOp, decodeInvite, decryptBackup, emptyMaterialized, encryptBackup, HlcClock, INVITE_LONG_TTL_MS, inviteFreshness, materialize, pairingProof,
  type BackupPart, type DeviceClaim, type HouseholdBackup, type InvitePayload, type RelaySigner,
} from '@home/shared';
import * as Crypto from 'expo-crypto';
import { useCallback } from 'react';
import { applyBackupExtras, buildBackup, collectBackupExtras, restorePlan } from './householdBackup';
import type { Profile } from './localStore';
import { mutations, type Mutation } from './mutations';
import { opStore } from './opstore';
import { persist } from './persist';
import { ensureRelayDevice, relaySignForSync } from './relayAuth';
import { relayConfig, snapshotBase, type SessionCore } from './sessionCore';
import { getRow, liveRows } from './sync';
import { random, runSync, snapshotKey, type HouseholdSecret } from './syncManager';

export function useJoinHousehold({ mat, clock, profileRef, secretRef, writeChain, state, commit, saveProfile, saveSecret, setStatus }: SessionCore, photoHashes: () => string[]) {
  const joinCore = useCallback(async (inv: InvitePayload, displayName: string, restore?: HouseholdBackup) => {
    if (!inv.sync) throw new Error(restore ? '這個備份沒有同步設定，無法從家人那邊取回資料' : '這個家庭還沒有設定同步方式，請家人先設定');
    if (!displayName.trim() && !(inv.member && inv.pair) && !restore) throw new Error('請輸入你的稱呼');
    // #57：邀請碼 15 分鐘有效（舊版 App 產生的沒有期限，先接受）
    // 沒有 exp 的舊版邀請（legacy）1.0 前先接受；TODO(1.0)：1.0 起拒收（見 @home/shared inviteFreshness）
    if (!restore && inviteFreshness(inv.exp, Date.now(), inv.long ? INVITE_LONG_TTL_MS : undefined) === 'expired') throw new Error('這組邀請碼已過期，請家人重新產生');
    const hid = inv.householdId;
    const p0 = profileRef.current!;
    // 從備份還原：沿用原本裝置自己的個人帳金鑰作為解密備援（這台是新安裝，自己的金鑰還沒用過）
    const p: Profile = restore?.ownPersonalKey ? { ...p0, personalKey: restore.ownPersonalKey } : p0;
    // 「加入我的另一台裝置」：沿用 QR 上的成員（稱呼不用重填）
    const asDevice = !!(inv.member && inv.pair);
    const next: Profile = { ...p, householdId: hid, memberId: asDevice || restore ? inv.member! : Crypto.randomUUID() };
    // 先拉取家裡現有資料，確認邀請碼可用
    const epoch = inv.epoch ?? 1;
    const base: HouseholdSecret = { key: inv.key, epoch, keys: { ...(inv.keys ?? {}), [epoch]: inv.key }, sync: inv.sync };
    const sec: HouseholdSecret = restore ? restorePlan(restore).secret : base;
    // #59 自架中繼：先登記這台的簽章公鑰；家庭只接受簽章時要等家人核准
    let joinSign: RelaySigner | null = null;
    if (sec.sync?.kind === 'relay') {
      const cfg = relayConfig(sec.sync, hid);
      joinSign = await relaySignForSync(cfg, p.deviceId);
      if (joinSign && (await ensureRelayDevice(cfg, joinSign)) === 'pending') {
        throw new Error('家裡的伺服器只接受已核准的裝置。已送出這台的加入要求，請家人到「安全性 → 同步簽章」核准後，再按一次加入。');
      }
    }
    await persist.write(snapshotKey(hid), null);
    mat.current = emptyMaterialized();
    clock.current = new HlcClock(p.deviceId);
    const result = await runSync({
      hid, secret: sec, device: p.deviceId, sign: joinSign,
      localOps: () => opStore.load(hid),
      receive: async (ops) => {
        const known = new Set((await opStore.load(hid)).map((o) => o.id));
        const fresh = ops.filter((o) => !known.has(o.id));
        for (const o of fresh) {
          applyOp(mat.current, o);
          clock.current?.receive(o.hlc);
        }
        await opStore.append(hid, fresh);
        return fresh.length;
      },
      photoHashes,
      materialized: () => mat.current,
      loadSnapshot: async (snap) => {
        mat.current = materialize(await opStore.load(hid), snapshotBase(snap));
        if (mat.current.maxHlc) clock.current?.receive(mat.current.maxHlc);
      },
    });
    if (!result.pulled && !result.snapshotLoaded) throw new Error(inv.sync.kind === 'gdrive' ? '資料夾裡沒有家庭資料，請確認家人已把資料夾分享給這個 Google 帳號' : '沒有收到家庭資料，請確認同步伺服器是否開著');
    // #57：一次性——同一組邀請已經有人用來加入
    if (!restore && !asDevice && inv.nonce && liveRows<{ inviteNonce?: string }>(state(), 'member').some((m) => m.inviteNonce === inv.nonce)) {
      mat.current = emptyMaterialized();
      throw new Error('這組邀請碼已經使用過了，請家人重新產生');
    }

    const publicKey = p.keys!.publicKey;
    /** 資料已拉下來：存好身分與祕密，再寫入「這台加入了」的紀錄 */
    const enter = async (joined: () => Mutation, beforeCommit?: () => Promise<unknown>) => {
      await saveProfile(next);
      await saveSecret(hid, sec);
      await beforeCommit?.();
      commit(joined(), hid);
      await writeChain.current;
      setStatus('ready');
    };
    if (!restore && !asDevice) return enter(() => mutations.joinMember(next.memberId, displayName, { [p.deviceId]: publicKey }, inv.nonce));

    // 沿用既有成員：把這台裝置的公鑰加進去
    const meRow = getRow<{ devices?: Record<string, string> }>(state(), 'member', next.memberId);
    if (!meRow) throw new Error(restore ? '家裡找不到備份裡的成員，可能已被移除；請請家人重新邀請' : '家裡找不到這位成員，請在原本的裝置重新產生 QR Code');
    const publish = () => mutations.publishDevice(next.memberId, { ...(meRow.devices ?? {}), [p.deviceId]: publicKey });
    // 個人帳金鑰已從備份取得，之後自動寫持有證明
    // issue 112：備份 v2 勾選的自備金鑰與親友圈寫回加密區；需要重新設定的項目存成一次性提示
    if (restore) return enter(publish, () => applyBackupExtras(restore).catch(() => undefined));
    // 登記這台裝置：公鑰＋配對碼證明（配對碼本身不寫進紀錄），原本的裝置驗證後才轉交個人帳金鑰
    const device = { member: next.memberId, deviceId: p.deviceId, publicKey };
    const claim: DeviceClaim = { ...device, proof: pairingProof(inv.pair!, { householdId: hid, ...device }) };
    return enter(() => ({ label: '加入我的另一台裝置', ops: [...publish().ops, ...mutations.deviceClaim(claim).ops] }));
  }, [mat, clock, profileRef, writeChain, state, commit, saveProfile, saveSecret, setStatus, photoHashes]);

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
    const hh = getRow<{ name: string }>(state(), 'household', p.householdId);
    const extras = parts.length ? await collectBackupExtras() : {};
    return encryptBackup(buildBackup(p, sec, hh?.name ?? '', new Date(), { parts, extras }), passphrase, { random });
  }, [profileRef, secretRef, state]);

  return { joinWithInvite, restoreFromBackup, exportBackup };
}
