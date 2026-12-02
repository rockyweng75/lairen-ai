import { useSegments } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { BottomSheet, Button, ConfirmDialog, FormField, ModuleSwitcher, Notice, useToast } from '../components';
import { authenticate, lockAvailable } from '../data/appLock';
import { areaLockKey, isLockOn, lockName, type LockKey } from '../data/moduleLock';
import { areaOf } from '../data/modules';
import { clearPin } from '../data/pin';
import { useTheme } from '../theme';
import { useModuleLocks, useSecureScreen } from './AppLock';

/**
 * 模組上鎖（#94）：放在 Gate 裡，依目前路由判斷所在模組。
 * - 上鎖的模組：最近使用畫面預覽與截圖保護（FLAG_SECURE）一律開啟
 * - 還沒解鎖：整個模組畫面被解鎖面板蓋住（App 內 PIN 或指紋／臉部／手機密碼）
 */
export function ModuleGate() {
  const segments = useSegments();
  const locks = useModuleLocks();
  const key = areaLockKey(areaOf(segments));
  useSecureScreen(!!key && isLockOn(locks.settings, key));
  if (!key || !locks.hidden.has(key)) return null;
  return <ModuleLockScreen lockKey={key} />;
}

/** 模組的「是否看得到內容」：沒上鎖或已解鎖 */
export function useModuleVisible(): (key: LockKey) => boolean {
  const { hidden } = useModuleLocks();
  return useCallback((key: LockKey) => !hidden.has(key), [hidden]);
}

export function ModuleLockScreen({ lockKey }: { lockKey: LockKey }) {
  const t = useTheme();
  const toast = useToast();
  const locks = useModuleLocks();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [switcher, setSwitcher] = useState(false);
  const [forgot, setForgot] = useState<'ask' | 'noDevice' | null>(null);
  const name = lockName(lockKey);

  const viaDevice = async () => {
    setError(null);
    const r = await locks.unlockWithDevice(lockKey);
    if (r) setError(r);
  };
  const viaPin = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await locks.unlockWithPin(lockKey, pin);
      if (r) setError(r);
    } finally {
      setBusy(false);
      setPin('');
    }
  };
  // 沒有 PIN、可以用生物辨識：進來就跳一次驗證（同 App 鎖）
  const prompted = useRef(false);
  useEffect(() => {
    if (prompted.current || locks.pin || !locks.device) return;
    prompted.current = true;
    void viaDevice();
  }, [locks.pin, locks.device]); // eslint-disable-line react-hooks/exhaustive-deps

  const resetPin = async () => {
    setForgot(null);
    const r = await authenticate('驗證身分以重設 PIN');
    if (!r.ok) return setError(r.reason);
    await clearPin();
    await locks.reload([lockKey]);
    toast.show({ message: '已清除 App 內 PIN，可以到「安全性」設定新的' });
  };
  const onForgot = async () => setForgot((await lockAvailable()).ok ? 'ask' : 'noDevice');

  return (
    <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: t.c.bg }} testID="module-locked" accessibilityViewIsModal>
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: t.space[6], gap: t.space[4] }} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={[t.type.title, { color: t.c.ink, textAlign: 'center' }]} testID="module-locked-title">{name}已上鎖</Text>
        <Text style={[t.type.body, { color: t.c.ink2, textAlign: 'center' }]}>
          {locks.pin ? (locks.device ? '輸入 App 內 PIN，或用指紋、臉部、手機密碼解鎖。' : '輸入 App 內 PIN 解鎖。') : '用指紋、臉部或手機密碼解鎖。'}
        </Text>
        {locks.pin ? (
          <>
            <FormField
              label="App 內 PIN"
              value={pin}
              onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={6}
              autoFocus
              onSubmitEditing={() => void viaPin()}
              testID="module-pin"
            />
            <Button label="解鎖" icon="key" block loading={busy} disabled={pin.length < 4} onPress={() => void viaPin()} testID="module-pin-submit" />
          </>
        ) : null}
        {locks.device ? <Button label={locks.pin ? '用指紋或手機密碼' : '解鎖'} icon={locks.pin ? undefined : 'key'} variant={locks.pin ? 'outline' : 'primary'} block onPress={() => void viaDevice()} testID="module-unlock-device" /> : null}
        {error ? <Notice text={error} testID="module-locked-error" /> : null}
        {!locks.pin && !locks.device ? <Notice tone="info" text="這台裝置目前沒有可用的驗證方式。請在手機設定螢幕鎖，或清除 App 資料後重新加入家庭。" /> : null}
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: t.space[4] }}>
          <Button label="切換模組" variant="secondary" size="sm" onPress={() => setSwitcher(true)} testID="module-locked-switch" />
          {locks.pin ? <Button label="忘記 PIN" variant="secondary" size="sm" onPress={() => void onForgot()} testID="module-forgot-pin" /> : null}
        </View>
      </ScrollView>
      <ModuleSwitcher visible={switcher} onClose={() => setSwitcher(false)} />
      <ConfirmDialog
        visible={forgot === 'ask'}
        title="重設 App 內 PIN？"
        message="先用指紋、臉部或手機密碼確認是你，PIN 會被清除，之後可以在「安全性」設定新的。模組仍維持上鎖，用指紋或手機密碼解鎖。"
        confirmLabel="驗證並清除"
        onConfirm={() => void resetPin()}
        onCancel={() => setForgot(null)}
      />
      <ConfirmDialog
        visible={forgot === 'noDevice'}
        title="無法重設 PIN"
        message={'這台裝置不能用指紋、臉部或手機密碼驗證，所以無法重設 PIN。\n\n只能清除 App 資料（Android：設定 → 應用程式 → 來人 AI → 儲存空間 → 清除資料；網頁版：清除這個網站的資料），再用「加密匯出家庭金鑰」的備份碼或家人的邀請重新加入，資料會從家人那邊同步回來。'}
        confirmLabel="知道了"
        onConfirm={() => setForgot(null)}
        onCancel={() => setForgot(null)}
      />
    </View>
  );
}

/** 在畫面中途要求解鎖某個模組（例如助手回答前） */
export function ModuleUnlockSheet({ lockKey, onClose, onUnlocked }: { lockKey: LockKey; onClose: () => void; onUnlocked: () => void }) {
  const t = useTheme();
  const locks = useModuleLocks();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const done = (r: string | null) => { if (r) setError(r); else onUnlocked(); };
  return (
    <BottomSheet
      visible
      onClose={onClose}
      title={`解鎖${lockName(lockKey)}`}
      testID="module-unlock-sheet"
      footer={locks.pin ? <Button label="解鎖" icon="key" block disabled={pin.length < 4} onPress={() => void locks.unlockWithPin(lockKey, pin).then((r) => { setPin(''); done(r); })} testID="module-unlock-sheet-pin-submit" /> : undefined}
    >
      {locks.pin ? <FormField label="App 內 PIN" value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" secureTextEntry maxLength={6} testID="module-unlock-sheet-pin" /> : null}
      {locks.device ? <Button label="用指紋或手機密碼" variant={locks.pin ? 'outline' : 'primary'} size="md" onPress={() => void locks.unlockWithDevice(lockKey).then(done)} testID="module-unlock-sheet-device" /> : null}
      {error ? <Notice text={error} testID="module-unlock-sheet-error" /> : null}
      {!locks.pin && !locks.device ? <Text style={[t.type.caption, { color: t.c.muted }]}>這台裝置沒有可用的驗證方式。</Text> : null}
    </BottomSheet>
  );
}
