import { ONLINE_PROVIDERS, analysisSystemPrompt, todayTaipei, type OnlineConfig } from '@home/shared';
import * as Crypto from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Switch, Text, TextInput, View, type ScrollViewInstance, type TextInputInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, BottomSheet, Button, Chip, ConfirmCard, ConfirmDialog, SegmentedControl, useToast, type ConfirmField } from '../components';
import { CARD_TITLE, cardEffects, confirmCard, ENGINE_LABEL, respond, understand, type Card, type CardFields, type ChatMessage, type EngineMode, type OnlineModel } from '../data/assistant';
import { ACCESS_KEY, deviceModelEnabled, type AccessChoices } from '../data/access';
import { analysisSummary } from '../data/analysis';
import { onSharedIn, setReceiptDraft, setScanCodes, takeSharedIn } from '../data/handoff';
import { analyzePhoto } from '../data/photoPipeline';
import { makePhotoCache } from '../data/photoCache';
import { recognizeText, scanCodes } from '../data/deviceOcr';
import { isModuleOn } from '../data/modules';
import { parseOdometerCommand, vehicles } from '../data/vehicle';
import { collectOnlineForbidden, guardOnlineCall } from '../data/onlineScope';
import { callOnline, DEFAULT_ONLINE, loadOnline, loadSharedOnline, onlineReady, photoForModel, type OnlineSettings } from '../data/onlineModel';
import { onKeyShareChange } from '../data/keyShare';
import { pickPhoto } from '../data/pickPhoto';
import { OnlineModelSettings } from '../features/OnlineModelSettings';
import { SharedKeyNotice } from '../features/keyShare/SharedKeyNotice';
import { persist } from '../data/persist';
import { useSession } from '../data/session';
import { STATUS_LABEL, useLocalAi } from '../features/useLocalAi';
import { useTheme } from '../theme';
import { Icon } from '../components/Icon';
import { useVoiceStatus, useWakeSetting, voice } from '../features/voice';
import { intentModule, lockName, type LockKey } from '../data/moduleLock';
import { useModuleLocks } from '../features/AppLock';
import { ModuleUnlockSheet } from '../features/ModuleLock';

const SUGGEST = ['衛生紙還剩幾包？', '用了 2 包衛生紙', '昨天在全聯買了洗衣精 199 元', '冷氣清洗好了，花了 1800'];
const MAX = 200;

/** 照片辨識結果快取（只在這台裝置） */
const photoCache = makePhotoCache(persist);
const sha256 = (data: string) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, data);

