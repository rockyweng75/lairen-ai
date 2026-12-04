import { checkUrlPolicy, guideForProvider, maskSecret, ONLINE_PROVIDERS, redact, validateOnlineConfig, type OnlineProvider } from '@home/shared';
import { useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { Button, Chip, ConfirmDialog, FormField, Notice } from '../components';
import { authenticate } from '../data/appLock';
import { callOnline, keyStillBound, saveOnline, type OnlineSettings } from '../data/onlineModel';
import { useTheme } from '../theme';
import { useAppLock, useSecureScreen } from './AppLock';
import { GuideLink } from './GuideSheet';

const ORDER: OnlineProvider[] = ['gemini', 'claude', 'openai', 'compatible'];

/**
 * 線上模型設定：自帶 API 金鑰（只存在這支手機）。
 * 開啟後，本機 Gemini 不能用時改用線上模型；照片辨識與分析問題需要它。
 * #57：已存的金鑰只顯示末 4 碼，「顯示」要先驗證；金鑰綁定服務主機，換服務或網址要重新輸入；禁止截圖。
 */
export function OnlineModelSettings({ value, onChange }: { value: OnlineSettings; onChange: (v: OnlineSettings) => void }) {
  const t = useTheme();
  useSecureScreen();
  const lock = useAppLock();
  const [draft, setDraft] = useState(value);
  const [status, setStatus] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // 已存的金鑰：不放進輸入框，只顯示末 4 碼；「更換」才出現輸入框
  const [editingKey, setEditingKey] = useState(!value.apiKey);
  const [revealed, setRevealed] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const info = ONLINE_PROVIDERS[draft.provider];
  const set = (p: Partial<OnlineSettings>) => {
    setDraft((d) => {
      const next = { ...d, ...p };
      // 換服務或網址：金鑰不能帶過去
      if (d.apiKey && !p.apiKey && (p.provider !== undefined || p.baseUrl !== undefined) && !keyStillBound(d, next)) {
        setEditingKey(true);
        setRevealed(false);
        setStatus({ tone: 'err', text: '換了服務或網址，金鑰只會送到原本的服務，請重新輸入金鑰' });
        return { ...next, apiKey: '' };
      }
      setStatus(null);
      return next;
    });
  };
  const pick = (p: OnlineProvider) => set({ provider: p, model: p === draft.provider ? draft.model : ONLINE_PROVIDERS[p].defaultModel, baseUrl: p === 'compatible' ? draft.baseUrl : '' });
  const policy = draft.provider === 'compatible' && draft.baseUrl ? checkUrlPolicy(draft.baseUrl, 'key') : null;

  const save = async (enabled = draft.enabled, next = draft) => {
    const s = { ...next, enabled };
    const err = enabled ? validateOnlineConfig(s) : null;
    if (err) { setStatus({ tone: 'err', text: err }); return false; }
    if (policy && !policy.ok) { setStatus({ tone: 'err', text: policy.reason }); return false; }
    await saveOnline(s);
    onChange(s);
    setDraft(s);
    if (s.apiKey) setEditingKey(false);
    return true;
  };
  const test = async () => {
    const err = validateOnlineConfig(draft);
    if (err) return setStatus({ tone: 'err', text: err });
    setBusy(true);
    setStatus(null);
    try {
      await callOnline({ ...draft, boundHost: undefined }, { system: '只回覆「OK」。', text: '測試', maxTokens: 16 }, 20000);
      await save(true);
      setStatus({ tone: 'ok', text: `連線成功，已開啟 ${info.name}` });
    } catch (e) {
      // 失敗訊息不回顯金鑰
      setStatus({ tone: 'err', text: redact((e as Error).message, { keep: ['amount'] }) });
    } finally {
      setBusy(false);
    }
  };
  const reveal = async () => {
    if (revealed) return setRevealed(false);
    const ok = lock.settings ? await lock.unlock('驗證以顯示金鑰') : (await authenticate('驗證以顯示金鑰')).ok;
    if (ok) setRevealed(true);
  };
  const removeKey = async () => {
    setConfirmDelete(false);
    const next = { ...draft, apiKey: '', enabled: false };
    await saveOnline(next);
    onChange(next);
    setDraft(next);
    setEditingKey(true);
    setRevealed(false);
    setStatus({ tone: 'ok', text: '已刪除金鑰，並關閉線上模型' });
  };

  return (
    <View style={{ gap: t.space[3] }} testID="online-settings">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
        <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>線上模型</Text>
        <Switch value={draft.enabled} onValueChange={(v) => { void save(v).then((ok) => ok && setStatus(v ? { tone: 'ok', text: `已開啟 ${info.name}` } : { tone: 'ok', text: '已關閉線上模型' })); }} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel="使用線上模型" testID="online-enabled" />
      </View>
      <Text style={[t.type.caption, { color: t.c.muted }]}>
        用你自己的 API 金鑰，手機直接連到服務。開啟後，內建規則看不懂的那句話和物品名稱、手機上辨識不出來的照片才會送到 {info.sendsTo}；分析問題送出彙總前會先問你。金鑰只存在這支手機，也只會送到這個服務。
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {ORDER.map((p) => <Chip key={p} role="radio" label={ONLINE_PROVIDERS[p].name} selected={draft.provider === p} onPress={() => pick(p)} testID={`online-provider-${p}`} />)}
      </View>
      {draft.provider === 'compatible' ? (
        <FormField label="服務網址" value={draft.baseUrl ?? ''} onChangeText={(v) => set({ baseUrl: v.trim() })} autoCapitalize="none" keyboardType="url" placeholder="https://openrouter.ai/api/v1" hint="填到 /v1 為止；家裡的 LM Studio 例：http://192.168.1.5:1234/v1" testID="online-baseurl" />
      ) : null}
      {policy && policy.ok && policy.plaintext ? <Notice text={policy.warning} testID="online-plaintext" /> : null}
      {policy && !policy.ok ? <Notice text={policy.reason} testID="online-url-blocked" /> : null}
      {!editingKey && draft.apiKey ? (
        <View style={{ gap: t.space[2] }} testID="online-key-saved">
          <Text style={[t.type.label, { color: t.c.ink2 }]}>API 金鑰</Text>
          <Text selectable={revealed} style={[t.type.bodyStrong, { color: t.c.ink }]} testID="online-key-masked">{revealed ? draft.apiKey : maskSecret(draft.apiKey)}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
            <Button label={revealed ? '隱藏' : '顯示'} size="sm" variant="outline" onPress={() => void reveal()} testID="online-key-reveal" />
            <Button label="更換" size="sm" variant="outline" onPress={() => { setEditingKey(true); setRevealed(false); set({ apiKey: '' }); }} testID="online-key-change" />
            <Button label="刪除金鑰" size="sm" variant="outline" onPress={() => setConfirmDelete(true)} testID="online-key-delete" />
          </View>
        </View>
      ) : (
        <FormField label={draft.provider === 'compatible' ? 'API 金鑰（本機服務可留空）' : 'API 金鑰'} value={draft.apiKey} onChangeText={(v) => set({ apiKey: v.trim() })} secureTextEntry autoCapitalize="none" placeholder={info.keyHint} hint={info.keyUrl ? `申請：${info.keyUrl}` : undefined} testID="online-key" />
      )}
      <GuideLink id={guideForProvider(draft.provider)} label={draft.provider === 'compatible' ? '怎麼設定？' : '怎麼申請？'} testID="online-guide" />
      <FormField label="模型" value={draft.model} onChangeText={(v) => set({ model: v.trim() })} autoCapitalize="none" placeholder={info.defaultModel || '例：deepseek-chat、qwen3:8b'} hint={info.defaultModel ? `預設 ${info.defaultModel}，可改成服務列出的其他模型` : '填服務提供的模型名稱'} testID="online-model" />
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        <View style={{ flex: 1 }}><Button label="測試並開啟" icon="sync" onPress={test} loading={busy} block testID="online-test" /></View>
        <View style={{ flex: 1 }}><Button label="只儲存" variant="outline" onPress={() => { void save().then((ok) => ok && setStatus({ tone: 'ok', text: '已儲存' })); }} block testID="online-save" /></View>
      </View>
      {status ? (status.tone === 'err' ? <Notice text={status.text} testID="online-status" /> : <Notice tone="info" text={status.text} testID="online-status" />) : null}
      <ConfirmDialog
        visible={confirmDelete}
        title="刪除金鑰？"
        message="這支手機上的金鑰會刪掉，線上模型也會關閉。之後要用需要重新輸入。"
        confirmLabel="刪除金鑰"
        onConfirm={() => void removeKey()}
        onCancel={() => setConfirmDelete(false)}
      />
    </View>
  );
}
