// 設定同步方式：家裡自架的中繼、Google 雲端硬碟、停用（由 SessionProvider 使用）
import { APP_NAME, checkUrlPolicy, gdriveClient, prepareDriveFolder, registerHousehold, setRelayAlternates, toBase64Url } from '@home/shared';
import { useCallback, useEffect } from 'react';
import { getDriveToken } from './gdriveAuth';
import { relayAltOf } from './relayAlt';
import { ensureRelayDevice, relaySignForSync, relaySupportsProof, setSignedOnly } from './relayAuth';
import { relayConfig, type SessionCore, type SessionView } from './sessionCore';
import { liveRows } from './sync';
import { random } from './syncManager';

export function useSyncSettings({ profileRef, secretRef, state, saveSecret }: SessionCore, { secret }: SessionView) {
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
    // issue 253 新版中繼只收權杖雜湊（權杖本身不經網路）
    const proof = await relaySupportsProof(clean);
    await registerHousehold(clean, p.householdId, token, adminSecret?.trim() || undefined, fetch, opts?.pair, proof);
    setRelayAlternates(clean, alt);
    await saveSecret(p.householdId, { ...sec, sync: { kind: 'relay', url: clean, token, ...(alt ? { alt } : {}) } });
    // issue 253 決定 C：第一台裝置登記完成就開啟「只接受簽章」（之後新裝置要家人核准）；失敗不影響設定，可在「安全性」再開
    if (proof) {
      const cfg = relayConfig({ url: clean, token }, p.householdId);
      try {
        const sign = await relaySignForSync(cfg, p.deviceId);
        if (sign && (await ensureRelayDevice(cfg, sign)) === 'registered') await setSignedOnly(cfg, p.deviceId, true);
      } catch {
        /* 連線中斷：保持未開啟 */
      }
    }
  }, [profileRef, secretRef, saveSecret]);

  const setRelayAlt = useCallback(async (altIn: string) => {
    const p = profileRef.current;
    const sec = secretRef.current;
    if (!p?.householdId || sec?.sync?.kind !== 'relay') return;
    const alt = relayAltOf(altIn);
    const { alt: _old, ...rest } = sec.sync;
    setRelayAlternates(rest.url, alt);
    await saveSecret(p.householdId, { ...sec, sync: { ...rest, ...(alt ? { alt } : {}) } });
  }, [profileRef, secretRef, saveSecret]);

  // issue 105 區網／外網兩組位址：同步、照片、即時通知連不上時自動改用另一個
  useEffect(() => {
    const sy = secret?.sync;
    if (sy?.kind === 'relay') setRelayAlternates(sy.url, sy.alt);
  }, [secret?.sync]);

  const configureDrive = useCallback(async (folderId: string | null) => {
    const p = profileRef.current;
    const sec = secretRef.current;
    if (!p?.householdId || !sec) throw new Error('尚未建立家庭');
    const hname = liveRows<{ name: string }>(state(), 'household')[0]?.name ?? '家';
    const id = folderId ?? (await gdriveClient({ getToken: getDriveToken }).createFolder(`${APP_NAME}-${hname}`));
    const r = await prepareDriveFolder({ folderId: id, householdId: p.householdId, getToken: getDriveToken });
    await saveSecret(p.householdId, { ...sec, sync: { kind: 'gdrive', folderId: id } });
    return { name: r.name };
  }, [profileRef, secretRef, state, saveSecret]);

  const disableSync = useCallback(async () => {
    const p = profileRef.current;
    const sec = secretRef.current;
    if (!p?.householdId || !sec) return;
    await saveSecret(p.householdId, { ...sec, sync: null });
  }, [profileRef, secretRef, saveSecret]);

  return { configureRelay, setRelayAlt, configureDrive, disableSync };
}
