import { PAID_PLATFORMS, testTdxKeys, type LifeKeys } from '@home/shared';
import { useSecureScreen } from '../../../../features/AppLock';
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { GuideLink } from '../../../../features/GuideSheet';
import { Button, FormField, Notice, useToast } from '../../../../components';
import { lifeFetcher, saveLifeKeys } from '../../data';
import { useTheme } from '../../../../theme';

/** TDX 自己的金鑰（Client ID／Secret）：測試連線成功才儲存；可清除（可復原） */
export function TdxKeyForm({ keys }: { keys: LifeKeys }) {
  // #57：自備金鑰畫面禁止截圖
  useSecureScreen();
  const t = useTheme();
  const toast = useToast();
  const [id, setId] = useState<string | null>(null);
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const test = async () => {
    const clientId = (id ?? keys.tdx?.clientId ?? '').trim();
    const clientSecret = secret.trim() || keys.tdx?.clientSecret || '';
    if (!clientId || !clientSecret) { setMsg({ text: '請填 Client ID 與 Client Secret', ok: false }); return; }
    setBusy(true);
    const ok = await testTdxKeys(lifeFetcher, { clientId, clientSecret }, Date.now()).catch(() => false);
    setBusy(false);
    if (!ok) { setMsg({ text: '連線失敗：金鑰無效、網路不通，或今天的測試次數已用完', ok: false }); return; }
    await saveLifeKeys({ ...keys, tdx: { clientId, clientSecret } });
    setSecret('');
    setMsg({ text: '已連線，台鐵／高鐵時刻表與公車即時到站已開啟', ok: true });
  };

  return (
    <>
      <FormField label="Client ID" value={id ?? keys.tdx?.clientId ?? ''} onChangeText={setId} autoCapitalize="none" testID="tdx-id" />
      <FormField label="Client Secret" value={secret} onChangeText={setSecret} placeholder={keys.tdx ? '••••••••（已儲存）' : ''} secureTextEntry autoCapitalize="none" testID="tdx-secret" />
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        <View style={{ flex: 1 }}><Button label="測試連線並儲存" size="md" variant="outline" block loading={busy} onPress={() => void test()} testID="tdx-test" /></View>
        <Button label="前往申請" icon="open" size="md" variant="outline" onPress={() => void Linking.openURL(PAID_PLATFORMS.tdx.signupUrl)} testID="tdx-signup" />
      </View>
      <Text style={[t.type.caption, { color: t.c.muted }]}>到 TDX 官網免費註冊會員，在會員中心取得 Client ID／Secret。</Text>
      <GuideLink id="tdx" />
      {msg ? <Notice text={msg.text} tone={msg.ok ? 'info' : 'danger'} testID="tdx-msg" /> : null}
      {keys.tdx ? <Button label="清除 TDX 金鑰" size="sm" variant="danger-outline" testID="tdx-clear"
        onPress={() => { const prev = keys; void saveLifeKeys({ ...prev, tdx: null }); toast.show({ message: '已清除 TDX 金鑰', onUndo: async () => { await saveLifeKeys(prev); } }); }} /> : null}
    </>
  );
}
