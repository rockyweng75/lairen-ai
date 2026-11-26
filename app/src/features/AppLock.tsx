import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Platform, Text, View } from 'react-native';
import { Button, ConfirmDialog, Notice } from '../components';
import { AppLogo } from '../components/AppLogo';
import { pinCheckText } from '@home/shared';
import { authenticate, lockAvailable, LOCKED, needsUnlock, onBackground, onForeground, type LockState } from '../data/appLock';
import { hiddenModules, MODULES_LOCKED, onModulesBackground, onModulesForeground, unlockModuleState, type LockKey, type ModuleLockState } from '../data/moduleLock';
import { hasPin, verifyPin } from '../data/pin';
import { DekLostError, readAppLock, readModuleLock, resetAfterDekLost, type AppLockSettings, type ModuleLockSettings } from '../data/secrets';
import { getCipher } from '../data/vault';
import { useTheme } from '../theme';

/**
 * App 鎖（#57）：包在 SessionProvider 外面。
 * - 先取得資料加密金鑰（「加強」等級會在這裡跳生物辨識）；金鑰失效時顯示重設說明，不默默產生新金鑰
 * - 「開 App 時」模式：沒解鎖前整個 App 只顯示鎖定畫面
 * - 「只在敏感畫面」模式：敏感畫面用 useSensitiveScreen() 自己要求解鎖
 * - 背景超過設定的分鐘數回前景，重新上鎖
 */
interface LockApi {
  settings: AppLockSettings | null;
  /** 設定改變後重新讀取 */
  reload(): Promise<void>;
  /** 敏感畫面：現在要不要先解鎖 */
  sensitiveLocked: boolean;
  /** 跳出驗證；成功回傳 true */
  unlock(prompt?: string): Promise<boolean>;
  /** 模組上鎖（#94） */
  modules: ModuleLockApi;
}
export interface ModuleLockApi {
  settings: ModuleLockSettings | null;
  /** 已上鎖且這次還沒解鎖的模組 */
  hidden: Set<LockKey>;
  /** 有設定 App 內 PIN */
  pin: boolean;
  /** 這台能用生物辨識／裝置密碼 */
  device: boolean;
  /** 用生物辨識／裝置密碼解鎖；失敗回傳原因 */
  unlockWithDevice(key: LockKey): Promise<string | null>;
  /** 用 App 內 PIN 解鎖；失敗回傳原因 */
  unlockWithPin(key: LockKey, pin: string): Promise<string | null>;
  /** 設定頁改了之後重新讀取（justVerified：剛驗證過，改到的模組視為已解鎖） */
  reload(justVerified?: LockKey[]): Promise<void>;
}
const NO_MODULES: ModuleLockApi = { settings: null, hidden: new Set(), pin: false, device: false, unlockWithDevice: async () => null, unlockWithPin: async () => null, reload: async () => undefined };
const LockContext = createContext<LockApi | null>(null);

