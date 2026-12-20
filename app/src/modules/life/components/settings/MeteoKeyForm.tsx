import { forecastUrl, meteoRequest, PAID_PLATFORMS, parseForecast, type LifeKeys } from '@home/shared';
import { useSecureScreen } from '../../../../features/AppLock';
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { GuideLink } from '../../../../features/GuideSheet';
import { Button, FormField, Notice, useToast } from '../../../../components';
import { lifeFetcher, saveLifeKeys } from '../../data';
import { useTheme } from '../../../../theme';

/** Open-Meteo 商用金鑰（API key）：測試連線成功才儲存；可清除（可復原） */
export function MeteoKeyForm({ keys }: { keys: LifeKeys }) {
  // #57：自備金鑰畫面禁止截圖
  useSecureScreen();
  const t = useTheme();
  const toast = useToast();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const test = async () => {
    const apiKey = value.trim();
    if (!apiKey) { setMsg({ text: '請填 Open-Meteo API key', ok: false }); return; }
    setBusy(true);
    const r = await lifeFetcher.request({
      key: 'openMeteo.test', source: 'weather', url: meteoRequest(forecastUrl(25.03, 121.54), { kind: 'byok', apiKey }).url, ttl: 0, mode: 'manual', force: true, parse: parseForecast,
    });
    setBusy(false);
    if (r.status !== 'fresh') { setMsg({ text: r.status === 'tooSoon' ? '剛測試過，請 1 分鐘後再試' : '連線失敗：金鑰無效、方案已到期，或網路不通', ok: false }); return; }
    await saveLifeKeys({ ...keys, openMeteo: apiKey });
    setValue('');
    setMsg({ text: '已連線，天氣與空品改用你的商用金鑰', ok: true });
  };

  return (
    <>
      <FormField label="API key" value={value} onChangeText={setValue} placeholder={keys.openMeteo ? '••••••••（已儲存）' : ''} secureTextEntry autoCapitalize="none" testID="meteo-key" />
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        <View style={{ flex: 1 }}><Button label="測試連線並儲存" size="md" variant="outline" block loading={busy} onPress={() => void test()} testID="meteo-test" /></View>
        <Button label="查看方案" icon="open" size="md" variant="outline" onPress={() => void Linking.openURL(PAID_PLATFORMS.openMeteo.signupUrl)} testID="meteo-signup" />
      </View>
      <Text style={[t.type.caption, { color: t.c.muted }]}>在 Open-Meteo 訂閱商用方案後取得 API key。金鑰加密存在這支手機，不同步給家人。</Text>
      <GuideLink id="openMeteo" />
      {msg ? <Notice text={msg.text} tone={msg.ok ? 'info' : 'danger'} testID="meteo-msg" /> : null}
      {keys.openMeteo ? <Button label="清除 API key" size="sm" variant="danger-outline" testID="meteo-clear"
        onPress={() => { const prev = keys; void saveLifeKeys({ ...prev, openMeteo: null }); toast.show({ message: '已清除 Open-Meteo 金鑰', onUndo: async () => { await saveLifeKeys(prev); } }); }} /> : null}
    </>
  );
}
