import { ONLINE_PROVIDERS, validateOnlineConfig, type OnlineProvider } from '@home/shared';
import { useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { Button, Chip, FormField, Notice } from '../components';
import { callOnline, saveOnline, type OnlineSettings } from '../data/onlineModel';
import { useTheme } from '../theme';

const ORDER: OnlineProvider[] = ['gemini', 'claude', 'openai', 'compatible'];

/**
 * 線上模型設定：自帶 API 金鑰（只存在這支手機）。
 * 開啟後，本機 Gemini 不能用時改用線上模型；照片辨識與分析問題需要它。
 */
export function OnlineModelSettings({ value, onChange }: { value: OnlineSettings; onChange: (v: OnlineSettings) => void }) {
  const t = useTheme();
  const [draft, setDraft] = useState(value);
  const [status, setStatus] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const info = ONLINE_PROVIDERS[draft.provider];
  const set = (p: Partial<OnlineSettings>) => { setDraft((d) => ({ ...d, ...p })); setStatus(null); };
  const pick = (p: OnlineProvider) => set({ provider: p, model: p === draft.provider ? draft.model : ONLINE_PROVIDERS[p].defaultModel, baseUrl: p === 'compatible' ? draft.baseUrl : '' });

  const save = async (enabled = draft.enabled) => {
    const next = { ...draft, enabled };
    const err = enabled ? validateOnlineConfig(next) : null;
    if (err) { setStatus({ tone: 'err', text: err }); return false; }
    await saveOnline(next);
    onChange(next);
    setDraft(next);
    return true;
  };
  const test = async () => {
    const err = validateOnlineConfig(draft);
    if (err) return setStatus({ tone: 'err', text: err });
    setBusy(true);
    setStatus(null);
    try {
      await callOnline(draft, { system: '只回覆「OK」。', text: '測試', maxTokens: 16 }, 20000);
      await save(true);
      setStatus({ tone: 'ok', text: `連線成功，已開啟 ${info.name}` });
    } catch (e) {
      setStatus({ tone: 'err', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: t.space[3] }} testID="online-settings">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
        <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>線上模型</Text>
        <Switch value={draft.enabled} onValueChange={(v) => { void save(v).then((ok) => ok && setStatus(v ? { tone: 'ok', text: `已開啟 ${info.name}` } : { tone: 'ok', text: '已關閉線上模型' })); }} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel="使用線上模型" testID="online-enabled" />
      </View>
      <Text style={[t.type.caption, { color: t.c.muted }]}>
        用你自己的 API 金鑰，手機直接連到服務。開啟後，內建規則看不懂的那句話和物品名稱、手機上辨識不出來的照片才會送到 {info.sendsTo}；分析問題送出彙總前會先問你。金鑰只存在這支手機。
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {ORDER.map((p) => <Chip key={p} role="radio" label={ONLINE_PROVIDERS[p].name} selected={draft.provider === p} onPress={() => pick(p)} testID={`online-provider-${p}`} />)}
      </View>
      {draft.provider === 'compatible' ? (
        <FormField label="服務網址" value={draft.baseUrl ?? ''} onChangeText={(v) => set({ baseUrl: v.trim() })} autoCapitalize="none" keyboardType="url" placeholder="https://openrouter.ai/api/v1" hint="填到 /v1 為止；家裡的 LM Studio 例：http://192.168.1.5:1234/v1" testID="online-baseurl" />
      ) : null}
      <FormField label={draft.provider === 'compatible' ? 'API 金鑰（本機服務可留空）' : 'API 金鑰'} value={draft.apiKey} onChangeText={(v) => set({ apiKey: v.trim() })} secureTextEntry autoCapitalize="none" placeholder={info.keyHint} hint={info.keyUrl ? `申請：${info.keyUrl}` : undefined} testID="online-key" />
      <FormField label="模型" value={draft.model} onChangeText={(v) => set({ model: v.trim() })} autoCapitalize="none" placeholder={info.defaultModel || '例：deepseek-chat、qwen3:8b'} hint={info.defaultModel ? `預設 ${info.defaultModel}，可改成服務列出的其他模型` : '填服務提供的模型名稱'} testID="online-model" />
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        <View style={{ flex: 1 }}><Button label="測試並開啟" icon="sync" onPress={test} loading={busy} block testID="online-test" /></View>
        <View style={{ flex: 1 }}><Button label="只儲存" variant="outline" onPress={() => { void save().then((ok) => ok && setStatus({ tone: 'ok', text: '已儲存' })); }} block testID="online-save" /></View>
      </View>
      {status ? (status.tone === 'err' ? <Notice text={status.text} testID="online-status" /> : <Notice tone="info" text={status.text} testID="online-status" />) : null}
    </View>
  );
}
