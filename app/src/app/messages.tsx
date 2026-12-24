import { dmPeer, FAMILY_THREAD, isDirect, seenBy, type DirectPayload, type MessageLink, type MessageLinkKind } from '@home/shared';
import * as Crypto from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Badge, BottomSheet, Button, EmptyState, FormField, Notice, SegmentedControl, useToast } from '../components';
import { Icon } from '../components/Icon';
import { itemViews } from '../modules/inventory/data';
import { dmPeerGone, memberList, memberNames, messageReads, threadMessages, threadsOf, type MessageRow } from '../data/messages';
import { mutations } from '../data/mutations';
import { liveRows } from '../data/sync';
import { useSession } from '../data/session';
import { useTheme } from '../theme';

const hhmm = (ms: number) => new Date(ms + 8 * 3600000).toISOString().slice(11, 16);
const dayLabel = (ms: number) => { const d = new Date(ms + 8 * 3600000); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
const when = (ms: number, now: number) => (dayLabel(ms) === dayLabel(now) ? hhmm(ms) : `${dayLabel(ms)} ${hhmm(ms)}`);

/**
 * 家庭訊息（issue 104-A）：全家與私訊。走現有同步（沒有另外的伺服器）：只用雲端硬碟時要等下次同步，頁首標示上次同步時間。
 * 私訊逐裝置加密，只有對話雙方的裝置解得開；長按自己的訊息可收回（可復原）。
 */
export default function Messages() {
  const params = useLocalSearchParams<{ thread?: string; text?: string }>();
  return params.thread ? <Thread thread={params.thread} draft={params.text} /> : <Threads />;
}

function useNames() {
  const { sync } = useSession();
  return useMemo(() => memberNames(sync), [sync]);
}

function SyncLine() {
  const t = useTheme();
  const { syncStatus } = useSession();
  const text = syncStatus.state === 'off' ? '還沒設定同步，訊息只存在這台裝置' : syncStatus.live ? '即時同步' : syncStatus.lastSyncAt ? `上次同步 ${hhmm(Date.parse(syncStatus.lastSyncAt))}・家人要等下次同步才收到` : '等待同步';
  return <Text style={[t.type.caption, { color: t.c.muted }]} testID="msg-sync">{text}</Text>;
}

function Threads() {
  const t = useTheme();
  const router = useRouter();
  const { sync, me, openDirect } = useSession();
  const names = useNames();
  const list = useMemo(() => (me ? threadsOf(sync, me.id) : []), [sync, me]);
  const now = Date.now();
  const preview = (m: MessageRow | null) => {
    if (!m) return '還沒有訊息';
    const p = isDirect(m.thread) ? openDirect(m) : null;
    const text = isDirect(m.thread) ? p?.text || (p?.link ? `分享了「${p.link.label}」` : p ? '' : '加密訊息') : m.text || (m.link ? `分享了「${m.link.label}」` : '');
    return `${m.from === me?.id ? '我' : names.get(m.from) ?? '家人'}：${text}`;
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 60, gap: t.space[3] }}>
        <BackHeader title="家庭訊息" />
        <SyncLine />
        {list.map((th) => {
          const title = th.thread === FAMILY_THREAD ? '全家' : names.get(dmPeer(th.thread, me?.id ?? '') ?? '') ?? '家人';
          return (
            <Pressable key={th.thread} accessibilityRole="button" accessibilityLabel={`${title}${th.unread ? `，${th.unread} 則未讀` : ''}`} onPress={() => router.push(`/messages?thread=${encodeURIComponent(th.thread)}` as never)} testID={`msg-thread-${title}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.row, padding: t.space[3], borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, backgroundColor: t.c.surface }}>
              <Icon name={th.thread === FAMILY_THREAD ? 'family' : isDirect(th.thread) ? 'lock' : 'chat'} size={22} color={t.accent} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{title}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1}>{preview(th.last as MessageRow | null)}</Text>
              </View>
              {th.last ? <Text style={[t.type.micro, { color: t.c.muted }]}>{when(th.last.sentAt, now)}</Text> : null}
              {th.unread ? <Badge label={String(th.unread)} tone="danger" /> : null}
            </Pressable>
          );
        })}
        {list.length === 1 ? <Text style={[t.type.caption, { color: t.c.muted }]}>邀請家人加入後，可以私訊家人。私訊只有你們兩人的裝置解得開。</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

/** draft：助手「跟全家說…」帶入的草稿（只填進輸入框，按送出才傳） */
function Thread({ thread, draft }: { thread: string; draft?: string }) {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { sync, me, deviceId, mutate, sealDirect, openDirect } = useSession();
  const names = useNames();
  const direct = isDirect(thread);
  const gone = dmPeerGone(sync, thread, me?.id ?? null);
  const title = thread === FAMILY_THREAD ? '全家' : names.get(dmPeer(thread, me?.id ?? '') ?? '') ?? '家人';
  const rows = useMemo(() => threadMessages(sync, thread), [sync, thread]);
  const reads = useMemo(() => messageReads(sync), [sync]);
  const members = useMemo(() => memberList(sync).map((m) => m.id), [sync]);
  const [text, setText] = useState(() => (draft ?? '').slice(0, 500));
  const [link, setLink] = useState<MessageLink | null>(null);
  const [error, setError] = useState<string>();
  const [attach, setAttach] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const now = Date.now();

  // 看到就記已讀（記到最新一則別人傳的時間）
  const lastOther = rows.filter((m) => m.from !== me?.id).reduce((n, m) => Math.max(n, m.sentAt), 0);
  useEffect(() => {
    const m = mutations.markThreadRead(sync, thread, me?.id ?? null, lastOther);
    if (m) mutate(m);
  }, [lastOther, thread, me?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const view = (m: MessageRow): { text: string; link: MessageLink | null; locked: boolean } => {
    if (!direct) return { text: m.text ?? '', link: m.link ?? null, locked: false };
    const p: DirectPayload | null = openDirect(m);
    return p ? { text: p.text, link: p.link, locked: false } : { text: '這台裝置解不開這則私訊（可能是加入前傳的，或寄件裝置已被移除）', link: null, locked: true };
  };
  const send = () => {
    if (!me || !deviceId) return;
    const id = Crypto.randomUUID();
    let sealed: { seals: Record<string, { pub: string; sealed: string }>; fromPub: string } | null = null;
    if (direct) {
      const r = sealDirect({ id, thread, text: text.trim(), link });
      if (typeof r === 'string') return setError(r);
      sealed = r;
    }
    const m = mutations.sendMessage({ id, thread, text, link, seals: sealed?.seals ?? null, fromPub: sealed?.fromPub ?? null }, { member: me.id, deviceId }, Date.now());
    if (typeof m === 'string') return setError(m);
    mutate(m);
    setText(''); setLink(null); setError(undefined);
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
  };
  const retract = (m: MessageRow) => {
    const r = mutations.retractMessage(m, me?.id ?? null);
    if (typeof r === 'string') return toast.show({ message: r });
    mutate(r);
    toast.show({ message: '已收回訊息', onUndo: async () => mutate(r.undo) });
  };
  const openLink = (l: MessageLink) => {
    if (l.kind === 'item') return router.push(`/item/${l.id}` as never);
    const p = liveRows<{ id: string; kind: string; startDate: string }>(sync, 'planEvent').find((x) => x.id === l.id);
    if (!p) return toast.show({ message: `「${l.label}」已經刪除了` });
    router.push((p.kind === 'Todo' ? `/plans/todos?open=${p.id}` : `/plans?date=${p.startDate}`) as never);
  };
  const myLast = [...rows].reverse().find((m) => m.from === me?.id);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView ref={scroll} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })} contentContainerStyle={{ padding: t.space[4], paddingBottom: t.space[4], gap: t.space[2], flexGrow: 1 }} testID="msg-list">
        <BackHeader title={title} />
        <SyncLine />
        {direct ? <Text style={[t.type.caption, { color: t.c.muted }]}>私訊逐裝置加密，只有你們兩人的裝置解得開。</Text> : null}
        {!rows.length ? <EmptyState icon="chat" text={direct ? `傳訊息給${title}。` : '傳訊息給全家，例：「晚上我去接小孩」。可以附上物品或行程。'} testID="msg-empty" /> : null}
        {rows.map((m) => {
          const mine = m.from === me?.id;
          const v = view(m);
          const seen = mine && m.id === myLast?.id ? seenBy(m, reads, members) : [];
          return (
            <View key={m.id} style={{ alignItems: mine ? 'flex-end' : 'flex-start', gap: 2 }}>
              {!mine ? <Text style={[t.type.micro, { color: t.c.muted }]}>{names.get(m.from) ?? '家人'}</Text> : null}
              <Pressable accessibilityRole="text" accessibilityHint={mine ? '長按收回' : undefined} onLongPress={mine ? () => retract(m) : undefined} testID={`msg-${v.text || v.link?.label || m.id}`}
                style={{ maxWidth: '82%', padding: t.space[3], gap: t.space[2], borderRadius: t.radius.lg, backgroundColor: mine ? t.accentTint : t.c.surface, borderWidth: mine ? 0 : 1, borderColor: t.c.border }}>
                {v.text ? <Text style={[t.type.body, { color: v.locked ? t.c.muted : t.c.ink }]}>{v.text}</Text> : null}
                {v.link ? (
                  <Pressable accessibilityRole="link" onPress={() => openLink(v.link!)} testID={`msg-link-${v.link.label}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[1] }}>
                    <Icon name={v.link.kind === 'item' ? 'items' : 'calendar'} size={16} color={t.accent} />
                    <Text style={[t.type.control, { color: t.accent }]}>{v.link.label}</Text>
                  </Pressable>
                ) : null}
              </Pressable>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                <Text style={[t.type.micro, { color: t.c.muted }]} testID={mine && m.id === myLast?.id ? 'msg-seen' : undefined}>
                  {when(m.sentAt, now)}{mine && m.id === myLast?.id && seen.length ? (direct ? '・已讀' : `・已讀 ${seen.length}`) : ''}
                </Text>
                {mine ? (
                  <Pressable accessibilityRole="button" accessibilityLabel="收回訊息" hitSlop={10} onPress={() => retract(m)} testID={`msg-retract-${v.text || v.link?.label || m.id}`}>
                    <Icon name="undo" size={14} color={t.c.muted} />
                  </Pressable>
                ) : null}
              </View>
            </View>
          );
        })}
      </ScrollView>
      <View style={{ padding: t.space[3], gap: t.space[2], borderTopWidth: 1, borderTopColor: t.c.divider, backgroundColor: t.c.surface }}>
        {error ? <Notice text={error} testID="msg-error" /> : null}
        {link ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`移除附上的「${link.label}」`} onPress={() => setLink(null)} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[1], alignSelf: 'flex-start' }} testID="msg-link-remove">
            <Icon name={link.kind === 'item' ? 'items' : 'calendar'} size={16} color={t.accent} />
            <Text style={[t.type.caption, { color: t.c.ink2 }]}>{link.label}</Text>
            <Icon name="clear" size={14} color={t.c.muted} />
          </Pressable>
        ) : null}
        {gone ? <Notice text="對方已不在這個家庭，只能看過去的訊息" testID="msg-gone" /> : (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space[2] }}>
          <Pressable accessibilityRole="button" accessibilityLabel="附上物品或行程" onPress={() => setAttach(true)} hitSlop={8} testID="msg-attach" style={{ width: t.size.touch, height: t.size.touch, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="link" size={22} color={t.c.ink2} />
          </Pressable>
          <TextInput value={text} onChangeText={(v) => { setText(v); setError(undefined); }} placeholder={direct ? `傳私訊給${title}` : '傳訊息給全家'} placeholderTextColor={t.c.muted} multiline maxLength={500} testID="msg-input" accessibilityLabel="訊息"
            style={[t.type.body, { flex: 1, minHeight: t.size.touch, maxHeight: 120, paddingHorizontal: t.space[3], paddingVertical: t.space[2], borderRadius: t.radius.md, borderWidth: 1, borderColor: t.c.fieldBorder, color: t.c.ink, backgroundColor: t.c.bg }]} />
          <Button label="送出" onPress={send} disabled={!text.trim() && !link} testID="msg-send" />
        </View>
        )}
      </View>
      </KeyboardAvoidingView>
      <AttachSheet visible={attach} onClose={() => setAttach(false)} onPick={(l) => { setLink(l); setAttach(false); }} />
    </SafeAreaView>
  );
}

