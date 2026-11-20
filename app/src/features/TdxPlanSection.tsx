import { entitlementActive, providerPoints, TDX_FEATURE_LABEL, testTdxKeys, todayTaipei, type LifeKeys, type LifeSettings, type TdxMode } from '@home/shared';
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Button, FormField, Notice, Section, SegmentedControl, useToast } from '../components';
import { clearEntitlement, redeemUnlockCode, restoreEntitlement, tdxProviderUrl } from '../data/entitlement';
import { emitLifeChange, lifeFetcher, saveLifeKeys } from '../data/life';
import { useTheme } from '../theme';
import type { LifeData } from './useLife';

const TDX_SITE = 'https://tdx.transportdata.tw/';
const mb = (bytes: number) => (bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 2 : 1);

/**
 * TDX 車班（台鐵／高鐵時刻表、公車即時到站）：
 * 自己的金鑰免費；供應商服務需要解鎖（目前用解鎖碼，之後接 Google Play 付款）。
 */
export function TdxPlanSection({ life, settings, onSaveSettings }: { life: LifeData; settings: LifeSettings; onSaveSettings: (s: LifeSettings) => Promise<void> }) {
  const t = useTheme();
  const toast = useToast();
  const mode: TdxMode = settings.tdxMode ?? 'byok';
  const [tdxId, setTdxId] = useState<string | null>(null);
  const [tdxSecret, setTdxSecret] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const today = todayTaipei();
  const ent = life.entitlement;
  const active = entitlementActive(ent, today);
  const providerReady = !!tdxProviderUrl();
  const usage = life.providerUsage?.month === today.slice(0, 7) ? life.providerUsage : null;

  const testTdx = async () => {
    const id = (tdxId ?? life.keys.tdx?.clientId ?? '').trim();
    const secret = tdxSecret.trim() || life.keys.tdx?.clientSecret || '';
    if (!id || !secret) { setMsg({ text: '請填 Client ID 與 Client Secret', ok: false }); return; }
    setBusy(true);
    const ok = await testTdxKeys(lifeFetcher, { clientId: id, clientSecret: secret }, Date.now()).catch(() => false);
    setBusy(false);
    if (!ok) { setMsg({ text: '連線失敗：金鑰無效、網路不通，或今天的測試次數已用完', ok: false }); return; }
    const next: LifeKeys = { ...life.keys, tdx: { clientId: id, clientSecret: secret } };
    await saveLifeKeys(next);
    setTdxSecret('');
    setMsg({ text: '已連線，台鐵／高鐵時刻表與公車即時到站已開啟', ok: true });
  };

  const redeem = async () => {
    if (!code.trim()) { setMsg({ text: '請貼上解鎖碼', ok: false }); return; }
    setBusy(true);
    const r = await redeemUnlockCode(code, today);
    setBusy(false);
    if (!r.ok) { setMsg({ text: r.message, ok: false }); return; }
    setCode('');
    setMsg(null);
    emitLifeChange();
    toast.show({ message: '已解鎖供應商服務' });
  };

  const removeUnlock = async () => {
    if (!ent) return;
    const prev = ent;
    await clearEntitlement();
    emitLifeChange();
    toast.show({ message: '已移除解鎖', onUndo: async () => { await restoreEntitlement(prev); emitLifeChange(); } });
  };

  return (
    <Section title="TDX 車班" icon="train" testID="tdx-plan">
      <Text style={[t.type.caption, { color: t.c.muted }]}>台鐵／高鐵時刻表與公車即時到站使用交通部 TDX。用自己的金鑰免費；也可以解鎖供應商服務，不用自己申請。</Text>
      <SegmentedControl value={mode} options={[{ value: 'byok', label: '自己的金鑰（免費）' }, { value: 'provider', label: '供應商服務（付費）' }]}
        onChange={(m) => { setMsg(null); void onSaveSettings({ ...settings, tdxMode: m }); }} testID="tdx-mode" />

      {mode === 'byok' ? (
        <>
          <Text style={[t.type.label, { color: t.c.ink }]}>交通部 TDX 金鑰{life.keys.tdx ? '・已設定' : ''}</Text>
          <FormField label="Client ID" value={tdxId ?? life.keys.tdx?.clientId ?? ''} onChangeText={setTdxId} autoCapitalize="none" testID="tdx-id" />
          <FormField label="Client Secret" value={tdxSecret} onChangeText={setTdxSecret} placeholder={life.keys.tdx ? '••••••••（已儲存）' : ''} secureTextEntry autoCapitalize="none" testID="tdx-secret" />
          <View style={{ flexDirection: 'row', gap: t.space[2] }}>
            <View style={{ flex: 1 }}><Button label="測試連線並儲存" size="md" variant="outline" block loading={busy} onPress={() => void testTdx()} testID="tdx-test" /></View>
            <Button label="前往 TDX 註冊" icon="open" size="md" variant="outline" onPress={() => void Linking.openURL(TDX_SITE)} testID="tdx-signup" />
          </View>
          <Text style={[t.type.caption, { color: t.c.muted }]}>到 TDX 官網免費註冊會員，在會員中心取得 Client ID／Secret。金鑰只存在這支手機，不同步給家人。</Text>
          {life.keys.tdx ? <Button label="清除 TDX 金鑰" size="sm" variant="danger-outline" testID="tdx-clear"
            onPress={() => { const prev = life.keys; void saveLifeKeys({ ...prev, tdx: null }); toast.show({ message: '已清除 TDX 金鑰', onUndo: async () => { await saveLifeKeys(prev); } }); }} /> : null}
        </>
      ) : (
        <>
          {active && ent ? (
            <Notice tone="info" testID="tdx-unlocked"
              text={`已解鎖：${ent.features.map((f) => TDX_FEATURE_LABEL[f]).join('、')}・${ent.exp ? `到 ${ent.exp.replace(/-/g, '/')}` : '不限期'}`} />
          ) : (
            <Text style={[t.type.body, { color: t.c.ink2 }]} testID="tdx-locked">{ent ? '解鎖已過期，請重新解鎖。' : '尚未解鎖。'}</Text>
          )}
          {active && !providerReady ? <Notice tone="info" text="供應商服務尚未開通，開通後會自動使用；在那之前可以先切回自己的金鑰。" testID="tdx-provider-pending" /> : null}
          {!active ? (
            <>
              <FormField label="解鎖碼" value={code} onChangeText={setCode} placeholder="TDX1-…" autoCapitalize="none" autoCorrect={false} multiline testID="tdx-code" />
              <Button label="解鎖" size="md" block loading={busy} onPress={() => void redeem()} testID="tdx-redeem" />
              <Button label="購買（即將推出）" size="md" variant="outline" block disabled testID="tdx-buy" />
            </>
          ) : null}
          <Text style={[t.type.caption, { color: t.c.muted }]} testID="tdx-usage">
            本月供應商服務：{usage?.calls ?? 0} 次・{mb(usage?.bytes ?? 0)} MB・約 {providerPoints(usage).toFixed(2)} 點（1,500 次或 100 MB 為 1 點，取大者；實際以 TDX 計費為準）
          </Text>
          {ent ? <Button label="移除解鎖" size="sm" variant="danger-outline" onPress={() => void removeUnlock()} testID="tdx-remove" /> : null}
        </>
      )}
      {msg ? <Notice text={msg.text} tone={msg.ok ? 'info' : 'danger'} testID="tdx-msg" /> : null}
    </Section>
  );
}
