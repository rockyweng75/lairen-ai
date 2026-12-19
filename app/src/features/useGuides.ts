import { aiTaskState, type AiTaskState, type GuideStatusInput, type ModuleKey } from '@home/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ACCESS_KEY, deviceModelEnabled, type AccessChoices } from '../data/access';
import { onKeyShareChange, onOwnKeyChange, loadKeyShare, mySharedServices, type KeyShareLocal } from '../data/keyShare';
import { loadEffectiveLifeKeys } from '../modules/life/data';
import { type LockKey } from '../data/moduleLock';
import { loadOnline, loadSharedOnline, onlineReady } from '../data/onlineModel';
import { persist } from '../data/persist';
import { useSession } from '../data/session';
import { getRow, liveRows } from '../data/sync';
import { useCircles } from '../modules/inventory/components/circles/useCircles';
import { useMemberName } from './keyShare/useKeyShare';
import { useModuleVisible } from './ModuleLock';
import { useLocalAi } from './useLocalAi';

/**
 * issue 144 教學的設定狀態：只讀「有沒有設定」，不把金鑰內容交給畫面。
 * 金鑰讀取都在這裡完成，回傳給畫面的只有布林值與分享者名稱。
 */
interface KeyFlags {
  ownOnline: GuideStatusInput['ownOnline'];
  sharedOnline: { provider: NonNullable<GuideStatusInput['ownOnline']>; by: string } | null;
  ownLife: GuideStatusInput['ownLife'];
  lifeSharedBy: Partial<Record<'cwa' | 'tdx' | 'openMeteo', string>>;
  waiting: GuideStatusInput['waiting'];
}

export async function loadKeyFlags(): Promise<KeyFlags> {
  const [own, shared, life, ks] = await Promise.all([
    loadOnline().catch(() => null),
    loadSharedOnline().catch(() => null),
    loadEffectiveLifeKeys().catch(() => null),
    loadKeyShare().catch(() => null as KeyShareLocal | null),
  ]);
  const waiting: KeyFlags['waiting'] = {};
  if (ks && !ks.optOut) for (const w of ks.waiting) if (w.service !== 'unlock' && !waiting[w.service]) waiting[w.service] = w.owner;
  return {
    ownOnline: onlineReady(own) ? own.provider : null,
    sharedOnline: shared ? { provider: shared.provider, by: shared.sharedBy } : null,
    ownLife: { cwa: !!life?.own.cwa, tdx: !!(life?.own.tdx?.clientId && life.own.tdx.clientSecret), openMeteo: !!life?.own.openMeteo },
    lifeSharedBy: life?.sharedBy ?? {},
    waiting,
  };
}

function useKeyFlags(): KeyFlags | null {
  const [flags, setFlags] = useState<KeyFlags | null>(null);
  const load = useCallback(() => { void loadKeyFlags().then(setFlags).catch(() => setFlags(null)); }, []);
  useEffect(() => {
    load();
    const a = onOwnKeyChange(load);
    const b = onKeyShareChange(load);
    return () => { a(); b(); };
  }, [load]);
  return flags;
}

/** 分享者 id → 顯示名稱 */
function named<T extends Record<string, string | undefined>>(m: T, name: (id: string) => string): T {
  return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v ? name(v) : v])) as T;
}

export function useGuideStatus(): GuideStatusInput | null {
  const { sync, secret, me, deviceId } = useSession();
  const flags = useKeyFlags();
  const name = useMemberName();
  const visible = useModuleVisible();
  const { circles } = useCircles();
  return useMemo(() => {
    if (!flags) return null;
    const member = me ? getRow<{ eInvoiceCarrier?: string | null }>(sync, 'member', me.id) : undefined;
    return {
      ownOnline: flags.ownOnline,
      sharedOnline: flags.sharedOnline ? { ...flags.sharedOnline, by: name(flags.sharedOnline.by) } : null,
      ownLife: flags.ownLife,
      lifeSharedBy: named(flags.lifeSharedBy, name),
      waiting: named(flags.waiting, name),
      sync: secret?.sync?.kind === 'relay' || secret?.sync?.kind === 'gdrive' ? secret.sync.kind : null,
      carrier: !!member?.eInvoiceCarrier,
      members: liveRows(sync, 'member').length,
      sharing: mySharedServices(sync, deviceId).length,
      circles: circles.length,
      locked: (m: ModuleKey) => !visible(m as LockKey),
    };
  }, [flags, name, sync, secret, me, deviceId, circles.length, visible]);
}

/** 首頁「設定 AI 助手」任務：在這台判斷，不寫進同步的 onboarding 紀錄；載入中為 null */
export function useAiTask(): AiTaskState | null {
  const flags = useKeyFlags();
  const name = useMemberName();
  const ai = useLocalAi();
  const [access, setAccess] = useState<Partial<AccessChoices> | null | undefined>(undefined);
  useEffect(() => { void persist.read<AccessChoices>(ACCESS_KEY).then((v) => setAccess(v ?? null)).catch(() => setAccess(null)); }, []);
  if (!flags || access === undefined) return null;
  return aiTaskState({
    ownOnline: !!flags.ownOnline,
    sharedOnline: !!flags.sharedOnline,
    waitingBy: flags.waiting.ai ? name(flags.waiting.ai) : null,
    localAvailable: ai.status === 'available' && deviceModelEnabled(access),
  });
}
