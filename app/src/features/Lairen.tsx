import { LIFE_LINK_SOURCES, linkScreenHref, linkScreenModule, quickCommandsFor, todayTaipei, type IntentModule, type LinkResult, type QuickCommand } from '@home/shared';
import { usePathname, useRouter } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, TextInput, View, type TextInputInstance } from 'react-native';
import { BottomSheet, Button, Chip, TOAST_DURATION_MS, ToastView, type ToastOptions } from '../components';
import { Icon, type IconName } from '../components/Icon';
import { onSharedIn, takeSharedIn } from '../data/handoff';
import { shoppingCard } from '../data/assistant';
import { contactViews } from '../data/contacts';
import { contextFromPath, EMPTY_RECENT, hitKindLabel, itemSuggestions, pushRecent, RECENT_KEY, routeInput, searchAll, togglePin, visibleRecent, type RecentState } from '../data/lairen';
import { isModuleOn } from '../data/modules';
import { lockName, type LockKey } from '../data/moduleLock';
import { persist } from '../data/persist';
import { pickPhoto } from '../data/pickPhoto';
import { useSession } from '../data/session';
import { useTheme } from '../theme';
import { ChatMessageView } from './ChatMessageView';
import { ModuleUnlockSheet } from './ModuleLock';
import { useAssistantChat } from './useAssistantChat';
import { greeting } from '@home/shared';
import { speakThen } from '../data/speech';
import { useVoiceStatus, voice } from './voice';
import { SuggestCards } from './SuggestCards';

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
  /** ＃110 其他 App 的連結指令（已解析驗證）：只帶入、不自動寫入 */
  external?: LinkResult;
  /** issue 111：手機 AI（AppFunctions）送來的待確認（已重新驗證），依序產生確認卡 */
  phoneAi?: LinkResult[];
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

/** 上一次招呼（連續叫出來縮短、不重複；只在記憶體） */
const lastGreet: { at: number | null; line: string | null } = { at: null, line: null };

