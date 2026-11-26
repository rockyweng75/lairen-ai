import { acceptConsent } from '@home/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Icon, Notice, Screen } from '../components';
import { CONSENT_SUMMARY, CURRENT_CONSENT, legalDoc, saveConsent, useConsent } from '../data/legal';
import { useTheme } from '../theme';

/**
 * 使用聲明（#90）：首次設定、加入家庭之前；文件主版本更新時下次開啟再顯示。
 * 重點條列＋全文連結＋「我已閱讀並同意」，沒勾不能繼續。同意紀錄只存在這台裝置（不寫變更紀錄、不同步）。
 */
export default function Consent() {
  const t = useTheme();
  const router = useRouter();
  const consent = useConsent();
  const [checked, setChecked] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const terms = legalDoc('terms');
  const privacy = legalDoc('privacy');
  const updatedNames = consent.docs.map((d) => (d === 'terms' ? '服務條款' : '隱私權政策')).join('與');

  const accept = async () => {
    const record = acceptConsent(checked, CURRENT_CONSENT);
    if (!record) { setError('請先勾選「我已閱讀並同意」'); return; }
    setBusy(true);
    setError(null);
    try {
      await saveConsent(record); // Gate 收到後自動帶到首次設定或原本的模組
    } catch {
      setError('無法儲存同意紀錄，請再試一次');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title={consent.updated ? `${updatedNames}已更新` : '使用聲明'}
      subtitle={consent.updated ? '主要內容有變更，請閱讀後重新同意才能繼續使用。你的資料都還在這台裝置。' : '開始之前，請花一分鐘看看重點。'}
      footer={
        <>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked }}
            accessibilityLabel="我已閱讀並同意服務條款與隱私權政策"
            onPress={() => { setChecked((v) => !v); setError(null); setDeclined(false); }}
            testID="consent-check"
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.touch }}
          >
            <Icon name={checked ? 'checked' : 'unchecked'} size={24} color={checked ? t.accent : t.c.muted} />
            <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>我已閱讀並同意服務條款與隱私權政策</Text>
          </Pressable>
          <Button label="同意並繼續" block disabled={!checked} loading={busy} onPress={() => void accept()} testID="consent-accept" />
          <Button label="不同意" variant="secondary" block onPress={() => setDeclined(true)} testID="consent-decline" />
        </>
      }
    >
      <View style={{ backgroundColor: t.accentTint, borderRadius: t.radius['2xl'], padding: t.space[5], gap: t.space[3] }} testID="consent-summary">
        {CONSENT_SUMMARY.map((s) => (
          <View key={s} style={{ flexDirection: 'row', gap: t.space[2] }}>
            <Icon name="check" size={18} color={t.accent} />
            <Text style={[t.type.body, { color: t.c.ink2, flex: 1 }]}>{s}</Text>
          </View>
        ))}
      </View>
      <View style={{ gap: t.space[2] }}>
        <Button icon="document" label={`閱讀${terms.title}`} variant="outline" size="md" onPress={() => router.push('/legal/terms' as never)} testID="consent-open-terms" />
        <Button icon="document" label={`閱讀${privacy.title}`} variant="outline" size="md" onPress={() => router.push('/legal/privacy' as never)} testID="consent-open-privacy" />
        <Text style={[t.type.caption, { color: t.c.muted }]} testID="consent-versions">{`服務條款 ${terms.version}（${terms.effective} 生效）・隱私權政策 ${privacy.version}（${privacy.effective} 生效）`}</Text>
      </View>
      {error ? <Notice text={error} testID="consent-error" /> : null}
      {declined ? (
        <Notice
          tone="info"
          testID="consent-declined"
          text={consent.updated
            ? '不同意新版條款就無法繼續使用。你的資料仍保留在這台裝置與同步位置；之後想繼續使用時再回來同意即可，不再使用可以直接關閉或解除安裝 App。'
            : '不同意就無法使用來人 AI。這台裝置還沒有建立任何資料，可以直接關閉或解除安裝 App。有疑問歡迎先看全文。'}
        />
      ) : null}
    </Screen>
  );
}
