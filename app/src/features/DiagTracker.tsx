import { sanitizeRoute } from '@home/shared';
import Constants from 'expo-constants';
import { usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { diag, flushDiag, setDiagNameSource } from '../data/diagLog';
import { namesFor } from '../data/feedback';
import { loadLifeSettings, onLifeChange } from '../modules/life/data';
import { enabledModuleKeys } from '../data/modules';
import { useSession } from '../data/session';

/**
 * 診斷日誌的來源（#86）：畫面切換麵包屑（路徑去掉 id 與查詢參數）、App 啟動、前景／背景、模組開關；
 * 同時把這台看得到的名稱交給日誌做代號替換（實際收集延到寫日誌時）。
 */
let last: string | null = null;
/** 開「回報問題」之前停留的畫面（已去掉 id） */
export const lastScreen = () => last;

let started = false;

export function DiagTracker() {
  const path = usePathname();
  const { status, sync, me, household, openPersonal } = useSession();
  const places = useRef<string[]>([]);

  useEffect(() => {
    if (started) return;
    started = true;
    diag('app', 'info', `App 啟動・${Constants.expoConfig?.version ?? '?'}・${Platform.OS}${Platform.OS === 'web' ? '' : ` ${Platform.Version}`}`);
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') {
        diag('app', 'info', '進入背景');
        void flushDiag();
      } else if (s === 'active') diag('app', 'info', '回到前景');
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!path) return;
    const r = sanitizeRoute(path);
    if (!r.startsWith('/feedback')) last = r;
    diag('nav', 'info', r);
  }, [path]);

  const modules = status === 'ready' ? enabledModuleKeys(sync).join(',') : '';
  useEffect(() => {
    if (modules) diag('app', 'info', `模組：${modules}`);
  }, [modules]);

  useEffect(() => {
    const load = () => void loadLifeSettings().then((s) => {
      places.current = (s.locations ?? []).map((l) => l.label).filter(Boolean);
      setDiagNameSource(() => namesFor(sync, me?.id ?? null, openPersonal, places.current));
    }, () => undefined);
    // 先用上次的地點名稱設定，生活資訊設定讀回後再更新
    setDiagNameSource(() => namesFor(sync, me?.id ?? null, openPersonal, places.current));
    load();
    return onLifeChange(load);
  }, [sync, me, household, openPersonal]);

  return null;
}
