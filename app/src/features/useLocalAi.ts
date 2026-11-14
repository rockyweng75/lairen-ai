import { useCallback, useEffect, useState } from 'react';
import { localAi, type LocalAiStatus } from '../../modules/expo-local-ai/src';
import type { LocalModel } from '../data/assistant';

export const STATUS_LABEL: Record<LocalAiStatus, string> = {
  available: '可使用',
  downloadable: '可下載，尚未下載',
  downloading: '下載中',
  unavailable: '這支手機不支援',
  error: '檢查失敗',
  missing: '這個版本沒有本機模型',
};

/** 裝置端 Gemini Nano 狀態、下載進度與推論介面 */
export function useLocalAi() {
  const [status, setStatus] = useState<LocalAiStatus>(localAi.present ? 'unavailable' : 'missing');
  const [model, setModel] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ total: number; done: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const r = await localAi.getStatus().catch((e: Error) => ({ status: 'error' as const, model: null, error: e.message }));
    setStatus(r.status);
    setModel(r.model);
    setError(r.error ?? null);
    return r.status;
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const download = useCallback(async () => {
    setError(null);
    setStatus('downloading');
    const ok = await localAi.download((e) => {
      if (e.type === 'started') setProgress({ total: e.total, done: 0 });
      else if (e.type === 'progress') setProgress((p) => ({ total: p?.total ?? 0, done: e.downloaded }));
      else if (e.type === 'failed') setError(e.message);
    });
    setProgress(null);
    const s = await refresh();
    if (ok && s === 'available') void localAi.warmup().catch(() => 0);
    return ok;
  }, [refresh]);

  const engine: LocalModel | null = localAi.present
    ? { available: async () => (await localAi.getStatus()).status === 'available', generate: (system, input) => localAi.generate(system, input) }
    : null;

  return { status, model, progress, error, refresh, download, engine };
}
