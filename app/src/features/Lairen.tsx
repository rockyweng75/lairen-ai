import { quickCommandsFor, todayTaipei, type IntentModule, type QuickCommand } from '@home/shared';
import { usePathname, useRouter } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, Text, TextInput, View, type TextInputInstance } from 'react-native';
import { BottomSheet, Button, Chip, TOAST_DURATION_MS, ToastView, type ToastOptions } from '../components';
import { Icon, type IconName } from '../components/Icon';
import { onSharedIn, takeSharedIn } from '../data/handoff';
import { contextFromPath, EMPTY_RECENT, hitKindLabel, itemSuggestions, pushRecent, RECENT_KEY, routeInput, searchAll, togglePin, visibleRecent, type RecentState } from '../data/lairen';
import { isModuleOn } from '../data/modules';
import type { LockKey } from '../data/moduleLock';
import { persist } from '../data/persist';
import { pickPhoto } from '../data/pickPhoto';
import { useSession } from '../data/session';
import { useTheme } from '../theme';
import { ChatMessageView } from './ChatMessageView';
import { ModuleUnlockSheet } from './ModuleLock';
import { useAssistantChat } from './useAssistantChat';
import { useVoiceStatus, voice } from './voice';

/**
 * ＃107「來人」統一入口：底部中間按鈕、喚醒詞、分享進來、掃描與補登頁的照片、桌面小工具都開同一個半頁面板。
 * 萬用輸入列即時分成「快速指令」「搜尋結果」「問來人」「最近」；AI 確認卡在面板內確認寫入（mutations、可復原）；
 * 「全頁對話」開現有的 /assistant（同一份對話）。
 */
export interface LairenOpen {
  /** 帶入輸入列的文字 */
  text?: string;
  /** 帶入後直接送出（喚醒詞接指令） */
  send?: boolean;
  /** 開啟後直接聆聽（只喊喚醒詞、按住中間按鈕） */
  voice?: boolean;
  /** 開啟後直接開相機或相簿 */
  photo?: 'camera' | 'library';
  /** 有分享進來的文字或照片（handoff.setSharedIn）時一併處理 */
  shared?: boolean;
}

interface LairenApi { open: (o?: LairenOpen) => void; close: () => void; visible: boolean; request: (LairenOpen & { at: number }) | null }
const Ctx = createContext<LairenApi>({ open: () => {}, close: () => {}, visible: false, request: null });
export const useLairen = () => useContext(Ctx);

export function LairenProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<(LairenOpen & { at: number }) | null>(null);
  const open = useCallback((o: LairenOpen = {}) => setRequest({ ...o, at: Date.now() }), []);
  const close = useCallback(() => setRequest(null), []);
  // 分享進來（ShareIn）：不論從哪裡設定，都開面板處理
  useEffect(() => onSharedIn(() => setRequest({ shared: true, at: Date.now() })), []);
  const api = useMemo(() => ({ open, close, visible: !!request, request }), [open, close, request]);
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

const QUICK_ICON: Record<string, IconName> = { ledger: 'wallet', items: 'items', shopping: 'shopping', scan: 'barcode', vehicle: 'fuel', plans: 'calendar', life: 'weather' };

/** 掛在根版面（session ready 後）：面板本體 */
export function LairenHost() {
  const { request, close } = useLairen();
  if (!request) return null;
  return <LairenPanel key={request.at} request={request} onClose={close} />;
}

