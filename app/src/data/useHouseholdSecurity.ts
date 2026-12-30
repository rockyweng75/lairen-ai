// #59 家庭規則（硬體證明、信任的自架環境）在這台的狀態與自動調整（由 SessionProvider 使用）
import { attestationExclusions, basicLevelAllowed, selfHostEligible, trustedSelfHostActive } from '@home/shared';
import { type MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { attestationRevocations, householdDeviceTrust, householdRuleOf, readSelfHostMark, writeSelfHostMark } from './householdRules';
import { mutations } from './mutations';
import { readLevel, setSecurityLevel } from './secrets';
import type { SessionCore, SessionView } from './sessionCore';
import type { Session } from './sessionTypes';
import type { SyncState } from './sync';

export interface DeviceExclusions {
  /** 這台把同步目的地標記為自架 */
  selfHostMark: boolean;
  setSelfHostMark: (on: boolean) => void;
  /** 同 selfHostMark，非同步流程中讀最新值用 */
  selfHostMarkRef: MutableRefObject<boolean>;
  /** Google 撤銷清單（規則開啟時才查） */
  revokedRef: MutableRefObject<Set<string> | undefined>;
  /** 換金鑰時排除的裝置（規則開啟、未驗證、沒有人標記仍然信任；信任的自架環境生效時不排除） */
  exclusionsNow: (s: SyncState, hid: string) => string[];
}

/** 判斷哪些裝置不給金鑰：換金鑰與轉交個人帳金鑰也要用，所以和下面的規則設定分開、先建立 */
export function useDeviceExclusions({ secretRef }: SessionCore): DeviceExclusions {
  const [selfHostMark, setSelfHostMark] = useState(false);
  const selfHostMarkRef = useRef(false);
  selfHostMarkRef.current = selfHostMark;
  const revokedRef = useRef<Set<string> | undefined>(undefined);
  const exclusionsNow = useCallback((s: SyncState, hid: string) => {
    const rule = householdRuleOf(s);
    if (!rule.requireAttestation) return [];
    return attestationExclusions(householdDeviceTrust(s, hid, revokedRef.current), rule, trustedSelfHostActive(rule, secretRef.current?.sync, selfHostMarkRef.current));
  }, [secretRef]);
  return { selfHostMark, setSelfHostMark, selfHostMarkRef, revokedRef, exclusionsNow };
}

export function useHouseholdSecurity({ profileRef, secretRef, state, commit }: SessionCore, { status, version, profile, secret }: SessionView, { selfHostMark, setSelfHostMark, selfHostMarkRef, revokedRef }: DeviceExclusions): Session['householdSecurity'] {
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    const hid = profile?.householdId;
    if (!hid) { setSelfHostMark(false); return; }
    void readSelfHostMark(hid).then(setSelfHostMark);
  }, [profile?.householdId, setSelfHostMark]);

  // 規則開啟時（有網路）查 Google 撤銷清單，快取 24 小時
  const ruleOn = status === 'ready' && householdRuleOf(state()).requireAttestation;
  useEffect(() => {
    if (!ruleOn) return;
    void attestationRevocations().then((r) => { revokedRef.current = r; }).catch(() => undefined);
  }, [ruleOn, revokedRef]);

  // 網址改成公網：自動關閉信任的自架環境、基本等級回到標準（並重新加密本機資料）
  useEffect(() => {
    const p = profileRef.current;
    const sync = secret?.sync;
    if (status !== 'ready' || !p?.householdId || !sync) return;
    const s = state();
    if (!selfHostEligible(sync, selfHostMark) && householdRuleOf(s).trustedSelfHost) {
      const m = mutations.setHouseholdRule(s, { trustedSelfHost: false }, p.memberId, { selfHost: false, reason: '同步網址不是私有網段，自動關閉「信任的自架環境」' });
      if (typeof m !== 'string') commit(m);
      setNotice('同步網址不是家裡的私有網段，已自動關閉「信任的自架環境」，並通知全家。');
    }
    if (!basicLevelAllowed(sync, selfHostMark)) {
      void readLevel().then(async (lv) => {
        if (lv !== 'basic') return;
        await setSecurityLevel('standard', { sync: sync.kind, selfHost: false });
        setNotice('同步網址不是家裡的私有網段，這台已自動回到「標準」並重新加密本機資料。');
      }).catch(() => undefined);
    }
  }, [status, version, secret?.sync, selfHostMark, profileRef, state, commit]);

  return useMemo<Session['householdSecurity']>(() => {
    const rule = householdRuleOf(state());
    const selfHost = selfHostEligible(secret?.sync, selfHostMark);
    return {
      rule, selfHost, marked: selfHostMark, trustedActive: rule.trustedSelfHost && selfHost,
      setMarked: async (on) => {
        const hid = profileRef.current?.householdId;
        if (!hid) return;
        await writeSelfHostMark(hid, on);
        setSelfHostMark(on);
      },
      setRule: (patch) => {
        const m = mutations.setHouseholdRule(state(), patch, profileRef.current?.memberId ?? null, { selfHost: selfHostEligible(secretRef.current?.sync, selfHostMarkRef.current) });
        if (typeof m === 'string') return m;
        commit(m);
        return null;
      },
      trust: async () => {
        const hid = profileRef.current?.householdId;
        if (!hid) return [];
        if (rule.requireAttestation) revokedRef.current = await attestationRevocations().catch(() => revokedRef.current);
        return householdDeviceTrust(state(), hid, revokedRef.current);
      },
      notice,
      clearNotice: () => setNotice(null),
    };
    // version 觸發重新計算（本機資料為就地更新）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, secret?.sync, selfHostMark, notice, commit]);
}