const QUICK_ICON: Record<string, IconName> = { ledger: 'wallet', items: 'items', shopping: 'shopping', scan: 'barcode', vehicle: 'fuel', plans: 'calendar', life: 'weather', magnifier: 'magnifier' };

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
  const { sync, me, openPrivate } = useSession();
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
  /** 選單：快速指令、最近、建議收在輸入列左邊的選單鈕，點開才顯示；打字時只顯示即時結果 */
  const [menuOpen, setMenuOpen] = useState(false);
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

  const ask = async (q: string, external = false) => {
    const s = q.trim();
    if (!s) return;
    setText('');
    // 外部指令不記進最近（避免其他 App 塞內容進來）
    if (!external) saveRecent(pushRecent(recent, s));
    await chat.send(s, external ? { external: true } : {});
  };
  // ＃113 被叫出來的招呼（輪替不重複、依時段、連續開啟縮短）；用語音叫出來時先念再聽
  const [greet, setGreet] = useState<string | null>(null);
  useEffect(() => {
    if (!chat.personaLoaded || greet) return;
    const g = greeting(chat.persona, { hour: new Date().getHours(), nowMs: Date.now(), lastAt: lastGreet.at, last: lastGreet.line, rand: Math.random() });
    lastGreet.at = Date.now();
    lastGreet.line = g.line;
    setGreet(g.text);
  }, [chat.personaLoaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const [rejected, setRejected] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** ＃110 連結指令：寫入類一律產生確認卡（標示來自其他 App），查詢與開畫面直接做 */
  const runExternal = async (r: LinkResult) => {
    if (!r.ok) { setRejected(r.reason); return; }
    const c = r.command;
    switch (c.kind) {
      case 'ask':
        if (c.text) await ask(c.text, true);
        else if (c.voice) greetThenListen();
        else if (c.photo) void choosePhoto('camera');
        else input.current?.focus();
        return;
      case 'record':
        if (c.text) await ask(c.text, true);
        else if (allowed('ledger')) go('/ledger?action=add');
        else setNotice('家計簿沒有開啟或已上鎖');
        return;
      case 'add-shopping':
        if (!c.item) { go('/shopping?action=add'); return; }
        if (hidden.has('inventory')) { chat.append({ role: 'assistant', engine: 'rules', text: '這個指令會用到「居家倉管」的資料，居家倉管已上鎖。解鎖後再回答。', locked: { module: 'inventory', question: '', state: 'pending' } }); return; }
        {
          const card = shoppingCard(sync, c.item, c.qty, c.unit, today);
          chat.append({ role: 'assistant', engine: 'rules', external: true, text: chat.withPersona(null, { text: '幫你整理成加入採購，確認後才會加入：', card, external: true }), card });
        }
        return;
      case 'search':
        setText(c.q);
        return;
      case 'open': {
        // 和 life/ 一樣：模組沒開啟就不開（上鎖的由 ModuleGate 要求解鎖）
        const mod = linkScreenModule(c.screen);
        if (mod && !enabled(mod)) { setNotice(`${lockName(mod as LockKey)}模組沒有開啟`); return; }
        go(linkScreenHref(c.screen));
        return;
      }
      case 'life':
        if (!enabled('life')) { setNotice('生活資訊模組沒有開啟'); return; }
        go(LIFE_LINK_SOURCES[c.source].href);
        return;
    }
  };
  const listen = () => {
    if (chat.busy) return;
    if (!voice.present) return;
    voice.dictate({ onPartial: setText, onFinal: (said) => { setText(''); void ask(said); }, onNothing: () => setText('') }, { followUp: true });
  };
  const choosePhoto = async (source: 'camera' | 'library') => {
    setPhotoOpen(false);
    const ph = await pickPhoto(source);
    if (ph) await chat.sendPhoto(ph.uri);
  };

  // 開啟時的動作：帶入文字送出、聆聽、照片、分享進來
  useEffect(() => {
    if (!chat.loaded || !greet) return;
    const t0 = setTimeout(() => {
      if (request.external) void runExternal(request.external);
      else if (request.phoneAi) void (async () => { for (const r of request.phoneAi!) await runExternal(r); })();
      else if (request.shared) {
        const v = takeSharedIn();
        if (v?.image) void chat.sendPhoto(v.image.uri);
        else if (v?.text) void ask(v.text);
      } else if (request.send && request.text) void ask(request.text);
      else if (request.voice) greetThenListen();
      else if (request.photo) void choosePhoto(request.photo);
      else input.current?.focus();
    }, 250);
    return () => clearTimeout(t0);
  }, [chat.loaded, !!greet]); // eslint-disable-line react-hooks/exhaustive-deps
  const stopSpeech = useRef<(() => void) | null>(null);
  useEffect(() => () => { stopSpeech.current?.(); voice.cancelDictation(); }, []);

  const contacts = useMemo(() => (text.trim() ? contactViews(sync, me?.id ?? null, openPrivate) : []), [sync, me, openPrivate, text]);
  const hits = useMemo(() => searchAll(sync, text, { hidden, enabled, contacts }), [sync, text, hidden, contacts]); // eslint-disable-line react-hooks/exhaustive-deps
  const sections = routeInput(text, hits.length, today);
  const q = text.trim();
  const quick = quickCommandsFor(ctx?.ctx ?? null, allowed).filter((c) => !q || c.label.includes(q) || (c.prefill ?? '').includes(q)).slice(0, 8);
  const suggestions = ctx?.itemId && allowed('inventory') ? itemSuggestions(sync, ctx.itemId) : [];
  const recentList = visibleRecent(recent, hidden, today);
  const convo = startCount === null ? [] : chat.msgs.slice(startCount);

  function greetThenListen() {
    if (!voice.present) return;
    stopSpeech.current = speakThen(greet ?? '在。', listen);
  }
  const runQuick = (c: QuickCommand) => {
    if (c.href) { go(c.href); return; }
    setMenuOpen(false);
    setText(c.prefill ?? '');
    input.current?.focus();
  };

  const roundBtn = { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' } as const;
  const label = (s: string) => <Text style={[t.type.label, { color: t.c.ink2 }]}>{s}</Text>;
  const block: Record<string, ReactNode> = {
    quick: quick.length ? (
      <View key="quick" style={{ gap: t.space[2] }} testID="lairen-quick">
        {label('快速指令')}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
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
        header={(
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
            {ctx ? <Chip label={`情境：${ctx.label}`} icon="close" onPress={() => setCtx(null)} testID="lairen-context" /> : null}
            <View style={{ flex: 1 }} />
            <Button label="全頁對話" icon="open" variant="secondary" size="sm" onPress={() => go('/assistant')} testID="lairen-expand" />
          </View>
        )}
        footer={(
          <View style={{ gap: t.space[2] }}>
            {/* 選單（輸入列左邊的鈕）：建議、快速指令、最近；固定在輸入列上方 */}
            {!q && menuOpen ? (
              <ScrollView style={{ maxHeight: 340, borderRadius: t.radius.lg, backgroundColor: t.c.surfaceSubtle }} contentContainerStyle={{ gap: t.space[4], padding: t.space[3] }} keyboardShouldPersistTaps="handled" testID="lairen-menu-panel">
                {!request.external && !request.phoneAi ? <SuggestCards show={(o) => setToast({ ...o, key: Date.now() })} onNavigate={go} testID="lairen-suggest" /> : null}
                {sections.map((s) => block[s])}
              </ScrollView>
            ) : null}
            {photoOpen ? (
              <View style={{ flexDirection: 'row', gap: t.space[2] }}>
                <View style={{ flex: 1 }}><Button label="拍照" icon="camera" size="sm" block onPress={() => void choosePhoto('camera')} testID="lairen-photo-camera" /></View>
                <View style={{ flex: 1 }}><Button label="從相簿選擇" icon="photo" variant="outline" size="sm" block onPress={() => void choosePhoto('library')} testID="lairen-photo-library" /></View>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
              <Pressable accessibilityRole="button" accessibilityLabel={menuOpen ? '收起選單' : '開啟選單'} accessibilityState={{ expanded: menuOpen }} onPress={() => { setPhotoOpen(false); setMenuOpen(!menuOpen); }} testID="lairen-menu" style={[roundBtn, { width: 44, height: 44, borderRadius: 22, backgroundColor: menuOpen ? t.accentTint : t.c.surfaceSubtle }]}>
                <Icon name={menuOpen ? 'close' : 'menu'} size={22} color={menuOpen ? t.accent : t.c.ink2} />
              </Pressable>
              {/* 對話框：相機在左、語音在右，都放在輸入框上 */}
              <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', height: 44, borderRadius: t.radius.pill, borderWidth: 1, borderColor: dictating ? t.accent : t.c.fieldBorder, backgroundColor: t.c.bg, paddingHorizontal: 4 }}>
                <Pressable accessibilityRole="button" accessibilityLabel="拍照或選照片" accessibilityState={{ expanded: photoOpen }} onPress={() => { setMenuOpen(false); setPhotoOpen(!photoOpen); }} disabled={chat.busy} testID="lairen-photo" style={[roundBtn, { backgroundColor: photoOpen ? t.accentTint : 'transparent' }]}>
                  <Icon name="camera" size={20} color={photoOpen ? t.accent : t.c.ink2} />
                </Pressable>
                <TextInput ref={input} value={text} onChangeText={(v) => { setText(v); if (v.trim()) setMenuOpen(false); }} placeholder="搜尋、記帳或問來人" placeholderTextColor={t.c.muted} onSubmitEditing={() => void ask(text)} returnKeyType="send" accessibilityLabel="輸入搜尋或指令" testID="lairen-input" style={[t.type.body, { flex: 1, minWidth: 0, height: 42, paddingHorizontal: 6, color: t.c.ink }]} />
                {voice.present ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={dictating ? '說完了' : '用說的'} accessibilityState={{ selected: dictating }} onPress={() => (dictating ? voice.stopDictation() : listen())} disabled={chat.busy} testID="lairen-mic" style={[roundBtn, { backgroundColor: dictating ? t.accent : 'transparent' }]}>
                    <Icon name={dictating ? 'stop' : 'mic'} size={20} color={dictating ? t.c.onAccent : t.c.ink2} />
                  </Pressable>
                ) : null}
              </View>
              <Button icon="send" label="送出" onPress={() => void ask(text)} disabled={!q || chat.busy} testID="lairen-send" />
            </View>
          </View>
        )}
      >
        {/* 對話方式：來人的招呼與回覆在左、自己說的在右 */}
        {greet && !rejected ? (
          <View style={{ alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'flex-end', gap: t.space[2] }}>
            <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: t.accent }}>
              <Icon name="assistant" size={16} color={t.c.onAccent} />
            </View>
            <View style={{ flexShrink: 1, backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderBottomLeftRadius: 4, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderColor: t.c.border }}>
              <Text style={[t.type.body, { color: t.c.ink }]} testID="lairen-greeting">{greet}</Text>
            </View>
          </View>
        ) : null}
        {/* 物品頁的情境建議：像快速回覆一樣接在招呼下面 */}
        {suggestions.length && !convo.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2], paddingLeft: 36 }} testID="lairen-replies">
            {suggestions.map((s) => <Chip key={s} label={s} icon="assistant" onPress={() => void ask(s)} testID={`lairen-suggest-${s}`} />)}
          </View>
        ) : null}
        {request.phoneAi ? (
          <View style={{ padding: t.space[3], borderRadius: t.radius.lg, backgroundColor: t.c.warningTint, gap: 2 }} testID="lairen-phone-ai">
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{`手機 AI 送來 ${request.phoneAi.length} 件待確認`}</Text>
            <Text style={[t.type.caption, { color: t.c.ink2 }]}>{notice ?? '按確認才會寫入；不確認就不會記下。'}</Text>
          </View>
        ) : null}
        {request.external ? (
          <View style={{ padding: t.space[3], borderRadius: t.radius.lg, backgroundColor: t.c.warningTint, gap: 2 }} testID="lairen-external">
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{rejected ? '已拒絕來自其他 App 的指令' : '來自其他 App 的指令'}</Text>
            <Text style={[t.type.caption, { color: t.c.ink2 }]} testID="lairen-external-text">{rejected ?? notice ?? '只會帶入內容，要寫入的資料請在確認卡確認。'}</Text>
          </View>
        ) : null}
        {convo.map((m) => <ChatMessageView key={m.id} m={m} chat={chat} go={go} />)}
        {chat.busy ? <Text style={[t.type.caption, { color: t.c.muted }]} testID="lairen-busy">思考中…</Text> : null}
        {dictating ? <Text style={[t.type.caption, { color: t.accent }]} testID="lairen-listening">在聽，請說…（說完會自動送出）</Text> : null}
        {/* 打字時：即時的問來人、搜尋結果、符合的快速指令 */}
        {q ? sections.map((s) => block[s]) : null}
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
        {/* 麥克風小角標：提示按住可以直接說話 */}
        <View style={{ position: 'absolute', right: -4, bottom: -4, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.surface, borderWidth: 1, borderColor: t.c.border }}>
          <Icon name="mic" size={11} color={t.accent} />
        </View>
      </View>
      <Text style={[t.type.micro, { color: t.accent, fontWeight: '700' }]}>來人</Text>
    </Pressable>
  );
}
