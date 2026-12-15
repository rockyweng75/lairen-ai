import { DEFAULT_APP_FN_SETTINGS, type AppFnSettings } from '@home/shared';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { drainAppFnInbox, loadAppFnSettings, mergeAppFnLog, onAppFnSettings, writeAppFnSnapshot } from '../data/appFunctions';
import { readModuleLock } from '../data/secrets';
import { useSession } from '../data/session';
import { appFnBridge } from './appFunctions/bridge';
import { useLairen } from './Lairen';

/**
 * issue 111：讓手機 AI 使用來人（背景同步）。
 * 資料或設定變動 3 秒後重寫快照（上鎖的模組不放；關閉時寫空快照）；
 * 回到前景時併入存取紀錄、取出收件匣，重新驗證後在「來人」面板顯示確認卡。
 * 這台裝置不支援（網頁、iOS、還沒接上原生殼）時不做事。
 */
export function PhoneAiSync() {
  const { sync, me } = useSession();
  const { open } = useLairen();
  const [settings, setSettings] = useState<AppFnSettings>(DEFAULT_APP_FN_SETTINGS);
  const syncRef = useRef(sync);
  syncRef.current = sync;
  useEffect(() => {
    if (!appFnBridge.supported) return;
    void loadAppFnSettings().then(setSettings);
    return onAppFnSettings(setSettings);
  }, []);
  useEffect(() => {
    if (!appFnBridge.supported) return;
    const id = setTimeout(() => {
      void readModuleLock().catch(() => null).then((lock) => writeAppFnSnapshot(sync, { me: me?.id ?? null, locked: lock?.modules ?? [], settings })).catch(() => undefined);
    }, 3000);
    return () => clearTimeout(id);
  }, [sync, me, settings]);
  useEffect(() => {
    if (!appFnBridge.supported) return;
    const check = async () => {
      await mergeAppFnLog(settings);
      const lock = await readModuleLock().catch(() => null);
      const r = await drainAppFnInbox(syncRef.current, { locked: lock?.modules ?? [], settings });
      if (r.links.length) open({ phoneAi: r.links });
    };
    void check().catch(() => undefined);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void check().catch(() => undefined); });
    return () => sub.remove();
  }, [settings, open]);
  return null;
}
