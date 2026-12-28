import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance, type TextInputInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, BottomSheet, Button, Chip, ConfirmDialog, SegmentedControl, useToast, Toggle } from '../components';
import { Icon } from '../components/Icon';
import { onlineReady, type OnlineSettings } from '../data/onlineModel';
import { pickPhoto } from '../data/pickPhoto';
import { type LockKey } from '../data/moduleLock';
import { ChatMessageView } from '../features/ChatMessageView';
import { SharedKeyNotice } from '../features/keyShare/SharedKeyNotice';
import { ModuleUnlockSheet } from '../features/ModuleLock';
import { OnlineModelSettings } from '../features/OnlineModelSettings';
import { PersonaSettingsSection } from '../features/PersonaSettings';
import { PhoneSettingsSection } from '../features/PhoneSettingsSection';
import { SecuritySettingsSection } from '../features/SecuritySettingsSection';
import { phoneSupported } from '../data/phoneSettings';
import { useAssistantChat } from '../features/useAssistantChat';
import { STATUS_LABEL } from '../features/useLocalAi';
import { useVoiceStatus, useWakeSetting, voice } from '../features/voice';
import { useTheme } from '../theme';

const SUGGEST = ['衛生紙還剩幾包？', '用了 2 包衛生紙', '昨天在全聯買了洗衣精 199 元', '午餐 120', '週六 10 點帶小明打疫苗', '明天會下雨嗎'];