/** AI 助手：本機 Gemini → 內建規則 → 線上模型；寫入前一律以確認卡片讓使用者確認 */
export default function Assistant() {
  const t = useTheme();
  const toast = useToast();
  const router = useRouter();
  const { sync, me, household, mutate } = useSession();
  const ai = useLocalAi();
  // #94：問題用到上鎖且還沒解鎖的模組時，先要求解鎖
  const { hidden } = useModuleLocks();
  const [unlockFor, setUnlockFor] = useState<ChatMessage | null>(null);
  const [mode, setMode] = useState<EngineMode>('auto');
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, { field: string; error: string }>>({});
  const [settings, setSettings] = useState(false);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [online, setOnline] = useState<OnlineSettings>(DEFAULT_ONLINE);
  const [access, setAccess] = useState<Partial<AccessChoices> | null>(null);
  const deviceModel = deviceModelEnabled(access);
  const msgsRef = useRef<ChatMessage[]>([]);
  const scroll = useRef<ScrollViewInstance>(null);
  const input = useRef<TextInputInstance>(null);
  // 桌面小工具與 App 捷徑：?action=photo 直接開相機、?action=type 聚焦輸入
  // 喚醒詞：?q=指令 直接送出；?voice=1 接續聆聽（at 讓同一句話再喊一次也會觸發）
  const { action, q: voiceQ, voice: voiceFollow, at: voiceAt } = useLocalSearchParams<{ action?: string; q?: string; voice?: string; at?: string }>();
  const voiceStatus = useVoiceStatus();
  // #57：喚醒只用手機上的離線辨識；開啟前先說明
  const [wakeConfirm, setWakeConfirm] = useState(false);
  const wakeOffline = voice.wakeAvailable();
  const [wakeOn, setWakeOn] = useWakeSetting();
  const dictating = voiceStatus.kind === 'dictate';
  const key = household && me ? `assistant.${household.id}.${me.id}` : null;

  // 對話只存在這台裝置（不同步給家人）
  useEffect(() => {
    if (!key) return;
    void persist.read<ChatMessage[]>(key).then((m) => m && setMsgs(m));
    void persist.read<EngineMode>('assistant.mode').then((m) => m && setMode(m));
  }, [key]);
  useEffect(() => { void loadOnline().then(setOnline); void persist.read<AccessChoices>(ACCESS_KEY).then(setAccess).catch(() => 0); }, []);
  // #93 家人分享的線上模型金鑰：自己的沒設定才用
  const [sharedOnline, setSharedOnline] = useState<OnlineSettings | null>(null);
  useEffect(() => { const load = () => void loadSharedOnline().then(setSharedOnline).catch(() => setSharedOnline(null)); load(); return onKeyShareChange(load); }, []);
  const effOnline = onlineReady(online) ? online : sharedOnline && onlineReady(sharedOnline) ? sharedOnline : online;
  const save = (next: ChatMessage[]) => {
    const trimmed = next.slice(-MAX);
    msgsRef.current = trimmed;
    setMsgs(trimmed);
    if (key) void persist.write(key, trimmed);
  };
  useEffect(() => { msgsRef.current = msgs; }, [msgs]);
  const append = (m: Omit<ChatMessage, 'id' | 'at'>) => { const full = { id: Crypto.randomUUID(), at: new Date().toISOString(), ...m }; save([...msgsRef.current, full]); return full; };
  const patch = (id: string, p: Partial<ChatMessage>) => save(msgsRef.current.map((m) => (m.id === id ? { ...m, ...p } : m)));
  // issue 112（§8）：送出前一律過濾親友圈資料、家人分享的金鑰與其他金鑰、目前位置
  const onlineModel: OnlineModel | null = onlineReady(effOnline) ? { config: effOnline, call: guardOnlineCall((c: OnlineConfig, r) => callOnline({ ...c, boundHost: effOnline.boundHost }, r), () => collectOnlineForbidden(sync, household?.id ?? null)) } : null;
  const providerName = onlineModel ? ONLINE_PROVIDERS[effOnline.provider].name : null;
  useEffect(() => { setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50); }, [msgs.length]);

  const send = async (input: string) => {
    const q = input.trim();
    if (!q || busy) return;
    setText('');
    setBusy(true);
    append({ role: 'user', text: q });
    const today = todayTaipei();
    // 車輛快速里程（「家用車 48500」）：開快速里程面板讓使用者確認後才寫入
    await answer(q, hidden);
    setBusy(false);
  };
  /** 依問題回覆；用到上鎖模組的資料時先要求解鎖（不查、不回答內容） */
  const answer = async (q: string, locked: Set<LockKey>) => {
    const today = todayTaipei();
    const odo = isModuleOn(sync, 'vehicle') ? parseOdometerCommand(q, vehicles(sync)) : null;
    if (odo) {
      if (locked.has('vehicle')) return askUnlock('vehicle', q);
      append({ role: 'assistant', engine: 'rules', text: `把「${odo.name}」里程更新為 ${odo.km.toLocaleString('en-US')} km？開啟快速里程確認後才會寫入。`, link: { label: '確認里程', href: `/vehicle?action=odometer&vehicle=${odo.vehicleId}&km=${odo.km}` } });
      return;
    }
    const u = await understand(q, sync, today, mode, deviceModel ? ai.engine : null, 8000, mode === 'rules' ? null : onlineModel, { hideItems: locked.has('inventory') });
    const mod = intentModule(u.intent);
    if (mod && locked.has(mod)) return askUnlock(mod, q);
    const reply = respond(sync, u.intent, today, { onlineProvider: mode === 'rules' ? null : providerName, question: q, summary: u.intent.intent === 'needs_cloud' && onlineModel ? analysisSummary(sync, today) : undefined });
    append({ role: 'assistant', engine: u.engine, note: u.note, provider: u.provider, ...reply });
  };
  const askUnlock = (mod: LockKey, q: string) => {
    append({ role: 'assistant', engine: 'rules', text: `這個問題會用到「${lockName(mod)}」的資料，${lockName(mod)}已上鎖。解鎖後再回答。`, locked: { module: mod, question: q, state: 'pending' } });
  };
  const afterUnlock = async (m: ChatMessage) => {
    setUnlockFor(null);
    if (!m.locked) return;
    patch(m.id, { locked: { ...m.locked, state: 'done' } });
    if (!m.locked.question) { append({ role: 'assistant', text: '已解鎖，請再傳一次照片。' }); return; }
    setBusy(true);
    const rest = new Set(hidden);
    rest.delete(m.locked.module as LockKey);
    await answer(m.locked.question, rest);
    setBusy(false);
  };

  /** 分析問題：使用者同意後才送出彙總 */
  const answerConsent = async (m: ChatMessage, ok: boolean) => {
    if (!m.consent || m.consent.state !== 'pending') return;
    patch(m.id, { consent: { ...m.consent, state: ok ? 'sent' : 'declined' } });
    if (!ok) { append({ role: 'assistant', text: '好的，沒有送出。可以到報表頁看趨勢與提示。', link: { label: '前往報表', href: '/ledger/report' } }); return; }
    if (!onlineModel) return;
    setBusy(true);
    try {
      const text = await onlineModel.call(onlineModel.config, { system: analysisSystemPrompt(), text: `問題：${m.consent.question}\n\n彙總：\n${m.consent.summary}`, maxTokens: 600 });
      append({ role: 'assistant', text: text.trim(), engine: 'online', provider: providerName ?? undefined, note: '已傳送彙總數字' });
    } catch (e) {
      append({ role: 'assistant', text: `${(e as Error).message}。` });
    }
    setBusy(false);
  };

  /** 照片：能在手機上做的先做（條碼 → 文字辨識 → 只送文字），最後才送照片；結果一律先產生確認 */
  const sendPhoto = async (uri: string) => {
    if (busy) return;
    append({ role: 'user', text: '（照片）', photo: uri });
    if (hidden.has('inventory')) { askUnlock('inventory', ''); return; }
    setBusy(true);
    const today = todayTaipei();
    try {
      const r = await analyzePhoto(sync, uri, today, { scanCodes, recognizeText, online: onlineModel, photoForModel, cache: photoCache, hash: sha256 }, providerName ?? undefined);
      if (r.kind === 'invoice') {
        // 電子發票：交給掃描頁的發票確認（與掃描 QR 相同流程）
        append({ role: 'assistant', text: '讀到電子發票 QR Code，開啟發票確認。', engine: 'device', note: '讀取條碼，沒有傳送資料', link: { label: '開啟發票確認', href: '/scan' } });
        setScanCodes(r.codes);
        router.push('/scan');
      } else {
        append({ role: 'assistant', ...r.message });
        if (r.kind === 'needsOnline' && !onlineModel && !r.message.engine) setSettings(true);
      }
    } catch (e) {
      append({ role: 'assistant', text: `${(e as Error).message}。` });
    }
    setBusy(false);
  };
  const choosePhoto = async (source: 'camera' | 'library') => {
    setPhotoSheet(false);
    const ph = await pickPhoto(source);
    if (ph) void sendPhoto(ph.uri);
  };

  /** 語音輸入：說的話先填進輸入框，說完自動送出 */
  const listen = (followUp = false) => {
    if (busy) return;
    voice.dictate({
      onPartial: setText,
      onFinal: (said) => { setText(''); void send(said); },
      onNothing: () => setText(''),
    }, { followUp });
  };
  useEffect(() => {
    if (!voiceAt || !key) return;
    if (voiceQ) void send(voiceQ);
    else if (voiceFollow) listen(true);
  }, [voiceAt, key]); // eslint-disable-line react-hooks/exhaustive-deps
  // 離開助手時停止語音輸入
  useEffect(() => () => voice.cancelDictation(), []);

  useEffect(() => {
    if (action === 'type') {
      const t0 = setTimeout(() => input.current?.focus(), 300);
      return () => clearTimeout(t0);
    }
    if (action === 'photo') {
      const t0 = setTimeout(() => void choosePhoto('camera'), 300);
      return () => clearTimeout(t0);
    }
  }, [action]); // eslint-disable-line react-hooks/exhaustive-deps

  // 從其他 App 分享進來的文字或照片
  useEffect(() => {
    const consume = () => {
      const v = takeSharedIn();
      if (!v) return;
      if (v.image) void sendPhoto(v.image.uri);
      else if (v.text) void send(v.text);
    };
    const t0 = setTimeout(consume, 300);
    const off = onSharedIn(() => setTimeout(consume, 100));
    return () => { clearTimeout(t0); off(); };
  }, [effOnline, key]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateCard = (id: string, card: Card) => patch(id, { card });
  const confirm = (m: ChatMessage) => {
    const r = confirmCard(sync, m.card!, m.id);
    if ('error' in r) {
      setErrors({ ...errors, [m.id]: r });
      append({ role: 'assistant', text: `${r.error}，請在卡片上修改後再確認。` });
      return;
    }
    mutate(r.mutation);
    const { [m.id]: _, ...rest } = errors;
    setErrors(rest);
    updateCard(m.id, { ...m.card!, state: 'confirmed', result: r.result });
    // 採購確認後直接開「這次採購」看入庫結果
    if (r.result.href.startsWith('/purchase/')) router.push(r.result.href as never);
    else toast.show({ message: r.result.text });
  };

  const fieldsOf = (m: ChatMessage): ConfirmField[] => {
    const f = m.card!.fields;
    const err = errors[m.id];
    const e = (k: keyof CardFields) => (err?.field === k ? err.error : undefined);
    if (m.card!.kind === 'expiry') {
      return [
        { key: 'item', label: '物品', value: f.item, error: e('item') },
        { key: 'date', label: '有效期限', value: f.date, error: e('date') },
      ];
    }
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

  const engineOk = deviceModel && ai.status === 'available';
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={{ paddingHorizontal: t.space[4] }}>
          <BackHeader title="助手" actions={[{ icon: 'settings', label: '助手設定', onPress: () => setSettings(true) }]} />
          <Pressable accessibilityRole="button" onPress={() => setSettings(true)} testID="ai-engine" style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: t.radius.pill, backgroundColor: engineOk && mode === 'auto' ? t.c.inventoryTint : t.c.surfaceSubtle, marginBottom: t.space[2] }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: (engineOk || onlineModel) && mode === 'auto' ? t.c.inventory : t.c.muted }} />
            <Text style={[t.type.caption, { color: t.c.ink2 }]}>
              {mode === 'rules' ? '內建規則・資料不離開手機' : engineOk ? `本機 Gemini${providerName ? `，看不懂時用 ${providerName}` : '・資料不離開手機'}` : providerName ? `內建規則，看不懂時用 ${providerName}` : `內建規則${deviceModel && ai.status !== 'missing' ? `（Gemini ${STATUS_LABEL[ai.status]}）` : ''}・資料不離開手機`}
            </Text>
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
                {m.photo ? <Image source={{ uri: m.photo }} accessibilityLabel="傳送的照片" style={{ width: 180, height: 180, borderRadius: t.radius.md, marginBottom: 6 }} resizeMode="cover" /> : null}
                {m.photo && m.text === '（照片）' ? null : <Text style={[t.type.body, { color: m.role === 'user' ? t.c.onAccent : t.c.ink }]}>{m.text}</Text>}
                {m.consent ? (
                  m.consent.state === 'pending' ? (
                    <View style={{ gap: t.space[2], marginTop: t.space[2] }}>
                      <Text selectable style={[t.type.caption, { color: t.c.muted }]} testID="ai-consent-summary">{m.consent.summary}</Text>
                      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
                        <View style={{ flex: 1 }}><Button label="不要送出" variant="secondary" size="sm" block onPress={() => void answerConsent(m, false)} testID="ai-consent-no" /></View>
                        <View style={{ flex: 1 }}><Button label="送出並分析" size="sm" block onPress={() => void answerConsent(m, true)} testID="ai-consent-yes" /></View>
                      </View>
                    </View>
                  ) : <Text style={[t.type.caption, { color: t.c.muted, marginTop: 4 }]}>{m.consent.state === 'sent' ? '已送出彙總' : '沒有送出'}</Text>
                ) : null}
                {m.locked ? (
                  m.locked.state === 'pending' ? <View style={{ marginTop: t.space[2] }}><Button label={`解鎖${lockName(m.locked.module as LockKey)}`} icon="key" size="sm" onPress={() => setUnlockFor(m)} testID="ai-unlock" /></View>
                  : <Text style={[t.type.caption, { color: t.c.muted, marginTop: 4 }]}>已解鎖</Text>
                ) : null}
                {m.receipt ? (
                  <View style={{ gap: 4, marginTop: t.space[2] }}>
                    {m.receipt.items.slice(0, 8).map((x, i) => <Text key={i} style={[t.type.caption, { color: t.c.ink2 }]}>・{x.name}{x.quantity != null ? ` ×${x.quantity}${x.unit ?? ''}` : ''}{x.amount != null ? `　NT$ ${x.amount}` : ''}</Text>)}
                    {m.receipt.items.length > 8 ? <Text style={[t.type.caption, { color: t.c.muted }]}>還有 {m.receipt.items.length - 8} 項</Text> : null}
                    <Button label={m.receipt.opened ? '再開一次採購單' : '開啟採購單確認'} icon="receipt" size="sm" onPress={() => { setReceiptDraft(m.receipt!); patch(m.id, { receipt: { ...m.receipt!, opened: true } }); router.push('/purchase-add'); }} testID="ai-receipt-open" />
                  </View>
                ) : null}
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
                  result={m.card.result ? { text: m.card.result.text, linkLabel: m.card.result.href.startsWith('/asset') ? '查看設備' : m.card.result.href.startsWith('/purchase') ? '查看這次採購' : m.card.result.href === '/ledger' ? '查看家計簿' : '查看物品' } : undefined}
                  onOpen={m.card.result ? () => router.push(m.card!.result!.href as never) : undefined}
                />
              ) : null}
              {m.quick?.length ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
                  {m.quick.map((q) => <Chip key={q} label={q} onPress={() => void send(q)} testID={`ai-quick-${q}`} />)}
                </View>
              ) : null}
              {m.engine ? (
                <Text style={[t.type.micro, { color: m.engine === 'rules' ? t.c.muted : t.c.inventory }]} testID="ai-engine-label">
                  {m.engine === 'online' ? `線上模型（${m.provider ?? '已設定的服務'}）・${m.note ?? '已傳送文字'}` : `${ENGINE_LABEL[m.engine]}${m.note ? `（${m.note}）` : ''}`}
                </Text>
              ) : null}
            </View>
          ))}
          {busy ? <Text style={[t.type.caption, { color: t.c.muted }]} testID="ai-busy">思考中…</Text> : null}
          {dictating ? <Text style={[t.type.caption, { color: t.c.inventory }]} testID="ai-listening">在聽，請說…（說完會自動送出）</Text> : null}
          {voiceStatus.kind === 'error' ? <Text style={[t.type.caption, { color: t.c.danger }]} testID="ai-voice-error">{voiceStatus.message}</Text> : null}
        </ScrollView>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], padding: t.space[3], borderTopWidth: 1, borderTopColor: t.c.border, backgroundColor: t.c.surface }}>
          <Pressable accessibilityRole="button" accessibilityLabel="拍照或選照片" onPress={() => setPhotoSheet(true)} disabled={busy} testID="ai-photo"
            style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.surfaceSubtle }}>
            <Icon name="camera" size={22} color={t.c.ink2} />
          </Pressable>
          <TextInput ref={input} value={text} onChangeText={setText} placeholder="例：用了 2 包衛生紙" placeholderTextColor={t.c.muted} onSubmitEditing={() => void send(text)} returnKeyType="send" accessibilityLabel="輸入訊息" testID="ai-input" style={[t.type.body, { flex: 1, minWidth: 0, height: 44, borderRadius: t.radius.pill, borderWidth: 1, borderColor: t.c.fieldBorder, paddingHorizontal: 16, color: t.c.ink, backgroundColor: t.c.bg }]} />
          {voice.present ? (
            <Pressable accessibilityRole="button" accessibilityLabel={dictating ? '說完了' : '用說的'} accessibilityState={{ selected: dictating }} onPress={() => (dictating ? voice.stopDictation() : listen())} disabled={busy} testID="ai-mic"
              style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: dictating ? t.c.inventory : t.c.surfaceSubtle }}>
              <Icon name={dictating ? 'stop' : 'mic'} size={22} color={dictating ? t.c.onAccent : t.c.ink2} />
            </Pressable>
          ) : null}
          <Button icon="send" label="送出" onPress={() => void send(text)} disabled={!text.trim() || busy} testID="ai-send" />
        </View>
        {dictating && !wakeOffline ? <Text style={[t.type.caption, { color: t.c.muted, paddingHorizontal: t.space[3], paddingBottom: t.space[2], backgroundColor: t.c.surface }]} testID="ai-mic-online">這支手機沒有離線語音辨識，這句話會送到手機的語音服務辨識。</Text> : null}
      </KeyboardAvoidingView>
      {unlockFor?.locked ? <ModuleUnlockSheet lockKey={unlockFor.locked.module as LockKey} onClose={() => setUnlockFor(null)} onUnlocked={() => void afterUnlock(unlockFor)} /> : null}

      <BottomSheet visible={settings} onClose={() => setSettings(false)} title="助手設定" testID="ai-settings">
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>本機 Gemini Nano</Text>
        <Text style={[t.type.control, { color: t.c.ink2 }]} testID="ai-status">狀態：{STATUS_LABEL[ai.status]}{ai.model ? `（${ai.model}）` : ''}</Text>
        {ai.progress ? <Text style={[t.type.caption, { color: t.c.muted }]}>已下載 {Math.round((ai.progress.done / Math.max(1, ai.progress.total)) * 100)}%</Text> : null}
        {ai.error ? <Text style={[t.type.caption, { color: t.c.danger }]}>{ai.error}</Text> : null}
        {ai.status === 'downloadable' ? <Button label="下載 Gemini Nano" onPress={() => void ai.download()} testID="ai-download" /> : null}
        {ai.status === 'missing' ? <Text style={[t.type.caption, { color: t.c.muted }]}>網頁版、iPhone 與 Expo Go 沒有本機模型，會使用內建規則解析，一樣不會送出資料。</Text> : null}
        {ai.status === 'unavailable' ? <Text style={[t.type.caption, { color: t.c.muted }]}>需要支援 Gemini Nano 的 Android 手機（AICore）。不支援時使用內建規則。</Text> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
          <View style={{ flex: 1 }}>
            <Text style={[t.type.body, { color: t.c.ink }]}>使用手機上的模型</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>關閉後只用內建規則解析，資料一樣不離開手機</Text>
          </View>
          <Switch value={deviceModel} onValueChange={(v) => { const next = { ...(access ?? {}), aiLocal: v }; setAccess(next); void persist.write(ACCESS_KEY, next); }} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel="使用手機上的模型" testID="ai-device-model" />
        </View>
        {voice.present ? (
          <>
            <View style={{ height: 1, backgroundColor: t.c.divider, marginVertical: t.space[2] }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
              <View style={{ flex: 1 }}>
                <Text style={[t.type.body, { color: t.c.ink }]}>喊「來人啊」叫助手</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>App 開著時聽喚醒詞，可以直接接指令：「來人啊，衛生紙剩兩包」。只用手機上的離線辨識，聲音不離開手機；App 到背景就停止收音。</Text>
                {!wakeOffline ? <Text style={[t.type.caption, { color: t.c.warning }]} testID="ai-wake-offline">這支手機沒有離線語音辨識，不能開喚醒（可以在系統設定下載離線語音）。麥克風鍵仍可使用。</Text> : null}
              </View>
              <Switch value={wakeOn} disabled={!wakeOffline && !wakeOn} onValueChange={(v) => { if (v) setWakeConfirm(true); else void setWakeOn(false); }} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel="喊來人啊叫助手" testID="ai-wake" />
            </View>
            {wakeOn && !voice.available() ? <Text style={[t.type.caption, { color: t.c.warning }]}>這支手機沒有可用的語音辨識服務。</Text> : null}
          </>
        ) : null}
        <View style={{ height: 1, backgroundColor: t.c.divider, marginVertical: t.space[2] }} />
        {!onlineReady(online) && sharedOnline ? <SharedKeyNotice service="ai" usedBy={(sharedOnline as OnlineSettings & { sharedBy?: string }).sharedBy} /> : null}
        <OnlineModelSettings value={online} onChange={setOnline} />
        <View style={{ height: 1, backgroundColor: t.c.divider, marginVertical: t.space[2] }} />
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>解析方式</Text>
        <SegmentedControl value={mode} onChange={(v) => { setMode(v); void persist.write('assistant.mode', v); }} options={[{ value: 'auto', label: '自動' }, { value: 'rules', label: '只用內建規則' }]} testID="ai-mode" />
        <Text style={[t.type.caption, { color: t.c.muted }]}>自動：本機 Gemini → 內建規則 → 線上模型（有開啟、且規則看不懂才用），都產生同一種確認卡片。內建規則看得懂的句子不會送出。「只用內建規則」完全不送出資料，也不能辨識照片。</Text>
        <Button label="清除對話紀錄" variant="danger-outline" size="sm" onPress={() => { save([]); void photoCache.clear(); setSettings(false); toast.show({ message: '已清除對話紀錄' }); }} testID="ai-clear" />
      </BottomSheet>

      <BottomSheet visible={photoSheet} onClose={() => setPhotoSheet(false)} title="辨識照片" testID="ai-photo-sheet">
        <Text style={[t.type.caption, { color: t.c.muted }]}>收據會帶入採購單、效期標籤會補上有效期限、商品照片會問你要記什麼。照片縮小後送到{providerName ? ` ${providerName}` : '線上模型'}辨識，確認後才寫入。</Text>
        <Button label="拍照" icon="camera" block onPress={() => void choosePhoto('camera')} testID="ai-photo-camera" />
        <Button label="從相簿選擇" icon="photo" variant="outline" block onPress={() => void choosePhoto('library')} testID="ai-photo-library" />
      </BottomSheet>
    <ConfirmDialog
        visible={wakeConfirm}
        title="開啟「來人啊」喚醒？"
        message="App 開著的時候，麥克風會一直聽有沒有人喊「來人啊」。聲音只在手機上用離線辨識，不會送出、也不存檔；App 到背景就停止收音。"
        confirmLabel="開啟"
        onConfirm={() => { setWakeConfirm(false); void setWakeOn(true).then((ok) => { if (!ok) toast.show({ message: '沒有麥克風權限，無法開啟' }); }); }}
        onCancel={() => setWakeConfirm(false)}
      />
      </SafeAreaView>
  );
}
