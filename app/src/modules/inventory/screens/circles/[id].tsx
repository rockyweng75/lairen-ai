import { CIRCLE_MODE_LABEL, incomingRequests, LOAN_OPEN, LOAN_STATUS_LABEL, outgoingStatus, todayTaipei, type IncomingRequest, type ListingRow, type LoanRow, type LoanStatus } from '@home/shared';
import * as Crypto from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { BackHeader, Badge, BottomSheet, Button, Card, ConfirmDialog, DateField, EmptyState, FormField, isIsoDate, Notice, QrCode, Screen, Section, SwipeGroup, SwipeRow, useToast } from '../../../../components';
import { formatDate } from '../../../../components/DateField';
import {
  acceptReply, browseItems, canPublish, circleMember, clearCircleCache, feedsOf, leaveCircle, makeInvite, rekeyCircle, removeCircleLocal, updateCircle,
} from '../../circles';
import { mutations } from '../../../../data/mutations';
import { useSession } from '../../../../data/session';
import { liveRows } from '../../../../data/sync';
import { SensitiveGate, useSensitiveScreen } from '../../../../features/AppLock';
import { useCircles } from '../../components/circles/useCircles';
import { useTheme } from '../../../../theme';

const TONE: Record<LoanStatus, 'ok' | 'warning' | 'pending' | 'neutral'> = { requested: 'pending', approved: 'ok', lent: 'warning', returned: 'neutral', declined: 'neutral', cancelled: 'neutral' };