/** AI 助手全頁對話（＃107：「來人」面板上拉後的全頁）：本機 Gemini → 內建規則 → 線上模型；寫入前一律以確認卡片讓使用者確認 */
export default function Assistant() {
  const t = useTheme();
  const toast = useToast();
  const router = useRouter();
  const chat = useAssistantChat();
  const { msgs, busy, mode, setMode, deviceModel, ai, online, setOnline, sharedOnline, onlineModel, providerName, unlockFor, setUnlockFor } = chat;
  const [text, setText] = useState('');
  const [settings, setSettings] = useState(false);
  const [photoSheet, setPhotoSheet] = useState(false);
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
  useEffect(() => { setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50); }, [msgs.length]);

  const send = (q: string) => { setText(''); return chat.send(q); };
  const sendPhoto = async (uri: string) => { const r = await chat.sendPhoto(uri); if (r.needsSettings) setSettings(true); };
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
    if (!voiceAt || !chat.loaded) return;
    if (voiceQ) void send(voiceQ);
    else if (voiceFollow) listen(true);
  }, [voiceAt, chat.loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  // 離開助手時停止語音輸入
  useEffect(() => () => voice.cancelDictation(), []);

  useEffect(() => {
    if (action === 'type') {
      const t0 = setTimeout(() => input.current?.focus(), 300);
      return () => clearTimeout(t0);
    }
    if (action === 'settings') { setSettings(true); return; }
    if (action === 'photo') {
      const t0 = setTimeout(() => void choosePhoto('camera'), 300);
      return () => clearTimeout(t0);
    }
  }, [action]); // eslint-disable-line react-hooks/exhaustive-deps

  const engineOk = deviceModel && ai.status === 'available';
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={{ paddingHorizontal: t.space[4], paddingTop: t.space[6] }}>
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
          {msgs.map((m) => <ChatMessageView key={m.id} m={m} chat={chat} go={(h) => router.push(h as never)} />)}
          {busy ? <Text style={[t.type.caption, { color: t.c.muted }]} testID="ai-busy">思考中…</Text> : null}
          {dictating ? <Text style={[t.type.caption, { color: t.c.inventory }]} testID="ai-listening">在聽，請說…（說完會自動送出）</Text> : null}
          {voiceStatus.kind === 'error' ? <Text style={[t.type.caption, { color: t.c.danger }]} testID="ai-voice-error">{voiceStatus.message}</Text> : null}
        </ScrollView>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], padding: t.space[3], borderTopWidth: 1, borderTopColor: t.c.border, backgroundColor: t.c.surface }}>
          {/* 對話框：相機在左、語音在右，都放在輸入框上 */}
          <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', height: 44, borderRadius: t.radius.pill, borderWidth: 1, borderColor: dictating ? t.c.inventory : t.c.fieldBorder, backgroundColor: t.c.bg, paddingHorizontal: 4 }}>
            <Pressable accessibilityRole="button" accessibilityLabel="拍照或選照片" onPress={() => setPhotoSheet(true)} disabled={busy} testID="ai-photo"
              style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="camera" size={20} color={t.c.ink2} />
            </Pressable>
            <TextInput ref={input} value={text} onChangeText={setText} placeholder="例：用了 2 包衛生紙" placeholderTextColor={t.c.muted} onSubmitEditing={() => void send(text)} returnKeyType="send" accessibilityLabel="輸入訊息" testID="ai-input" style={[t.type.body, { flex: 1, minWidth: 0, height: 42, paddingHorizontal: 6, color: t.c.ink }]} />
            {voice.present ? (
              <Pressable accessibilityRole="button" accessibilityLabel={dictating ? '說完了' : '用說的'} accessibilityState={{ selected: dictating }} onPress={() => (dictating ? voice.stopDictation() : listen())} disabled={busy} testID="ai-mic"
                style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: dictating ? t.c.inventory : 'transparent' }}>
                <Icon name={dictating ? 'stop' : 'mic'} size={20} color={dictating ? t.c.onAccent : t.c.ink2} />
              </Pressable>
            ) : null}
          </View>
          <Button icon="send" label="送出" onPress={() => void send(text)} disabled={!text.trim() || busy} testID="ai-send" />
        </View>
        {dictating && !wakeOffline ? <Text style={[t.type.caption, { color: t.c.muted, paddingHorizontal: t.space[3], paddingBottom: t.space[2], backgroundColor: t.c.surface }]} testID="ai-mic-online">這支手機沒有離線語音辨識，這句話會送到手機的語音服務辨識。</Text> : null}
      </KeyboardAvoidingView>
      {unlockFor?.locked ? <ModuleUnlockSheet lockKey={unlockFor.locked.module as LockKey} onClose={() => setUnlockFor(null)} onUnlocked={() => void chat.afterUnlock(unlockFor)} /> : null}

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
          <Toggle value={deviceModel} onValueChange={(v) => chat.setAccess({ ...(chat.access ?? {}), aiLocal: v })} accessibilityLabel="使用手機上的模型" testID="ai-device-model" />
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
              <Toggle value={wakeOn} disabled={!wakeOffline && !wakeOn} onValueChange={(v) => { if (v) setWakeConfirm(true); else void setWakeOn(false); }} accessibilityLabel="喊來人啊叫助手" testID="ai-wake" />
            </View>
            {wakeOn && !voice.available() ? <Text style={[t.type.caption, { color: t.c.warning }]}>這支手機沒有可用的語音辨識服務。</Text> : null}
          </>
        ) : null}
        <View style={{ height: 1, backgroundColor: t.c.divider, marginVertical: t.space[2] }} />
        {!onlineReady(online) && sharedOnline ? <SharedKeyNotice service="ai" usedBy={(sharedOnline as OnlineSettings & { sharedBy?: string }).sharedBy} /> : null}
        <PersonaSettingsSection />
        {phoneSupported() ? (
          <>
            <View style={{ height: 1, backgroundColor: t.c.divider, marginVertical: t.space[2] }} />
            <PhoneSettingsSection />
            <View style={{ height: 1, backgroundColor: t.c.divider, marginVertical: t.space[2] }} />
            <SecuritySettingsSection show={toast.show} />
          </>
        ) : null}
        <View style={{ height: 1, backgroundColor: t.c.divider, marginVertical: t.space[2] }} />
        <OnlineModelSettings value={online} onChange={setOnline} />
        <View style={{ height: 1, backgroundColor: t.c.divider, marginVertical: t.space[2] }} />
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>解析方式</Text>
        <SegmentedControl value={mode} onChange={setMode} options={[{ value: 'auto', label: '自動' }, { value: 'rules', label: '只用內建規則' }]} testID="ai-mode" />
        <Text style={[t.type.caption, { color: t.c.muted }]}>自動：本機 Gemini → 內建規則 → 線上模型（有開啟、且規則看不懂才用），都產生同一種確認卡片。內建規則看得懂的句子不會送出。「只用內建規則」完全不送出資料，也不能辨識照片。</Text>
        <Button label="清除對話紀錄" variant="danger-outline" size="sm" onPress={() => { chat.clear(); setSettings(false); toast.show({ message: '已清除對話紀錄' }); }} testID="ai-clear" />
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
