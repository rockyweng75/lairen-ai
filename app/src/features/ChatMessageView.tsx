import { Image, Pressable, Text, View } from 'react-native';
import { ContactActions } from './contacts/ContactActions';
import { Button, Chip } from '../components';
import { Icon } from '../components/Icon';
import { ENGINE_LABEL, type ChatMessage } from '../data/assistant';
import { setReceiptDraft } from '../data/handoff';
import { lockName, type LockKey } from '../data/moduleLock';
import { useSession } from '../data/session';
import { useTheme } from '../theme';
import { AssistantCard } from './AssistantCard';
import { PhoneCheckCard } from './PhoneCheckCard';
import { ReadAloudCard } from './ReadAloud';
import { SecurityCheckCard } from './SecurityCheckCard';
import { TimerNote } from './TimerNote';
import type { useAssistantChat } from './useAssistantChat';

type LiveCard = 'phoneCheck' | 'readAloud' | 'securityCheck';
/** 手機健檢、念給我聽、手機安全卡只在最新那一則顯示（舊的對話紀錄不再讀手機狀態） */
export function isLatestCard(msgs: readonly ChatMessage[], m: ChatMessage, k: LiveCard): boolean {
  for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i][k]) return msgs[i].id === m.id;
  return false;
}

/** 一則對話（＃107：/assistant 全頁與「來人」面板共用）：文字、照片、同意、解鎖、收據、連結、確認卡、快速回覆、引擎標示 */
export function ChatMessageView({ m, chat, go }: { m: ChatMessage; chat: ReturnType<typeof useAssistantChat>; go: (href: string) => void }) {
  const t = useTheme();
  const { sync } = useSession();
  return (
    <View style={{ alignItems: m.role === 'user' ? 'flex-end' : 'stretch', gap: 6 }} testID={`ai-msg-${m.role}`}>
      <View style={{ maxWidth: m.role === 'user' ? '85%' : '100%', alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', backgroundColor: m.role === 'user' ? t.c.inventory : t.c.surface, borderRadius: t.radius.lg, paddingHorizontal: 14, paddingVertical: 10, borderWidth: m.role === 'user' ? 0 : 1, borderColor: t.c.border }}>
        {m.photo ? <Image source={{ uri: m.photo }} accessibilityLabel="傳送的照片" style={{ width: 180, height: 180, borderRadius: t.radius.md, marginBottom: 6 }} resizeMode="cover" /> : null}
        {m.photo && m.text === '（照片）' ? null : <Text style={[t.type.body, { color: m.role === 'user' ? t.c.onAccent : t.c.ink }]}>{m.text}</Text>}
        {m.consent ? (
          m.consent.state === 'pending' ? (
            <View style={{ gap: t.space[2], marginTop: t.space[2] }}>
              <Text selectable style={[t.type.caption, { color: t.c.muted }]} testID="ai-consent-summary">{m.consent.summary}</Text>
              <View style={{ flexDirection: 'row', gap: t.space[2] }}>
                <View style={{ flex: 1 }}><Button label="不要送出" variant="secondary" size="sm" block onPress={() => void chat.answerConsent(m, false)} testID="ai-consent-no" /></View>
                <View style={{ flex: 1 }}><Button label="送出並分析" size="sm" block onPress={() => void chat.answerConsent(m, true)} testID="ai-consent-yes" /></View>
              </View>
            </View>
          ) : <Text style={[t.type.caption, { color: t.c.muted, marginTop: 4 }]}>{m.consent.state === 'sent' ? '已送出彙總' : '沒有送出'}</Text>
        ) : null}
        {m.locked ? (
          m.locked.state === 'pending' ? <View style={{ marginTop: t.space[2] }}><Button label={`解鎖${lockName(m.locked.module as LockKey)}`} icon="key" size="sm" onPress={() => chat.setUnlockFor(m)} testID="ai-unlock" /></View>
          : <Text style={[t.type.caption, { color: t.c.muted, marginTop: 4 }]}>已解鎖</Text>
        ) : null}
        {m.receipt ? (
          <View style={{ gap: 4, marginTop: t.space[2] }}>
            {m.receipt.items.slice(0, 8).map((x, i) => <Text key={i} style={[t.type.caption, { color: t.c.ink2 }]}>・{x.name}{x.quantity != null ? ` ×${x.quantity}${x.unit ?? ''}` : ''}{x.amount != null ? `　NT$ ${x.amount}` : ''}</Text>)}
            {m.receipt.items.length > 8 ? <Text style={[t.type.caption, { color: t.c.muted }]}>還有 {m.receipt.items.length - 8} 項</Text> : null}
            <Button label={m.receipt.opened ? '再開一次採購單' : '開啟採購單確認'} icon="receipt" size="sm" onPress={() => { setReceiptDraft(m.receipt!); chat.patch(m.id, { receipt: { ...m.receipt!, opened: true } }); go('/purchase-add'); }} testID="ai-receipt-open" />
          </View>
        ) : null}
        {m.contact ? <View style={{ marginTop: t.space[2] }}><ContactActions actions={m.contact.actions} primary={m.contact.primary} testID="ai-contact-actions" /></View> : null}
        {m.link ? <Pressable accessibilityRole="link" onPress={() => go(m.link!.href)}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}><Text style={[t.type.control, { color: t.c.inventory, fontWeight: '700' }]}>{m.link.label}</Text><Icon name="forward" size={16} color={t.c.inventory} /></View></Pressable> : null}
      </View>
      {m.external && m.card ? <Text style={[t.type.caption, { color: t.c.warning, fontWeight: '700' }]} testID="ai-external">來自其他 App 的指令，請確認內容</Text> : null}
      {m.card ? (
        <AssistantCard
          card={m.card}
          sync={sync}
          error={chat.errors[m.id]}
          onChange={(card, k) => { chat.clearError(m.id, k); chat.updateCard(m.id, card); }}
          onConfirm={() => chat.confirm(m)}
          onCancel={() => chat.cancel(m)}
          onOpen={() => go(m.card!.result!.href)}
        />
      ) : null}
      {m.phoneCheck ? (isLatestCard(chat.msgs, m, 'phoneCheck') ? <PhoneCheckCard scope={m.phoneCheck.scope} show={chat.toast.show} /> : <OldCard />) : null}
      {m.readAloud ? (isLatestCard(chat.msgs, m, 'readAloud') ? <ReadAloudCard /> : <OldCard text="要再念一張，再說一次「幫我念這張」。" />) : null}
      {m.securityCheck ? (isLatestCard(chat.msgs, m, 'securityCheck') ? <SecurityCheckCard show={chat.toast.show} /> : <OldCard />) : null}
      {m.timer ? <TimerNote endsAt={m.timer.endsAt} /> : null}
      {m.quick?.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {m.quick.map((q) => <Chip key={q} label={q} onPress={() => void chat.send(q)} testID={`ai-quick-${q}`} />)}
        </View>
      ) : null}
      {m.engine ? (
        <Text style={[t.type.micro, { color: m.engine === 'rules' ? t.c.muted : t.c.inventory }]} testID="ai-engine-label">
          {m.engine === 'online' ? `線上模型（${m.provider ?? '已設定的服務'}）・${m.note ?? '已傳送文字'}` : `${ENGINE_LABEL[m.engine]}${m.note ? `（${m.note}）` : ''}`}
        </Text>
      ) : null}
    </View>
  );
}

function OldCard({ text = '再說一次可以重新檢查。' }: { text?: string }) {
  const t = useTheme();
  return <Text style={[t.type.caption, { color: t.c.muted }]} testID="ai-old-card">{text}</Text>;
}
