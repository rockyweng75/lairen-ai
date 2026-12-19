import { fetchCwaAlerts, type LifeKeys } from '@home/shared';
import { useSecureScreen } from '../../../../features/AppLock';
import { useState } from 'react';
import { Text } from 'react-native';
import { GuideLink } from '../../../../features/GuideSheet';
import { Button, FormField, Notice, useToast } from '../../../../components';
import { lifeFetcher, saveLifeKeys } from '../../data';
import { useTheme } from '../../../../theme';

/** 中央氣象署授權碼（天氣特報，選用）：測試連線成功才儲存；可清除（可復原） */
export function CwaKeyForm({ keys }: { keys: LifeKeys }) {
  // #57：自備金鑰畫面禁止截圖
  useSecureScreen();
  const t = useTheme();
  const toast = useToast();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const test = async () => {
    const key = value.trim();
    if (!key) { setMsg({ text: '請填氣象署授權碼', ok: false }); return; }
    setBusy(true);
    const r = await fetchCwaAlerts(lifeFetcher, key, 'manual');
    setBusy(false);
    if (r.status !== 'fresh' && r.status !== 'cached') { setMsg({ text: r.status === 'tooSoon' ? '剛測試過，請 1 分鐘後再試' : '連線失敗：授權碼無效或網路不通', ok: false }); return; }
    await saveLifeKeys({ ...keys, cwa: key });
    setValue('');
    setMsg({ text: '已連線，天氣特報已開啟', ok: true });
  };

  return (
    <>
      <Text style={[t.type.caption, { color: t.c.muted }]}>沒填時改用天氣預報的雨量與陣風門檻提醒。授權碼加密存在這支手機，不同步給家人。</Text>
      <FormField label="授權碼" value={value} onChangeText={setValue} placeholder={keys.cwa ? 'CWA-••••••••（已儲存）' : 'CWA-'} autoCapitalize="none" testID="cwa-key" />
      <GuideLink id="cwa" />
      <Button label="測試連線並儲存" size="md" variant="outline" loading={busy} onPress={() => void test()} testID="cwa-test" />
      {msg ? <Notice text={msg.text} tone={msg.ok ? 'info' : 'danger'} testID="cwa-msg" /> : null}
      {keys.cwa ? <Button label="清除授權碼" size="sm" variant="danger-outline" testID="cwa-clear"
        onPress={() => { const prev = keys; void saveLifeKeys({ ...prev, cwa: null }); toast.show({ message: '已清除授權碼', onUndo: async () => { await saveLifeKeys(prev); } }); }} /> : null}
    </>
  );
}
