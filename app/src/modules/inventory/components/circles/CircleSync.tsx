import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { loadCircles, syncAllCircles } from '../../circles';
import { getDriveToken } from '../../../../data/gdriveAuth';
import { useSession } from '../../../../data/session';
import { random } from '../../../../data/syncManager';

/**
 * #95 親友圈背景同步：有加入親友圈時，每分鐘、回到前景、自家資料變動（標記、借出）後讀取各家內容並發布自家內容。
 * 沒有親友圈時什麼都不做（不發任何請求）。
 */
export function CircleSync() {
  const { status, household, secret, sync, relaySigner } = useSession();
  const syncRef = useRef(sync);
  syncRef.current = sync;
  const hid = household?.id ?? null;
  const cfg = secret?.sync ?? null;
  const run = useRef<() => void>(() => {});
  run.current = () => {
    if (status !== 'ready' || !hid) return;
    void loadCircles().then((all) => {
      if (!all.circles.some((c) => c.householdId === hid)) return;
      return syncAllCircles(() => syncRef.current, { householdId: hid, sync: cfg, random, sign: relaySigner, driveToken: cfg?.kind === 'gdrive' ? getDriveToken : undefined });
    }).catch(() => null);
  };
  useEffect(() => {
    run.current();
    const timer = setInterval(() => run.current(), 60_000);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') run.current(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, [status, hid, cfg]);
  // 自家的標記與借出紀錄有變：稍後發布
  // （本機資料是就地更新，用內容當依據）
  const sig = JSON.stringify([sync.entities.circleListing ?? {}, sync.entities.circleLoan ?? {}]);
  useEffect(() => {
    const t = setTimeout(() => run.current(), 1500);
    return () => clearTimeout(t);
  }, [sig]);
  return null;
}
