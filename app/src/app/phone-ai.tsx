import { APP_FN_DEFS, APP_FN_MODULE_LABEL, APP_FN_MODULES, APP_FN_NAMES, APP_FN_RESULT_LABEL, APP_FN_SHORT, DEFAULT_APP_FN_SETTINGS, type AppFnLogEntry, type AppFnModule, type AppFnName, type AppFnSettings } from '@home/shared';
import { useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { BackHeader, Button, ConfirmDialog, Notice, Screen, SettingsGroup, SettingsRow, useToast, type IconName } from '../components';
import { clearAppFnLog, loadAppFnLog, loadAppFnSettings, mergeAppFnLog, saveAppFnSettings } from '../data/appFunctions';
import { appFnBridge } from '../features/appFunctions/bridge';
import { useTheme } from '../theme';

const ICON: Record<AppFnModule, IconName> = { inventory: 'items', life: 'weather', plans: 'calendar', ledger: 'wallet', vehicle: 'car', contacts: 'contacts' };
const NOTE: Partial<Record<AppFnModule, string>> = { inventory: '庫存數量與放置位置；不含價格', ledger: '只有共用帳的項目與日期；不含金額，個人帳不提供', contacts: '只有共用聯絡人的名稱與分類；不含電話', life: '已下載的天氣、油價、發票、停班課、放假' };

/**
 * issue 111 設定 → 讓手機 AI 使用來人：總開關、逐模組授權、AI 存取紀錄。
 * 設定與紀錄只存在這台裝置；上鎖的模組即使打開也不提供；個人帳不提供。
 */
export default function PhoneAi() {
  const t = useTheme();
  const toast = useToast();
  const [s, setS] = useState<AppFnSettings>(DEFAULT_APP_FN_SETTINGS);
  const [log, setLog] = useState<AppFnLogEntry[]>([]);
  const [confirmClear, setConfirmClear] = useState(false);
  useEffect(() => {
    void loadAppFnSettings().then(async (v) => { setS(v); setLog(await mergeAppFnLog(v)); });
  }, []);
  const save = (next: AppFnSettings, message: string) => {
    setS(next);
    void saveAppFnSettings(next).then(() => toast.show({ message, onUndo: () => { setS(s); void saveAppFnSettings(s); } }));
  };
  const toggleModule = (m: AppFnModule, v: boolean) => save({ ...s, modules: v ? [...s.modules, m] : s.modules.filter((x) => x !== m) }, v ? `已開放${APP_FN_MODULE_LABEL[m]}` : `已停止開放${APP_FN_MODULE_LABEL[m]}`);
  const sw = (value: boolean, onChange: (v: boolean) => void, label: string, testID: string, disabled = false) => (
    <Switch value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel={label} testID={testID} />
  );
  const fnName = (fn: string) => (APP_FN_NAMES as readonly string[]).includes(fn) ? APP_FN_SHORT[fn as AppFnName] : '不認得的功能';
  return (
    <Screen>
      <BackHeader title="讓手機 AI 使用來人" />
      <View style={{ gap: t.space[4] }}>
        <Text style={[t.type.body, { color: t.c.ink2 }]}>打開後，手機上的 AI（例如 Gemini）可以直接查來人的資料，例如「用來人查衛生紙還有幾包」。全程在手機上，不經過伺服器。手機 AI 要記帳、加入採購時，只會送到來人等待確認，你在來人按確認後才寫入。</Text>
        {!appFnBridge.supported ? <Notice tone="info" text="這個版本的來人還沒有接上手機 AI（需要 Android 16 以上與支援的手機 AI）。設定會先保存，之後的版本開放時直接生效。" testID="phone-ai-unsupported" /> : null}
        <SettingsGroup>
          <SettingsRow icon="assistant" label="讓手機 AI 使用來人" detail={s.enabled ? '已開放下面勾選的模組' : '關閉時手機 AI 什麼都讀不到'} right={sw(s.enabled, (v) => save({ ...s, enabled: v }, v ? '已開放手機 AI 使用來人' : '已關閉手機 AI 使用來人'), '讓手機 AI 使用來人', 'phone-ai-enabled')} testID="phone-ai-main" />
        </SettingsGroup>
        <SettingsGroup title="開放的模組" footer="上鎖的模組即使打開也不提供，「助手」上鎖時全部不提供；個人帳、電子寵物、金鑰與同步設定一律不提供。" testID="phone-ai-modules">
          {APP_FN_MODULES.map((m) => (
            <SettingsRow key={m} icon={ICON[m]} label={APP_FN_MODULE_LABEL[m]} detail={NOTE[m]} disabled={!s.enabled} right={sw(s.modules.includes(m), (v) => toggleModule(m, v), `開放${APP_FN_MODULE_LABEL[m]}`, `phone-ai-module-${m}`, !s.enabled)} testID={`phone-ai-row-${m}`} />
          ))}
        </SettingsGroup>
        <SettingsGroup title="手機 AI 可以做的事" testID="phone-ai-functions">
          {APP_FN_NAMES.map((n) => (
            <SettingsRow key={n} icon={APP_FN_DEFS[n].kind === 'read' ? 'search' : 'edit'} label={APP_FN_SHORT[n]} detail={APP_FN_DEFS[n].title} testID={`phone-ai-fn-${n}`} />
          ))}
        </SettingsGroup>
        <SettingsGroup title="AI 存取紀錄" footer="只記在這台裝置：功能、時間、哪個 App 呼叫、結果；不記問的內容。" testID="phone-ai-log">
          <SettingsRow icon="history" label="記錄每次呼叫" right={sw(s.log, (v) => save({ ...s, log: v }, v ? '已開啟存取紀錄' : '已關閉存取紀錄'), '記錄每次呼叫', 'phone-ai-log-on')} />
          {log.length ? log.slice(0, 50).map((e, i) => (
            <SettingsRow key={`${e.at}-${i}`} icon={e.result === 'ok' ? 'check' : 'close'} label={`${fnName(e.fn)}・${APP_FN_RESULT_LABEL[e.result] ?? e.result}`} detail={`${e.at.slice(0, 16).replace('T', ' ')}・${e.caller || '不明的 App'}`} testID={`phone-ai-log-${i}`} />
          )) : <SettingsRow icon="history" label="還沒有紀錄" testID="phone-ai-log-empty" />}
        </SettingsGroup>
        {log.length ? <Button label="清除紀錄" variant="outline" onPress={() => setConfirmClear(true)} testID="phone-ai-log-clear" /> : null}
      </View>
      <ConfirmDialog visible={confirmClear} title="清除 AI 存取紀錄？" message="清除後無法復原。" confirmLabel="清除" onCancel={() => setConfirmClear(false)} onConfirm={() => { setConfirmClear(false); void clearAppFnLog().then(() => { setLog([]); toast.show({ message: '已清除存取紀錄' }); }); }} />
    </Screen>
  );
}
