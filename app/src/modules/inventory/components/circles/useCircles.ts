import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadCircleCache, loadCircles, onCirclesChange, syncAllCircles, type ChannelEnv, type CircleCache, type CircleState } from '../../circles';
import { getDriveToken } from '../../../../data/gdriveAuth';
import { useSession } from '../../../../data/session';
import { random } from '../../../../data/syncManager';

/** #95 目前家庭的親友圈（加密區）與圈快取；變動時自動重讀 */
export function useCircles() {
  const { household, secret, sync, relaySigner } = useSession();
  const [circles, setCircles] = useState<CircleState[]>([]);
  const [cache, setCache] = useState<CircleCache>({});
  const [loaded, setLoaded] = useState(false);
  const hid = household?.id ?? null;
  const syncRef = useRef(sync);
  syncRef.current = sync;
  const reload = useCallback(async () => {
    const [all, c] = await Promise.all([loadCircles(), loadCircleCache()]);
    setCircles(all.circles.filter((x) => x.householdId === hid));
    setCache(c);
    setLoaded(true);
  }, [hid]);
  useEffect(() => { void reload(); return onCirclesChange(() => { void reload(); }); }, [reload]);
  const env: ChannelEnv | null = useMemo(() => (hid ? { householdId: hid, sync: secret?.sync ?? null, random, sign: relaySigner, driveToken: secret?.sync?.kind === 'gdrive' ? getDriveToken : undefined } : null), [hid, secret?.sync, relaySigner]);
  const refresh = useCallback(async () => {
    if (!env) return;
    await syncAllCircles(() => syncRef.current, env);
  }, [env]);
  return { circles, cache, loaded, env, refresh, reload, getState: () => syncRef.current };
}
