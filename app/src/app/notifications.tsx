import { groupByDay, MODULE_REGISTRY, nextDigest, taipeiDay, todayTaipei, type ModuleKey, type NotifyView } from '@home/shared';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Badge, Button, Chip, DayHeader, EmptyState, SegmentedControl, useToast } from '../components';
import { handledNotices, type HandledNotice } from '../data/history';
import { prefsOf, statesOf } from '../data/notifications';
import { mutations } from '../data/mutations';
import { useSession } from '../data/session';
import { runNotifyAction } from '../features/notifyActions';
import { useNotifications } from '../features/useNotifications';
import { useTheme } from '../theme';
import { NOTIFY_ICON } from '../features/icons';
import { IconTile } from '../components/Icon';
import { maskNotices, visibleByCategory } from '../data/moduleLock';
import { useModuleLocks } from '../features/AppLock';

const ACCENT: Record<ModuleKey, 'inventory' | 'ledger' | 'plans' | 'vehicle' | 'life'> = { inventory: 'inventory', ledger: 'ledger', plans: 'plans', vehicle: 'vehicle', life: 'life', pet: 'plans', smarthome: 'inventory', network: 'inventory' };

/** 通知中心：依模組篩選、全部已讀；每則一個主要動作＋明天再提醒＋略過，皆可復原 */
export default function Notifications() {
  const t = useTheme();
  const toast = useToast();
  const router = useRouter();
  const { sync, me, mutate } = useSession();
  // #94：上鎖且還沒解鎖的模組不列內容，只寫「家計簿有 2 筆待處理」
  const { hidden } = useModuleLocks();
  const all = useNotifications();
  const masked = useMemo(() => maskNotices(all, hidden), [all, hidden]);
  const list = masked.shown;
  const [filter, setFilter] = useState<ModuleKey | 'all'>('all');
  const [view, setView] = useState<'open' | 'handled'>('open');
  const handled = useMemo(() => (me ? visibleByCategory(handledNotices(sync, me.id, new Date().toISOString()), hidden) : []), [sync, me, hidden]);
  if (!me) return null;
  const modules = MODULE_REGISTRY.filter((m) => list.some((n) => n.module === m.key));
  const shown = list.filter((n) => filter === 'all' || n.module === filter);
  const unread = shown.filter((n) => !n.read);

  /** 改狀態並提供復原（先記下原本狀態再寫入） */
  const setState = (n: NotifyView, fields: Parameters<typeof mutations.notifyState>[2], message: string) => {
    const prev = statesOf(sync, me.id).get(n.key);
    mutate(mutations.notifyState(me.id, n.key, fields));
    toast.show({ message, onUndo: async () => mutate(mutations.revertNotify(me.id, n.key, prev)) });
  };
  const act = (n: NotifyView) => {
    const prev = statesOf(sync, me.id).get(n.key);
    const r = runNotifyAction(sync, n, me.id, mutate, router);
    if (typeof r === 'string') return toast.show({ message: r });
    const now = new Date().toISOString();
    mutate(mutations.notifyState(me.id, n.key, r.done ? { state: 'Done', readAt: now, ...memo(n, now) } : { readAt: now }));
    if (r.done) toast.show({ message: r.message, onUndo: async () => { if (r.undo) mutate(r.undo); mutate(mutations.revertNotify(me.id, n.key, prev)); } });
  };
  const snooze = (n: NotifyView) => {
    const until = new Date(nextDigest(Date.now(), prefsOf(sync, me.id).settings));
    setState(n, { state: 'Snoozed', snoozeUntil: until.toISOString(), readAt: null }, `明天 ${prefsOf(sync, me.id).settings.digestTime} 再提醒「${n.title}」`);
  };
  const dismiss = (n: NotifyView) => {
    setState(n, { state: 'Dismissed', ...memo(n, new Date().toISOString()) }, `已略過「${n.title}」`);
  };

  /** 恢復成待處理（條件還在時會再出現） */
  const reopen = (h: HandledNotice) => {
    mutate(mutations.notifyState(me.id, h.key, { state: 'Open', readAt: null, snoozeUntil: null, handledAt: null }));
    toast.show({ message: `已將「${h.title}」移回待處理` });
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 60, gap: t.space[3] }}>
        <BackHeader title="通知" actions={[{ icon: 'settings', label: '通知設定', onPress: () => router.push('/notification-settings') }]} />
        <SegmentedControl value={view} onChange={setView} options={[{ value: 'open', label: `待處理・${all.length}` }, { value: 'handled', label: '已處理' }]} testID="nf-view" />
        {view === 'handled' ? (
          <>
            {!handled.length ? <EmptyState icon="done" text="近 30 天沒有處理過的通知。完成或略過的通知會留在這裡。" testID="nf-handled-empty" /> : null}
            {groupByDay(handled, todayTaipei(), (h) => taipeiDay(h.at)).map((g) => (
              <View key={g.date} style={{ gap: t.space[2] }} testID={`nf-day-${g.date}`}>
                <DayHeader label={g.label} count={g.rows.length} />
                {g.rows.map((h) => (
                  <View key={h.key} testID={`nf-handled-${h.title}`} style={{ backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, padding: t.space[4], gap: 4 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                      <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{h.title}</Text>
                      <Badge label={h.state === 'Done' ? '完成' : '略過'} tone={h.state === 'Done' ? 'ok' : 'neutral'} />
                    </View>
                    <Text style={[t.type.caption, { color: t.c.muted }]}>{new Date(h.at).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Taipei' })}{h.body ? `・${h.body}` : ''}</Text>
                    {h.state === 'Dismissed' ? (
                      <Pressable accessibilityRole="button" onPress={() => reopen(h)} hitSlop={8} testID={`nf-reopen-${h.title}`}><Text style={[t.type.control, { color: t.accent }]}>移回待處理</Text></Pressable>
                    ) : null}
                  </View>
                ))}
              </View>
            ))}
          </>
        ) : (
        <>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          <Chip role="radio" label={`全部 ${list.length}`} selected={filter === 'all'} onPress={() => setFilter('all')} testID="nf-all" />
          {modules.map((m) => <Chip key={m.key} role="radio" label={`${m.name} ${list.filter((n) => n.module === m.key).length}`} selected={filter === m.key} onPress={() => setFilter(m.key)} testID={`nf-${m.key}`} />)}
        </View>
        {unread.length ? (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[t.type.caption, { color: t.c.muted, flex: 1 }]} testID="nf-unread">{unread.length} 則未讀</Text>
            <Button label="全部已讀" variant="outline" size="sm" onPress={() => { mutate(mutations.markAllRead(me.id, unread.map((n) => n.key), new Date().toISOString())); toast.show({ message: `已將 ${unread.length} 則標為已讀` }); }} testID="nf-read-all" />
          </View>
        ) : null}
        {filter === 'all' ? masked.locked.map((g) => (
          <View key={g.module} testID={`nf-locked-${g.module}`} style={{ backgroundColor: t.c.surfaceSubtle, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, padding: t.space[4], flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
            <IconTile name="key" tint={t.c.surface} color={t.c.ink2} size={32} />
            <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{g.text}</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>已上鎖</Text>
          </View>
        )) : null}
        {!shown.length && !masked.locked.length ? <EmptyState icon="bell" text="目前沒有通知。庫存不足、即將到期、該保養、待辦到期時會出現在這裡。" testID="nf-empty" /> : null}
        {shown.map((n) => {
          const accent = t.c[ACCENT[n.module]];
          return (
            <View key={n.key} testID={`nf-item-${n.title}`} style={{ backgroundColor: n.read ? t.c.surface : t.c.surfaceSubtle, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, padding: t.space[4], gap: t.space[2] }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                <IconTile name={NOTIFY_ICON[n.category]} tint={t.c[`${ACCENT[n.module]}Tint` as keyof typeof t.c] as string} color={accent} size={32} />
                {!n.read ? <View accessibilityLabel="未讀" style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.c.danger }} /> : null}
                <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{n.title}</Text>
              </View>
              {n.body ? <Text style={[t.type.caption, { color: t.c.ink2 }]}>{n.body}</Text> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], flexWrap: 'wrap' }}>
                {n.actionLabel ? <Button label={n.actionLabel} size="sm" onPress={() => act(n)} testID={`nf-act-${n.title}`} /> : null}
                <Pressable accessibilityRole="button" onPress={() => snooze(n)} hitSlop={8} testID={`nf-snooze-${n.title}`}><Text style={[t.type.control, { color: t.c.ink2 }]}>明天再提醒</Text></Pressable>
                <Pressable accessibilityRole="button" onPress={() => dismiss(n)} hitSlop={8} testID={`nf-dismiss-${n.title}`}><Text style={[t.type.control, { color: t.c.muted }]}>略過</Text></Pressable>
              </View>
            </View>
          );
        })}
        </>
        )}
        <Text style={[t.type.micro, { color: t.c.muted }]}>通知依家裡的資料自動產生，只存在你們的裝置・{todayTaipei().replace(/-/g, '/')}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

/** 處理時記下標題與內容，條件消失後在「已處理」仍看得到 */
function memo(n: NotifyView, now: string) {
  return { title: n.title, body: n.body ?? '', category: n.category, handledAt: now };
}