/** 親友圈詳情（#95）：圈內物品、借用申請、我的申請、我家分享的物品、成員、邀請 */
export default function CircleDetail() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { sync, mutate } = useSession();
  const { circles, cache, env, refresh, loaded } = useCircles();
  const st = circles.find((c) => c.id === id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ household: string; nick: string; item: string; name: string } | null>(null);
  const [due, setDue] = useState('');
  const [message, setMessage] = useState('');
  const [lend, setLend] = useState<IncomingRequest | null>(null);
  const [invite, setInvite] = useState<{ code: string; exp: string } | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyError, setReplyError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'leave' } | { kind: 'remove'; household: string; nick: string } | null>(null);
  // issue 112：邀請碼含親友圈金鑰、回覆碼含唯讀權杖 → 顯示時是敏感畫面（FLAG_SECURE；App 鎖「只在敏感畫面」時先解鎖）
  const sensitive = useSensitiveScreen(!!invite || !!st?.replyCode);

  useEffect(() => { void refresh().catch(() => null); }, [refresh]);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : '操作失敗'); } finally { setBusy(false); }
  };

  const loans = useMemo(() => liveRows<LoanRow>(sync, 'circleLoan'), [sync]);
  const listings = useMemo(() => liveRows<ListingRow>(sync, 'circleListing'), [sync]);
  const itemNames = useMemo(() => new Map(liveRows<{ id: string; name: string }>(sync, 'item').map((i) => [i.id, i.name])), [sync]);

  if (!st) {
    return (
      <Screen>
        <BackHeader title="親友圈" />
        {loaded ? <EmptyState text="找不到這個親友圈，可能已退出。" actionLabel="回到親友圈" actionIcon="back" onAction={() => router.replace('/circles' as never)} /> : null}
      </Screen>
    );
  }
  const publishable = canPublish(env?.sync ?? null);
  const items = browseItems(st, cache);
  const feeds = feedsOf(st, cache);
  const incoming = incomingRequests(st.householdId, feeds, loans.filter((l) => l.circle === st.id), st.id);
  const ownerFeed = (h: string) => cache[st.id]?.[h]?.feed ?? null;
  const mine = st.requests.map((r) => ({ r, status: outgoingStatus(r, ownerFeed(r.to)) }));
  const openRequest = (h: string, item: string) => mine.find((x) => x.r.to === h && x.r.item === item && LOAN_OPEN.includes(x.status));
  const shared = listings.filter((l) => l.circles.includes(st.id));
  const members = st.members.filter((m) => !st.removed.includes(m.household));
  const errors = Object.entries(st.errors ?? {});

  const sendRequest = () => run(async () => {
    if (!ask || !env) return;
    if (due && !isIsoDate(due)) throw new Error('預計歸還日格式不正確');
    const req = { id: Crypto.randomUUID(), to: ask.household, item: ask.item, kind: 'borrow' as const, status: 'requested' as const, dueDate: due || null, ...(message.trim() ? { message: message.trim().slice(0, 100) } : {}), at: new Date().toISOString() };
    await updateCircle(st.id, st.householdId, (c) => ({ ...c, requests: [...c.requests, req] }));
    setAsk(null);
    setDue('');
    setMessage('');
    toast.show({
      message: `已向 ${ask.nick} 申請借「${ask.name}」`,
      onUndo: async () => { await updateCircle(st.id, st.householdId, (c) => ({ ...c, requests: c.requests.filter((x) => x.id !== req.id) })); await refresh(); },
    });
    await refresh();
  });
  const cancelRequest = (rid: string) => run(async () => {
    await updateCircle(st.id, st.householdId, (c) => ({ ...c, requests: c.requests.map((x) => (x.id === rid ? { ...x, status: 'cancelled' as const } : x)) }));
    toast.show({ message: '已取消申請', onUndo: async () => { await updateCircle(st.id, st.householdId, (c) => ({ ...c, requests: c.requests.map((x) => (x.id === rid ? { ...x, status: 'requested' as const } : x)) })); await refresh(); } });
    await refresh();
  });
  const act = (r: IncomingRequest, action: 'approve' | 'decline' | 'lend' | 'return', dueDate?: string | null) => {
    const m = mutations.circleLoan(sync, { request: r.id, circle: st.id, itemId: r.item, borrower: r.from, borrowerNick: r.nick, action, dueDate: dueDate ?? r.dueDate ?? null });
    if (typeof m === 'string') { setError(m); return; }
    mutate(m);
    const name = itemNames.get(r.item) ?? '物品';
    toast.show({ message: action === 'approve' ? `已同意 ${r.nick} 借「${name}」` : action === 'decline' ? `已婉拒 ${r.nick}` : action === 'lend' ? `已借出「${name}」給 ${r.nick}` : `已確認「${name}」歸還` });
  };
  const openInvite = () => run(async () => {
    if (!env) return;
    let made: { code: string; exp: string } | null = null;
    await updateCircle(st.id, st.householdId, (c) => { const r = makeInvite(c, env); made = { code: r.code, exp: r.exp }; return r.st; });
    setInvite(made);
  });
  const takeReply = () => run(async () => {
    setReplyError(null);
    let problem: string | null = null;
    let nick = '';
    await updateCircle(st.id, st.householdId, (c) => {
      const r = acceptReply(c, replyText);
      if (typeof r === 'string') { problem = r; return c; }
      nick = r.members.find((m) => !c.members.some((x) => x.household === m.household))?.nick ?? '';
      return r;
    });
    if (problem) { setReplyError(problem); return; }
    setReplyText('');
    setInvite(null);
    toast.show({ message: nick ? `${nick} 已加入「${st.name}」` : '已收下回覆碼' });
    await refresh();
  });
  const removeMember = (h: string) => run(async () => {
    if (!env) return;
    await updateCircle(st.id, st.householdId, (c) => rekeyCircle(c, [h], env));
    await clearCircleCache(st.id).catch(() => null);
    await refresh();
    toast.show({ message: '已移出，並更換親友圈金鑰' });
  });
  const leave = () => run(async () => {
    if (!env) return;
    await leaveCircle(st, sync, env);
    await removeCircleLocal(st.id, st.householdId);
    toast.show({ message: `已退出「${st.name}」` });
    router.replace('/circles' as never);
  });
  const toggleBlock = (h: string, nick: string) => run(async () => {
    const blocked = st.blocked.includes(h);
    await updateCircle(st.id, st.householdId, (c) => ({ ...c, blocked: blocked ? c.blocked.filter((x) => x !== h) : [...c.blocked, h] }));
    toast.show({ message: blocked ? `已取消封鎖 ${nick}` : `已封鎖 ${nick}（只在這台隱藏）`, onUndo: async () => { await updateCircle(st.id, st.householdId, (c) => ({ ...c, blocked: blocked ? [...c.blocked, h] : c.blocked.filter((x) => x !== h) })); } });
  });

  return (
    <Screen>
      <BackHeader title={st.name} />
      {error ? <Notice text={error} testID="circle-detail-error" /> : null}
      {errors.length ? <Notice tone="info" text={errors.map(([h, m]) => `${h === '_publish' ? '發布' : circleMember(st, cache, h)}：${m}`).join('\n')} testID="circle-fetch-errors" /> : null}
      {st.replyCode ? (
        <Card testID="circle-pending-reply">
          <Text style={[t.type.body, { color: t.c.ink2 }]}>邀請你的人還沒收下回覆碼。請對方掃描或貼上：</Text>
          {sensitive.locked ? <SensitiveGate onUnlock={() => void sensitive.unlock()} label="解鎖以顯示回覆碼" /> : (<>
            <QrCode value={st.replyCode} testID="circle-pending-reply-qr" />
            <Text selectable numberOfLines={2} style={[t.type.caption, { color: t.c.muted }]} testID="circle-pending-reply-text">{st.replyCode}</Text>
          </>)}
        </Card>
      ) : null}
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        <View style={{ flex: 1 }}><Button label="邀請親友" icon="qr" size="md" variant="outline" block onPress={() => void openInvite()} testID="circle-invite-open" /></View>
        <View style={{ flex: 1 }}><Button label="重新整理" icon="refresh" size="md" variant="outline" block loading={busy} onPress={() => void run(refresh)} testID="circle-refresh" /></View>
      </View>

      <Section title="圈內可借的物品" testID="circle-items">
        {!items.length ? <EmptyState icon="box" text="親友家還沒有分享物品，或還沒讀到。按「重新整理」再試。" testID="circle-items-empty" /> : null}
        {items.map(({ household, nick, item }) => {
          const pending = openRequest(household, item.id);
          return (
            <Card key={`${household}:${item.id}`} testID={`circle-item-${item.name}`}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{item.name}</Text>
                  <Text style={[t.type.caption, { color: t.c.muted }]}>{nick}・{CIRCLE_MODE_LABEL[item.mode]}{item.note ? `・${item.note}` : ''}</Text>
                </View>
                <Badge label={item.status === 'lent' ? (item.borrower === st.householdId ? '借給我家' : '借出中') : '可借'} tone={item.status === 'lent' ? 'warning' : 'ok'} />
              </View>
              {item.status === 'available' && !pending ? (
                <Button label="申請借用" size="sm" variant="outline" disabled={!publishable} onPress={() => setAsk({ household, nick, item: item.id, name: item.name })} testID={`circle-ask-${item.name}`} />
              ) : pending ? <Text style={[t.type.caption, { color: t.c.ink2 }]} testID={`circle-asked-${item.name}`}>我的申請：{LOAN_STATUS_LABEL[pending.status]}</Text> : null}
            </Card>
          );
        })}
        {!publishable ? <Text style={[t.type.caption, { color: t.c.muted }]}>要申請借用，請先在「家庭與設定」設定同步方式（申請寫在你家的同步管道）。</Text> : null}
      </Section>

      <Section title="親友的借用申請" testID="circle-incoming">
        {!incoming.length ? <Text style={[t.type.caption, { color: t.c.muted }]} testID="circle-incoming-empty">目前沒有人申請借你家的物品。</Text> : null}
        {incoming.map((r) => {
          const name = itemNames.get(r.item) ?? '（已刪除的物品）';
          return (
            <Card key={r.id} testID={`circle-in-${name}`}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{r.nick} 想借「{name}」</Text>
                  <Text style={[t.type.caption, { color: t.c.muted }]}>{r.dueDate ? `預計 ${formatDate(r.dueDate)} 歸還` : '沒填歸還日'}{r.message ? `・${r.message}` : ''}</Text>
                </View>
                <Badge label={LOAN_STATUS_LABEL[r.status]} tone={TONE[r.status]} />
              </View>
              {r.status === 'requested' || r.status === 'approved' ? (
                <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
                  {r.status === 'requested' ? <Button label="同意" size="sm" onPress={() => act(r, 'approve')} testID={`circle-approve-${name}`} /> : null}
                  <Button label="借出" size="sm" variant="outline" onPress={() => { setDue(r.dueDate ?? ''); setLend(r); }} testID={`circle-lend-${name}`} />
                  <Button label="婉拒" size="sm" variant="danger-outline" onPress={() => act(r, 'decline')} testID={`circle-decline-${name}`} />
                </View>
              ) : r.status === 'lent' ? (
                <Button label="確認已歸還" size="sm" variant="outline" onPress={() => act(r, 'return')} testID={`circle-return-${name}`} />
              ) : null}
            </Card>
          );
        })}
      </Section>

      <Section title="我的申請" testID="circle-mine">
        {!mine.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>還沒有申請。</Text> : null}
        <SwipeGroup>
          {mine.slice().reverse().map(({ r, status }) => {
            const item = ownerFeed(r.to)?.items.find((x) => x.id === r.item);
            const label = `${item?.name ?? '物品'}・${circleMember(st, cache, r.to)}`;
            const overdue = status === 'lent' && r.dueDate && r.dueDate < todayTaipei();
            const row = (
              <Card testID={`circle-req-${item?.name ?? r.item}`}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                  <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{label}</Text>
                  <Badge label={overdue ? '已逾期' : LOAN_STATUS_LABEL[status]} tone={overdue ? 'warning' : TONE[status]} />
                </View>
              </Card>
            );
            return status === 'requested' || status === 'approved'
              ? <SwipeRow key={r.id} id={r.id} actions={[{ label: '取消申請', icon: 'close', onPress: () => void cancelRequest(r.id) }]} testID={`circle-req-row-${item?.name ?? r.item}`}>{row}</SwipeRow>
              : <View key={r.id}>{row}</View>;
          })}
        </SwipeGroup>
      </Section>

      <Section title="我家分享的物品" testID="circle-shared">
        {!shared.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>在物品頁按「分享到親友圈」，就會出現在這裡。</Text> : null}
        {shared.map((l) => {
          const lent = loans.find((x) => x.itemId === l.itemId && x.status === 'lent');
          return (
            <Text key={l.id} style={[t.type.control, { color: t.c.ink2 }]} testID={`circle-mine-item-${itemNames.get(l.itemId) ?? l.itemId}`}>
              {itemNames.get(l.itemId) ?? '（已刪除的物品）'}・{lent ? `借給 ${lent.borrowerNick ?? '親友'}${lent.dueDate ? `（${formatDate(lent.dueDate)} 歸還）` : ''}` : CIRCLE_MODE_LABEL[l.mode]}
            </Text>
          );
        })}
      </Section>

      <Section title="成員" testID="circle-members">
        <Text style={[t.type.control, { color: t.c.ink2 }]}>{st.myNick}（我家）</Text>
        <SwipeGroup>
          {members.map((m) => {
            const blocked = st.blocked.includes(m.household);
            return (
              <SwipeRow key={m.household} id={m.household} testID={`circle-member-${m.nick}`}
                actions={[
                  { label: blocked ? '取消封鎖' : '封鎖', icon: 'close', onPress: () => void toggleBlock(m.household, m.nick) },
                  { label: '移出', icon: 'delete', onPress: () => setConfirm({ kind: 'remove', household: m.household, nick: m.nick }) },
                ]}>
                <Card>
                  <Text style={[t.type.body, { color: t.c.ink }]}>{circleMember(st, cache, m.household)}{blocked ? '（已封鎖）' : ''}</Text>
                  <Text style={[t.type.caption, { color: t.c.muted }]}>{m.channel ? (m.channel.kind === 'relay' ? '自架伺服器' : 'Google 雲端硬碟') : '沒有同步管道（只能瀏覽）'}{cache[st.id]?.[m.household] ? `・${cache[st.id][m.household].at.slice(5, 16).replace('T', ' ')} 更新` : '・還沒讀到'}</Text>
                </Card>
              </SwipeRow>
            );
          })}
        </SwipeGroup>
        <Text style={[t.type.caption, { color: t.c.muted }]}>向左滑可封鎖（只在這台隱藏）或移出（會更換親友圈金鑰）。</Text>
      </Section>

      <View style={{ gap: t.space[2] }}>
        <Button label="清除這個圈的快取" size="sm" variant="outline" onPress={() => void run(async () => { await clearCircleCache(st.id); toast.show({ message: '已清除快取，下次同步會重新讀取' }); })} testID="circle-clear-cache" />
        <Button label="退出親友圈" size="sm" variant="danger-outline" onPress={() => setConfirm({ kind: 'leave' })} testID="circle-leave" />
      </View>

      <BottomSheet visible={!!ask} onClose={() => setAsk(null)} title={ask ? `向 ${ask.nick} 借「${ask.name}」` : ''} testID="circle-ask-sheet"
        footer={<Button label="送出申請" block loading={busy} onPress={() => void sendRequest()} testID="circle-ask-send" />}>
        <DateField label="預計歸還日（可不填）" value={due} onChange={setDue} testID="circle-ask-due" />
        <FormField label="留言（可不填）" value={message} onChangeText={setMessage} placeholder="例：週六下午去拿" testID="circle-ask-message" />
        <Text style={[t.type.caption, { color: t.c.muted }]}>申請會寫在你家的同步管道，對方讀到後同意或婉拒。</Text>
      </BottomSheet>

      <BottomSheet visible={!!lend} onClose={() => setLend(null)} title={lend ? `借「${itemNames.get(lend.item) ?? '物品'}」給 ${lend.nick}` : ''} testID="circle-lend-sheet"
        footer={<Button label="借出" block onPress={() => { if (!lend) return; if (due && !isIsoDate(due)) return; act(lend, 'lend', due || null); setLend(null); }} testID="circle-lend-save" />}>
        <DateField label="預計歸還日（可不填）" value={due} onChange={setDue} testID="circle-lend-due" />
      </BottomSheet>

      <BottomSheet visible={!!invite} onClose={() => { setInvite(null); setReplyError(null); }} title={`邀請加入「${st.name}」`} testID="circle-invite-sheet"
        footer={<Button label="收下回覆碼" block loading={busy} onPress={() => void takeReply()} testID="circle-reply-accept" />}>
        <Notice tone="info" text="QR Code 內含親友圈金鑰，只給要加入的親友看。15 分鐘內有效、只能用一次。" />
        {sensitive.locked ? <SensitiveGate onUnlock={() => void sensitive.unlock()} label="解鎖以顯示邀請碼" /> : (<>
          {invite ? <QrCode value={invite.code} testID="circle-invite-qr" /> : null}
          <Text selectable numberOfLines={2} style={[t.type.caption, { color: t.c.muted }]} testID="circle-invite-text">{invite?.code}</Text>
        </>)}
        <FormField label="對方的回覆碼" value={replyText} onChangeText={setReplyText} placeholder="homeinv1:…" multiline autoCapitalize="none" autoCorrect={false} style={{ minHeight: 72, textAlignVertical: 'top' }} testID="circle-reply-input" />
        {replyError ? <Notice text={replyError} testID="circle-reply-error" /> : null}
      </BottomSheet>

      <ConfirmDialog
        visible={!!confirm}
        title={confirm?.kind === 'leave' ? `退出「${st.name}」？` : confirm ? `把 ${confirm.nick} 移出親友圈？` : ''}
        message={confirm?.kind === 'leave'
          ? '你家分享的物品會從圈裡消失，這台的親友圈金鑰與快取會刪除。借出中的紀錄保留在你家。要再加入需要重新邀請。'
          : '會更換親友圈金鑰並換掉你家的唯讀權杖：對方之後讀不到新內容。已經看過的內容無法收回。'}
        confirmLabel={confirm?.kind === 'leave' ? '退出' : '移出'}
        onConfirm={() => { const c = confirm; setConfirm(null); if (c?.kind === 'leave') void leave(); else if (c) void removeMember(c.household); }}
        onCancel={() => setConfirm(null)}
      />
    </Screen>
  );
}