export function AppLockProvider({ children }: { children: ReactNode }) {
  const t = useTheme();
  const [phase, setPhase] = useState<'opening' | 'ready' | 'lost' | 'error'>('opening');
  const [openError, setOpenError] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppLockSettings | null>(null);
  const [state, setState] = useState<LockState>(LOCKED);
  const [authError, setAuthError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  // #94 模組上鎖
  const [modSettings, setModSettings] = useState<ModuleLockSettings | null>(null);
  const [modState, setModState] = useState<ModuleLockState>(MODULES_LOCKED);
  const [pinSet, setPinSet] = useState(false);
  const [deviceOk, setDeviceOk] = useState(false);
  const modRef = useRef(modSettings);
  modRef.current = modSettings;

  const open = useCallback(async () => {
    setPhase('opening');
    setOpenError(null);
    try {
      await getCipher();
      setSettings(await readAppLock());
      setModSettings(await readModuleLock());
      setPinSet(await hasPin());
      setPhase('ready');
      void lockAvailable().then((r) => setDeviceOk(r.ok));
    } catch (e) {
      if (e instanceof DekLostError) setPhase('lost');
      else { setOpenError(e instanceof Error ? e.message : '無法開啟加密金鑰'); setPhase('error'); }
    }
  }, []);
  useEffect(() => { void open(); }, [open]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      const now = Date.now();
      if (s === 'active') {
        setState((x) => onForeground(settingsRef.current, x, now));
        setModState((x) => onModulesForeground(modRef.current, x, now, settingsRef.current));
      } else if (s === 'background') {
        setState((x) => onBackground(x, now));
        setModState((x) => onModulesBackground(x, now));
      }
    });
    return () => sub.remove();
  }, []);

  const unlock = useCallback(async (prompt?: string) => {
    setAuthError(null);
    const r = await authenticate(prompt);
    if (r.ok) { setState({ unlockedAt: Date.now(), backgroundAt: null }); return true; }
    setAuthError(r.reason);
    return false;
  }, []);

  const reload = useCallback(async () => {
    const next = await readAppLock();
    setSettings(next);
    // 剛在設定頁開啟或驗證過：視為已解鎖，不馬上鎖住自己
    setState((x) => (x.unlockedAt === null ? { unlockedAt: Date.now(), backgroundAt: null } : x));
  }, []);

  const unlockWithDevice = useCallback(async (key: LockKey) => {
    const r = await authenticate('解鎖以進入');
    if (!r.ok) return r.reason;
    setModState((x) => unlockModuleState(x, key, Date.now()));
    return null;
  }, []);
  const unlockWithPin = useCallback(async (key: LockKey, pin: string) => {
    const r = await verifyPin(pin);
    if (!r) return '還沒有設定 App 內 PIN';
    if (!r.ok) return pinCheckText(r);
    setModState((x) => unlockModuleState(x, key, Date.now()));
    return null;
  }, []);
  const reloadModules = useCallback(async (justVerified: LockKey[] = []) => {
    const prev = new Set(modRef.current?.modules ?? []);
    const next = await readModuleLock();
    setModSettings(next);
    setSettings(await readAppLock());
    setPinSet(await hasPin());
    const now = Date.now();
    // 剛開啟上鎖的模組立刻上鎖（之前解鎖過也一樣）；剛驗證過的視為已解鎖
    const added = (next?.modules ?? []).filter((k) => !prev.has(k)) as LockKey[];
    setModState((x) => {
      const unlocked = { ...x.unlocked };
      for (const k of added) delete unlocked[k];
      return justVerified.reduce((acc, k) => unlockModuleState(acc, k, now), { ...x, unlocked });
    });
  }, []);

  const now = Date.now();
  const appLocked = phase === 'ready' && needsUnlock(settings, state, now, 'app');
  const hidden = useMemo(() => hiddenModules(modSettings, modState, Date.now(), settings), [modSettings, modState, settings]);
  const modules = useMemo<ModuleLockApi>(() => ({ settings: modSettings, hidden, pin: pinSet, device: deviceOk, unlockWithDevice, unlockWithPin, reload: reloadModules }), [modSettings, hidden, pinSet, deviceOk, unlockWithDevice, unlockWithPin, reloadModules]);
  const api = useMemo<LockApi>(() => ({ settings, reload, unlock, sensitiveLocked: needsUnlock(settings, state, Date.now(), 'sensitive'), modules }), [settings, reload, unlock, state, modules]);

  // 開 App 時自動跳一次驗證
  const prompted = useRef(false);
  useEffect(() => {
    if (!appLocked) { prompted.current = false; return; }
    if (prompted.current) return;
    prompted.current = true;
    void unlock();
  }, [appLocked, unlock]);

  if (phase === 'opening') {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.bg }}>
        <ActivityIndicator color={t.accent} />
      </View>
    );
  }
  if (phase === 'lost' || phase === 'error') {
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: t.space[6], gap: t.space[4], backgroundColor: t.c.bg }} testID="dek-lost">
        <Text accessibilityRole="header" style={[t.type.title, { color: t.c.ink }]}>{phase === 'lost' ? '加密金鑰已失效' : '無法開啟加密金鑰'}</Text>
        <Text style={[t.type.body, { color: t.c.ink2 }]}>
          {phase === 'lost'
            ? '這台手機的指紋或臉部辨識有變更（或關閉了螢幕鎖），為了安全，「加強」等級的加密金鑰已經失效，本機資料解不開。'
            : `${openError ?? ''}。請再試一次；如果一直失敗，可能是手機的安全晶片暫時無法使用。`}
        </Text>
        {phase === 'lost' ? <Text style={[t.type.body, { color: t.c.ink2 }]}>重設後會回到「標準」等級並從頭開始，再用「加密匯出家庭金鑰」的備份碼或家人的邀請重新加入，資料會從家人那邊同步回來。</Text> : null}
        {phase === 'lost' ? <Button label="重設加密金鑰" variant="danger" block onPress={() => setConfirmReset(true)} testID="dek-reset" /> : <Button label="再試一次" block onPress={open} />}
        <ConfirmDialog
          visible={confirmReset}
          title="重設加密金鑰？"
          message="這台手機上的資料、金鑰與設定都會解不開，等於重新安裝。家人的裝置不受影響。這個動作不能復原。"
          confirmLabel="重設"
          onConfirm={async () => { setConfirmReset(false); await resetAfterDekLost(); await open(); }}
          onCancel={() => setConfirmReset(false)}
        />
      </View>
    );
  }
  return (
    <LockContext.Provider value={api}>
      {children}
      {appLocked ? <LockScreen error={authError} onUnlock={() => void unlock()} /> : null}
    </LockContext.Provider>
  );
}

