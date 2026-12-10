import { ONLINE_PROVIDERS, type OnlineConfig } from '@home/shared';
import { useEffect, useState } from 'react';
import { ACCESS_KEY, deviceModelEnabled, type AccessChoices } from '../data/access';
import type { EngineMode } from '../data/assistant';
import { onKeyShareChange } from '../data/keyShare';
import { callOnline, DEFAULT_ONLINE, loadOnline, loadSharedOnline, onlineReady, type OnlineSettings } from '../data/onlineModel';
import { collectOnlineForbidden, guardOnlineCall } from '../data/onlineScope';
import { persist } from '../data/persist';
import { useSession } from '../data/session';
import { useLocalAi } from './useLocalAi';

export type TextEngine = 'local' | 'online';

/**
 * 小工具用的文字模型（#65）：裝置端 Gemini Nano 優先，否則使用者自選的線上模型（自己的或家人分享的金鑰）；
 * 助手設成「只用內建規則」時不提供。送出前一律經 guardOnlineCall 過濾（data-model §8）。
 * 呼叫端只送該功能需要的最少內容（菜名、食材名稱）。
 */
export function useTextModel() {
  const { sync, me, household, openPrivate } = useSession();
  const ai = useLocalAi();
  const [online, setOnline] = useState<OnlineSettings>(DEFAULT_ONLINE);
  const [shared, setShared] = useState<OnlineSettings | null>(null);
  const [access, setAccess] = useState<Partial<AccessChoices> | null>(null);
  const [mode, setMode] = useState<EngineMode>('auto');
  useEffect(() => {
    void loadOnline().then(setOnline);
    void persist.read<AccessChoices>(ACCESS_KEY).then(setAccess).catch(() => 0);
    void persist.read<EngineMode>('assistant.mode').then((m) => m && setMode(m)).catch(() => 0);
    const load = () => void loadSharedOnline().then(setShared).catch(() => setShared(null));
    load();
    return onKeyShareChange(load);
  }, []);
  const eff = onlineReady(online) ? online : shared && onlineReady(shared) ? shared : null;
  const localOk = deviceModelEnabled(access) && ai.status === 'available' && !!ai.engine;
  const available = mode !== 'rules' && (localOk || !!eff);
  const label = localOk ? '手機上的 AI' : eff ? ONLINE_PROVIDERS[eff.provider].name : null;

  const ask = async (system: string, text: string): Promise<{ text: string; engine: TextEngine }> => {
    if (mode === 'rules') throw new Error('助手設定為只用內建規則');
    if (localOk) {
      const r = await ai.engine!.generate(system, text);
      if (!r.error && r.text.trim()) return { text: r.text, engine: 'local' };
      if (!eff) throw new Error(r.error ?? '手機上的 AI 沒有回應');
    }
    if (!eff) throw new Error('還沒有設定 AI');
    const call = guardOnlineCall((c: OnlineConfig, r) => callOnline({ ...c, boundHost: eff.boundHost }, r), () => collectOnlineForbidden(sync, household?.id ?? null, { id: me?.id ?? null, open: openPrivate }));
    return { text: await call(eff, { system, text, json: true, maxTokens: 800 }), engine: 'online' };
  };
  return { available, label, ask };
}
