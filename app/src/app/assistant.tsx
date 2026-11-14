import { todayTaipei } from '@home/shared';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, BottomSheet, Button, Chip, ConfirmCard, SegmentedControl, useToast, type ConfirmField } from '../components';
import { CARD_TITLE, cardEffects, confirmCard, ENGINE_LABEL, respond, understand, type Card, type CardFields, type ChatMessage, type EngineMode } from '../data/assistant';
import { persist } from '../data/persist';
import { useSession } from '../data/session';
import { STATUS_LABEL, useLocalAi } from '../features/useLocalAi';
import { useTheme } from '../theme';
import { Icon } from '../components/Icon';

const SUGGEST = ['衛生紙還剩幾包？', '用了 2 包衛生紙', '昨天在全聯買了洗衣精 199 元', '冷氣清洗好了，花了 1800'];
const MAX = 200;

/** AI 助手：本機 Gemini 優先、退回內建規則；寫入前一律以確認卡片讓使用者確認 */
export default function Assistant() {
  const t = useTheme();
  const toast = useToast();
  const router = useRouter();
  const { sync, me, household, mutate } = useSession();
  const ai = useLocalAi();
  const [mode, setMode] = useState<EngineMode>('auto');
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, { field: string; error: string }>>({});
  const [settings, setSettings] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const key = household && me ? `assistant.${household.id}.${me.id}` : null;

  // 對話只存在這台裝置（不同步給家人）
  useEffect(() => {
    if (!key) return;
    void persist.read<ChatMessage[]>(key).then((m) => m && setMsgs(m));
    void persist.read<EngineMode>('assistant.mode').then((m) => m && setMode(m));
  }, [key]);
  const save = (next: ChatMessage[]) => {
    const trimmed = next.slice(-MAX);
    setMsgs(trimmed);
    if (key) void persist.write(key, trimmed);
  };
  useEffect(() => { setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50); }, [msgs.length]);

  const send = async (input: string) => {
    const q = input.trim();
    if (!q || busy) return;
    setText('');
    setBusy(true);
    const now = new Date().toISOString();
    const user: ChatMessage = { id: Crypto.randomUUID(), role: 'user', text: q, at: now };
    const withUser = [...msgs, user];
    save(withUser);
    const today = todayTaipei();
    const u = await understand(q, sync, today, mode, ai.engine);
    const reply = respond(sync, u.intent, today);
    save([...withUser, { id: Crypto.randomUUID(), role: 'assistant', at: new Date().toISOString(), engine: u.engine, note: u.note, ...reply }]);
    setBusy(false);
  };

  const updateCard = (id: string, card: Card) => save(msgs.map((m) => (m.id === id ? { ...m, card } : m)));
  const confirm = (m: ChatMessage) => {
    const r = confirmCard(sync, m.card!, m.id);
    if ('error' in r) {
      setErrors({ ...errors, [m.id]: r });
      save([...msgs, { id: Crypto.randomUUID(), role: 'assistant', text: `${r.error}，請在卡片上修改後再確認。`, at: new Date().toISOString() }]);
      return;
    }
    mutate(r.mutation);
    const { [m.id]: _, ...rest } = errors;
    setErrors(rest);
    updateCard(m.id, { ...m.card!, state: 'confirmed', result: r.result });
    toast.show({ message: r.result.text });
  };

  const fieldsOf = (m: ChatMessage): ConfirmField[] => {
    const f = m.card!.fields;
    const err = errors[m.id];
    const e = (k: keyof CardFields) => (err?.field === k ? err.error : undefined);
    if (m.card!.kind === 'asset_event') {
      return [
        { key: 'item', label: '設備', value: f.item, error: e('item') },
        { key: 'note', label: '內容', value: f.note, placeholder: '例：清洗濾網' },
        { key: 'amount', label: '費用 NT$', value: f.amount, keyboard: 'number-pad', error: e('amount'), placeholder: '選填' },
        { key: 'date', label: '日期', value: f.date, error: e('date') },
      ];
    }
    const base: ConfirmField[] = [
      { key: 'item', label: '物品', value: f.item, error: e('item') },
      { key: 'quantity', label: '數量', value: f.quantity, keyboard: 'decimal-pad', error: e('quantity') },
      { key: 'unit', label: '單位', value: f.unit, error: e('unit') },
    ];
    if (m.card!.kind !== 'purchase') return [...base, { key: 'date', label: m.card!.kind === 'consume' ? '用完日' : '日期', value: f.date, error: e('date') }];
    return [...base, { key: 'amount', label: '金額 NT$', value: f.amount, keyboard: 'number-pad', error: e('amount') }, { key: 'store', label: '商店', value: f.store, placeholder: '選填' }, { key: 'date', label: '日期', value: f.date, error: e('date') }];
  };

  const engineOk = ai.status === 'available';
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={{ paddingHorizontal: t.space[4] }}>
          <BackHeader title="助手" actions={[{ icon: 'settings', label: '助手設定', onPress: () => setSettings(true) }]} />
          <Pressable accessibilityRole="button" onPress={() => setSettings(true)} testID="ai-engine" style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: t.radius.pill, backgroundColor: engineOk && mode === 'auto' ? t.c.inventoryTint : t.c.surfaceSubtle, marginBottom: t.space[2] }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: engineOk && mode === 'auto' ? t.c.inventory : t.c.muted }} />
            <Text style={[t.type.caption, { color: t.c.ink2 }]}>{engineOk && mode === 'auto' ? '本機 Gemini' : `內建規則${ai.status !== 'missing' && mode === 'auto' ? `（Gemini ${STATUS_LABEL[ai.status]}）` : ''}`}・資料不離開手機</Text>
          </Pressable>
        </View>
        <ScrollView ref={scroll} contentContainerStyle={{ padding: t.space[4], gap: t.space[3], paddingBottom: t.space[6] }} keyboardShouldPersistTaps="handled">
          {!msgs.length ? (
            <View style={{ gap: t.space[3] }} testID="ai-empty">
              <Text style={[t.type.body, { color: t.c.ink2 }]}>用一句話記錄或查詢，寫入前都會先讓你確認。</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
                {SUGGEST.map((s) => <Chip key={s} label={s} onPress={() => void send(s)} testID={`ai-suggest-${s}`} />)}
              </View>
            </View>
          ) : null}
          {msgs.map((m) => (
            <View key={m.id} style={{ alignItems: m.role === 'user' ? 'flex-end' : 'stretch', gap: 6 }} testID={`ai-msg-${m.role}`}>
              <View style={{ maxWidth: m.role === 'user' ? '85%' : '100%', alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', backgroundColor: m.role === 'user' ? t.c.inventory : t.c.surface, borderRadius: t.radius.lg, paddingHorizontal: 14, paddingVertical: 10, borderWidth: m.role === 'user' ? 0 : 1, borderColor: t.c.border }}>
                <Text style={[t.type.body, { color: m.role === 'user' ? t.c.onAccent : t.c.ink }]}>{m.text}</Text>
                {m.link ? <Pressable accessibilityRole="link" onPress={() => router.push(m.link!.href as never)}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}><Text style={[t.type.control, { color: t.c.inventory, fontWeight: '700' }]}>{m.link.label}</Text><Icon name="forward" size={16} color={t.c.inventory} /></View></Pressable> : null}
              </View>
              {m.card ? (
                <ConfirmCard
                  testID="ai-card"
                  title={`${CARD_TITLE[m.card.kind]}・${m.card.fields.item || '未填'}`}
                  state={m.card.state}
                  fields={fieldsOf(m)}
                  effects={cardEffects(sync, m.card)}
                  extra={m.card.kind === 'asset_event' ? (
                    <View style={{ paddingTop: t.space[2] }}>
                      <SegmentedControl value={m.card.fields.eventType} onChange={(v) => updateCard(m.id, { ...m.card!, fields: { ...m.card!.fields, eventType: v } })} options={[{ value: 'maintenance', label: '保養' }, { value: 'repair', label: '維修' }]} testID="ai-card-type" />
                    </View>
                  ) : undefined}
                  onChange={(k, v) => {
                    if (errors[m.id]?.field === k) { const { [m.id]: _, ...rest } = errors; setErrors(rest); }
                    updateCard(m.id, { ...m.card!, fields: { ...m.card!.fields, [k]: v } });
                  }}
                  onConfirm={() => confirm(m)}
                  onCancel={() => updateCard(m.id, { ...m.card!, state: 'cancelled' })}
                  result={m.card.result ? { text: m.card.result.text, linkLabel: m.card.result.href.startsWith('/asset') ? '查看設備' : m.card.result.href === '/ledger' ? '查看家計簿' : '查看物品' } : undefined}
                  onOpen={m.card.result ? () => router.push(m.card!.result!.href as never) : undefined}
                />
              ) : null}
              {m.engine ? <Text style={[t.type.micro, { color: m.engine === 'local' ? t.c.inventory : t.c.muted }]} testID="ai-engine-label">{ENGINE_LABEL[m.engine]}{m.note ? `（${m.note}）` : ''}</Text> : null}
            </View>
          ))}
          {busy ? <Text style={[t.type.caption, { color: t.c.muted }]} testID="ai-busy">思考中…</Text> : null}
        </ScrollView>
        <View style={{ flexDirection: 'row', gap: t.space[2], padding: t.space[3], borderTopWidth: 1, borderTopColor: t.c.border, backgroundColor: t.c.surface }}>
          <TextInput value={text} onChangeText={setText} placeholder="例：用了 2 包衛生紙" placeholderTextColor={t.c.muted} onSubmitEditing={() => void send(text)} returnKeyType="send" accessibilityLabel="輸入訊息" testID="ai-input" style={[t.type.body, { flex: 1, height: 44, borderRadius: t.radius.pill, borderWidth: 1, borderColor: t.c.fieldBorder, paddingHorizontal: 16, color: t.c.ink, backgroundColor: t.c.bg }]} />
          <Button icon="send" label="送出" onPress={() => void send(text)} disabled={!text.trim() || busy} testID="ai-send" />
        </View>
      </KeyboardAvoidingView>

      <BottomSheet visible={settings} onClose={() => setSettings(false)} title="助手設定" testID="ai-settings">
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>本機 Gemini Nano</Text>
        <Text style={[t.type.control, { color: t.c.ink2 }]} testID="ai-status">狀態：{STATUS_LABEL[ai.status]}{ai.model ? `（${ai.model}）` : ''}</Text>
        {ai.progress ? <Text style={[t.type.caption, { color: t.c.muted }]}>已下載 {Math.round((ai.progress.done / Math.max(1, ai.progress.total)) * 100)}%</Text> : null}
        {ai.error ? <Text style={[t.type.caption, { color: t.c.danger }]}>{ai.error}</Text> : null}
        {ai.status === 'downloadable' ? <Button label="下載 Gemini Nano" onPress={() => void ai.download()} testID="ai-download" /> : null}
        {ai.status === 'missing' ? <Text style={[t.type.caption, { color: t.c.muted }]}>網頁版、iPhone 與 Expo Go 沒有本機模型，會使用內建規則解析，一樣不會送出資料。</Text> : null}
        {ai.status === 'unavailable' ? <Text style={[t.type.caption, { color: t.c.muted }]}>需要支援 Gemini Nano 的 Android 手機（AICore）。不支援時使用內建規則。</Text> : null}
        <Text style={[t.type.bodyStrong, { color: t.c.ink, marginTop: t.space[2] }]}>解析方式</Text>
        <SegmentedControl value={mode} onChange={(v) => { setMode(v); void persist.write('assistant.mode', v); }} options={[{ value: 'auto', label: '優先本機 Gemini' }, { value: 'rules', label: '只用內建規則' }]} testID="ai-mode" />
        <Text style={[t.type.caption, { color: t.c.muted }]}>兩種方式都在手機上處理，產生同一種確認卡片。本機模型失敗（逾時、格式錯誤）時自動改用內建規則。</Text>
        <Button label="清除對話紀錄" variant="danger-outline" size="sm" onPress={() => { save([]); setSettings(false); toast.show({ message: '已清除對話紀錄' }); }} testID="ai-clear" />
      </BottomSheet>
    </SafeAreaView>
  );
}