function LockScreen({ error, onUnlock }: { error: string | null; onUnlock: () => void }) {
  const t = useTheme();
  return (
    <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: t.space[6], gap: t.space[4], backgroundColor: t.c.bg }} testID="app-locked" accessibilityViewIsModal>
      <AppLogo size={72} />
      <Text accessibilityRole="header" style={[t.type.title, { color: t.c.ink }]}>已鎖定</Text>
      <Text style={[t.type.body, { color: t.c.ink2, textAlign: 'center' }]}>用指紋、臉部或手機 PIN 解鎖。</Text>
      {error ? <Notice text={error} testID="app-locked-error" /> : null}
      <Button label="解鎖" icon="key" block onPress={onUnlock} testID="app-unlock" />
    </View>
  );
}

export function useAppLock(): LockApi {
  return useContext(LockContext) ?? { settings: null, reload: async () => undefined, sensitiveLocked: false, unlock: async () => true, modules: NO_MODULES };
}

/**
 * 敏感畫面（個人帳、家庭金鑰匯出、邀請碼／配對碼、自備金鑰）：
 * - 禁止截圖與最近使用畫面預覽（Android FLAG_SECURE），離開就恢復
 * - App 鎖為「只在敏感畫面」時，進入前先解鎖；回傳 locked＝還沒解鎖（畫面應改顯示 SensitiveGate）
 */
export function useSensitiveScreen(active = true): { locked: boolean; unlock: () => Promise<boolean> } {
  useSecureScreen(active);
  const lock = useAppLock();
  return { locked: active && lock.sensitiveLocked, unlock: () => lock.unlock('解鎖以查看') };
}

let secureCount = 0;
/** FLAG_SECURE（只在手機）；可巢狀使用，全部離開才恢復 */
export function useSecureScreen(active = true): void {
  useEffect(() => {
    if (!active || Platform.OS === 'web') return;
    secureCount += 1;
    void import('expo-screen-capture').then((S) => S.preventScreenCaptureAsync('sensitive')).catch(() => undefined);
    return () => {
      secureCount -= 1;
      if (secureCount === 0) void import('expo-screen-capture').then((S) => S.allowScreenCaptureAsync('sensitive')).catch(() => undefined);
    };
  }, [active]);
}

/** 還沒解鎖時取代敏感內容 */
export function SensitiveGate({ onUnlock, label = '解鎖以查看' }: { onUnlock: () => void; label?: string }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: t.space[3], padding: t.space[5] }} testID="sensitive-locked">
      <Text style={[t.type.body, { color: t.c.ink2, textAlign: 'center' }]}>這裡有金鑰或個人資料，需要先解鎖。</Text>
      <Button label={label} icon="key" onPress={onUnlock} testID="sensitive-unlock" />
    </View>
  );
}

/** 模組上鎖（#94） */
export const useModuleLocks = (): ModuleLockApi => useAppLock().modules;