function LairenPanel({ request, onClose }: { request: LairenOpen & { at: number }; onClose: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const { sync } = useSession();
  const [toast, setToast] = useState<(ToastOptions & { key: number }) | null>(null);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), TOAST_DURATION_MS);
    return () => clearTimeout(id);
  }, [toast]);
  const go = (href: string) => { onClose(); router.push(href as never); };
  // 面板是 Modal，Toast 會被蓋住：改用面板內的提示列（一樣完成式＋復原）
  const chat = useAssistantChat({ onNavigate: go, show: (o) => setToast({ ...o, key: Date.now() }) });
  const { hidden } = chat;
  const [text, setText] = useState(request.text ?? '');
  const [ctx, setCtx] = useState(() => contextFromPath(pathname));
  const [recent, setRecent] = useState<RecentState>(EMPTY_RECENT);
  const [startCount, setStartCount] = useState<number | null>(null);
  const [photoOpen, setPhotoOpen] = useState(false);
  const input = useRef<TextInputInstance>(null);
  const voiceStatus = useVoiceStatus();
  const dictating = voiceStatus.kind === 'dictate';
  const today = todayTaipei();
  const enabled = (m: IntentModule) => isModuleOn(sync, m);
  const allowed = (m: IntentModule) => enabled(m) && !hidden.has(m as LockKey);

  useEffect(() => { void persist.read<RecentState>(RECENT_KEY).then((r) => r && setRecent(r)).catch(() => 0); }, []);
  // 這次開面板之後的對話（之前的在全頁對話看）
  useEffect(() => { if (chat.loaded && startCount === null) setStartCount(chat.msgs.length); }, [chat.loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveRecent = (next: RecentState) => { setRecent(next); void persist.write(RECENT_KEY, next).catch(() => 0); };

  const ask = async (q: string) => {
    const s = q.trim();
    if (!s) return;
    setText('');
    saveRecent(pushRecent(recent, s));
    await chat.send(s);
  };
  const listen = () => {
    if (chat.busy) return;
    voice.dictate({ onPartial: setText, onFinal: (said) => { setText(''); void ask(said); }, onNothing: () => setText('') }, { followUp: true });
  };
  const choosePhoto = async (source: 'camera' | 'library') => {
    setPhotoOpen(false);
    const ph = await pickPhoto(source);
    if (ph) await chat.sendPhoto(ph.uri);
  };

  // 開啟時的動作：帶入文字送出、聆聽、照片、分享進來
  useEffect(() => {
    if (!chat.loaded) return;
    const t0 = setTimeout(() => {
      if (request.shared) {
        const v = takeSharedIn();
        if (v?.image) void chat.sendPhoto(v.image.uri);
        else if (v?.text) void ask(v.text);
      } else if (request.send && request.text) void ask(request.text);
      else if (request.voice && voice.present) listen();
      else if (request.photo) void choosePhoto(request.photo);
      else input.current?.focus();
    }, 250);
    return () => clearTimeout(t0);
  }, [chat.loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => voice.cancelDictation(), []);

  const hits = useMemo(() => searchAll(sync, text, { hidden, enabled }), [sync, text, hidden]); // eslint-disable-line react-hooks/exhaustive-deps
  const sections = routeInput(text, hits.length, today);
  const q = text.trim();
  const quick = quickCommandsFor(ctx?.ctx ?? null, allowed).filter((c) => !q || c.label.includes(q) || (c.prefill ?? '').includes(q)).slice(0, 8);
  const suggestions = ctx?.itemId && allowed('inventory') ? itemSuggestions(sync, ctx.itemId) : [];
  const recentList = visibleRecent(recent, hidden, today);
  const convo = startCount === null ? [] : chat.msgs.slice(startCount);

  const runQuick = (c: QuickCommand) => {
    if (c.href) { go(c.href); return; }
    setText(c.prefill ?? '');
    input.current?.focus();
  };

  const label = (s: string) => <Text style={[t.type.label, { color: t.c.ink2 }]}>{s}</Text>;
  const block: Record<string, ReactNode> = {
    quick: (quick.length || suggestions.length) ? (
      <View key="quick" style={{ gap: t.space[2] }} testID="lairen-quick">
        {label('快速指令')}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {suggestions.map((s) => <Chip key={s} label={s} icon="assistant" onPress={() => void ask(s)} testID={`lairen-suggest-${s}`} />)}
          {quick.map((c) => <Chip key={c.key} label={c.label} icon={QUICK_ICON[c.icon] ?? 'assistant'} onPress={() => runQuick(c)} testID={`lairen-quick-${c.key}`} />)}
        </View>
      </View>
    ) : null,
    search: hits.length ? (
      <View key="search" style={{ gap: t.space[1] }} testID="lairen-search">
        {label('搜尋結果')}
        {hits.map((h) => (
          <Pressable key={h.key} accessibilityRole="button" onPress={() => go(h.href)} testID={`lairen-hit-${h.kind}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.touch, paddingHorizontal: t.space[3], borderRadius: t.radius.lg, backgroundColor: t.c.surface, borderWidth: 1, borderColor: t.c.border }}>
            <Text style={[t.type.micro, { color: t.c.muted, width: 32 }]}>{hitKindLabel(h.kind)}</Text>
            <View style={{ flex: 1 }}>
              <Text style={[t.type.body, { color: t.c.ink }]} numberOfLines={1}>{h.title}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1}>{h.sub}</Text>
            </View>
            <Icon name="forward" size={18} color={t.c.muted} />
          </Pressable>
        ))}
      </View>
    ) : null,
    ask: q ? (
      <Pressable key="ask" accessibilityRole="button" onPress={() => void ask(q)} disabled={chat.busy} testID="lairen-ask" style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: t.size.touch, paddingHorizontal: t.space[3], borderRadius: t.radius.lg, backgroundColor: t.accentTint }}>
        <Icon name="assistant" size={20} color={t.accent} />
        <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]} numberOfLines={2}>問來人：「{q}」</Text>
      </Pressable>
    ) : null,
    recent: recentList.length ? (
      <View key="recent" style={{ gap: t.space[2] }} testID="lairen-recent">
        {label('最近（長按釘選）')}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {recentList.map((r) => <Chip key={r.text} label={r.text} icon={r.pinned ? 'star' : 'history'} selected={r.pinned} onPress={() => void ask(r.text)} onLongPress={() => saveRecent(togglePin(recent, r.text))} testID={`lairen-recent-${r.text}`} />)}
        </View>
      </View>
    ) : null,
  };

  return (
    <>
      <BottomSheet
        visible
        onClose={onClose}
        title="來人"
        testID="lairen-panel"
        footer={(
          <View style={{ gap: t.space[2] }}>
            {photoOpen ? (
              <View style={{ flexDirection: 'row', gap: t.space[2] }}>
                <View style={{ flex: 1 }}><Button label="拍照" icon="camera" size="sm" block onPress={() => void choosePhoto('camera')} testID="lairen-photo-camera" /></View>
                <View style={{ flex: 1 }}><Button label="從相簿選擇" icon="photo" variant="outline" size="sm" block onPress={() => void choosePhoto('library')} testID="lairen-photo-library" /></View>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
              <Pressable accessibilityRole="button" accessibilityLabel="拍照或選照片" onPress={() => setPhotoOpen(!photoOpen)} disabled={chat.busy} testID="lairen-photo" style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.surfaceSubtle }}>
                <Icon name="camera" size={22} color={t.c.ink2} />
              </Pressable>
              <TextInput ref={input} value={text} onChangeText={setText} placeholder="搜尋、記一筆，或問來人" placeholderTextColor={t.c.muted} onSubmitEditing={() => void ask(text)} returnKeyType="send" accessibilityLabel="輸入搜尋或指令" testID="lairen-input" style={[t.type.body, { flex: 1, minWidth: 0, height: 44, borderRadius: t.radius.pill, borderWidth: 1, borderColor: t.c.fieldBorder, paddingHorizontal: 16, color: t.c.ink, backgroundColor: t.c.bg }]} />
              {voice.present ? (
                <Pressable accessibilityRole="button" accessibilityLabel={dictating ? '說完了' : '用說的'} accessibilityState={{ selected: dictating }} onPress={() => (dictating ? voice.stopDictation() : listen())} disabled={chat.busy} testID="lairen-mic" style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: dictating ? t.accent : t.c.surfaceSubtle }}>
                  <Icon name={dictating ? 'stop' : 'mic'} size={22} color={dictating ? t.c.onAccent : t.c.ink2} />
                </Pressable>
              ) : null}
              <Button icon="send" label="送出" onPress={() => void ask(text)} disabled={!q || chat.busy} testID="lairen-send" />
            </View>
          </View>
        )}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
          {ctx ? <Chip label={`情境：${ctx.label}`} icon="close" onPress={() => setCtx(null)} testID="lairen-context" /> : null}
          <View style={{ flex: 1 }} />
          <Button label="全頁對話" icon="open" variant="secondary" size="sm" onPress={() => go('/assistant')} testID="lairen-expand" />
        </View>
        {convo.map((m) => <ChatMessageView key={m.id} m={m} chat={chat} go={go} />)}
        {chat.busy ? <Text style={[t.type.caption, { color: t.c.muted }]} testID="lairen-busy">思考中…</Text> : null}
        {dictating ? <Text style={[t.type.caption, { color: t.accent }]} testID="lairen-listening">在聽，請說…（說完會自動送出）</Text> : null}
        {sections.map((s) => block[s])}
        {toast ? <ToastView key={toast.key} message={toast.message} onUndo={toast.onUndo} action={toast.action} onDone={() => setToast(null)} onRestored={() => setToast({ message: '已復原', key: Date.now() })} /> : null}
      </BottomSheet>
      {chat.unlockFor?.locked ? <ModuleUnlockSheet lockKey={chat.unlockFor.locked.module as LockKey} onClose={() => chat.setUnlockFor(null)} onUnlocked={() => void chat.afterUnlock(chat.unlockFor!)} /> : null}
    </>
  );
}

/** 底部選單中間的「來人」按鈕：點一下開面板、按住直接說話（所有分頁列共用） */
export function LairenTab() {
  const t = useTheme();
  const { open } = useLairen();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="來人"
      accessibilityHint="點一下開啟來人面板，按住直接說話"
      testID="tab-lairen"
      onPress={() => open()}
      onLongPress={() => open({ voice: true })}
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 }}
    >
      <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: t.accent, marginTop: -12, borderWidth: 3, borderColor: t.c.surface }}>
        <Icon name="assistant" size={22} color={t.c.onAccent} />
      </View>
      <Text style={[t.type.micro, { color: t.accent, fontWeight: '700' }]}>來人</Text>
    </Pressable>
  );
}