function AttachSheet({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (l: MessageLink) => void }) {
  const t = useTheme();
  const { sync } = useSession();
  const [kind, setKind] = useState<MessageLinkKind>('item');
  const [q, setQ] = useState('');
  useEffect(() => { if (visible) setQ(''); }, [visible]);
  const list = useMemo(() => {
    const all = kind === 'item'
      ? itemViews(sync).map((i) => ({ id: i.id, label: i.name }))
      : liveRows<{ id: string; title: string; startDate: string }>(sync, 'planEvent').sort((a, b) => b.startDate.localeCompare(a.startDate)).map((p) => ({ id: p.id, label: p.title }));
    return all.filter((x) => !q.trim() || x.label.includes(q.trim())).slice(0, 30);
  }, [sync, kind, q]);
  return (
    <BottomSheet visible={visible} onClose={onClose} title="附上" testID="msg-attach-sheet">
      <SegmentedControl value={kind} onChange={setKind} options={[{ value: 'item', label: '物品' }, { value: 'plan', label: '行程' }]} testID="msg-attach-kind" />
      <FormField label="搜尋" value={q} onChangeText={setQ} placeholder={kind === 'item' ? '例：衛生紙' : '例：家庭聚餐'} testID="msg-attach-q" />
      {!list.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>{kind === 'item' ? '沒有符合的物品' : '沒有符合的行程'}</Text> : null}
      {list.map((x) => (
        <Pressable key={x.id} accessibilityRole="button" onPress={() => onPick({ kind, id: x.id, label: x.label })} testID={`msg-attach-${x.label}`} style={{ minHeight: t.size.touch, justifyContent: 'center', borderTopWidth: 1, borderTopColor: t.c.divider }}>
          <Text style={[t.type.body, { color: t.c.ink }]}>{x.label}</Text>
        </Pressable>
      ))}
    </BottomSheet>
  );
}
