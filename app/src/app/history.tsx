import { filterByPeriod, formatNtd, groupByMonth, type Period } from '@home/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Badge, Card, Chip, DayHeader, EmptyState, FormField, MonthHeader, PeriodFilter, SegmentedControl, SwipeGroup, SwipeRow, useToast } from '../components';
import { Icon, IconTile, type IconName } from '../components/Icon';
import { activityViews, disposalStats, disposalViews, type ActivityType, type ActivityView, type DisposalView } from '../data/history';
import { mutations } from '../data/mutations';
import { useSession } from '../data/session';
import { liveRows } from '../data/sync';
import { useTheme } from '../theme';
import { useToday } from '../data/today';

type Tab = 'activity' | 'disposal';
type TypeFilter = 'all' | ActivityType;
const TYPE_LABEL: Record<ActivityType, string> = { In: '入庫', Use: '用掉', Discard: '丟棄', Adjust: '盤點調整' };
const TYPE_ICON: Record<ActivityType, IconName> = { In: 'add', Use: 'minus', Discard: 'delete', Adjust: 'adjust' };

/** 紀錄：全家異動紀錄、丟棄與替換 */
export default function History() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ tab?: Tab }>();
  const { sync, me, mutate } = useSession();
  const [tab, setTab] = useState<Tab>(params.tab === 'disposal' ? 'disposal' : 'activity');
  const [q, setQ] = useState('');
  const [type, setType] = useState<TypeFilter>('all');
  const [who, setWho] = useState<string | null>(null);
  const [kind, setKind] = useState<'all' | 'asset' | 'consumable'>('all');
  const [actPeriod, setActPeriod] = useState<Period>({ kind: 'all' });
  const [dispPeriod, setDispPeriod] = useState<Period>({ kind: 'all' });
  const today = useToday();
  const members = useMemo(() => liveRows<{ id: string; displayName: string }>(sync, 'member'), [sync]);
  const name = useMemo(() => { const m = new Map(members.map((x) => [x.id, x.displayName])); return (id: string | null) => (id ? m.get(id) ?? null : null); }, [members]);
  const activity = useMemo(() => activityViews(sync, { me: me?.id ?? null, nowIso: new Date().toISOString(), name }), [sync, me, name]);
  const disposals = useMemo(() => disposalViews(sync, name), [sync, name]);
  const stats = disposalStats(disposals, today);

  const term = q.trim().toLowerCase();
  const shown = filterByPeriod(activity.filter((a) => (type === 'all' || a.type === type) && (!who || a.by === who) && (!term || a.name.toLowerCase().includes(term))), actPeriod, today, (a) => a.date);
  const shownDisposals = filterByPeriod(disposals.filter((d) => kind === 'all' || d.kind === kind), dispPeriod, today, (d) => d.date);
  const open = (itemId: string, asset: boolean) => router.push(asset ? `/asset/${itemId}` : `/item/${itemId}`);

  const undo = (a: ActivityView) => {
    mutate(mutations.undoTransaction(sync, a.txId));
    toast.show({ message: `已撤銷「${a.name}」${a.qtyText}` });
  };

  const activityRow = (a: ActivityView) => {
    const tone = a.type === 'In' ? [t.c.inventoryTint, t.c.inventory] : a.type === 'Discard' ? [t.c.dangerTint, t.c.danger] : a.type === 'Adjust' ? [t.c.infoTint, t.c.info] : [t.c.surfaceSubtle, t.c.ink2];
    const body = (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
        <IconTile name={TYPE_ICON[a.type]} tint={tone[0]} color={tone[1]} size={32} />
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <Text style={[t.type.bodyStrong, { color: t.c.ink }]} numberOfLines={1}>{a.name}</Text>
          <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1}>
            {[new Date(a.at).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Taipei' }), a.byName, a.note].filter(Boolean).join('・')}
          </Text>
        </View>
        <Text style={[t.type.bodyStrong, { color: a.type === 'In' || a.qtyText.startsWith('+') ? t.c.inventory : a.type === 'Discard' ? t.c.danger : t.c.ink2 }]}>{a.qtyText}</Text>
      </View>
    );
    if (a.undoable) {
      return (
        <SwipeRow key={a.txId} id={a.txId} testID={`act-${a.name}`} onPress={() => open(a.itemId, false)} actions={[{ label: '撤銷', icon: 'undo', onPress: () => undo(a) }]}>
          {body}
        </SwipeRow>
      );
    }
    return (
      <Pressable key={a.txId} accessibilityRole="button" onPress={() => open(a.itemId, false)} testID={`act-${a.name}`}>
        <Card style={{ padding: t.space[3] }}>{body}</Card>
      </Pressable>
    );
  };

  const disposalRow = (d: DisposalView) => (
    <Pressable key={d.key} accessibilityRole="button" onPress={() => open(d.itemId, d.kind === 'asset')} testID={`disp-${d.name}`}>
      <Card style={{ padding: t.space[3], flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
        <IconTile name={d.replacedBy ? 'replace' : d.kind === 'asset' ? 'asset' : 'delete'} tint={d.tone === 'danger' ? t.c.dangerTint : t.c.surfaceSubtle} color={d.tone === 'danger' ? t.c.danger : t.c.muted} size={36} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={[t.type.bodyStrong, { color: t.c.ink }]} numberOfLines={1}>{d.name}</Text>
          <Text style={[t.type.caption, { color: t.c.muted }]}>
            {[d.detail, d.value != null ? `約 ${formatNtd(d.value)}` : null, d.byName].filter(Boolean).join('・')}
          </Text>
          {d.replacedBy ? <Text style={[t.type.caption, { color: t.c.inventory }]}>換成「{d.replacedBy.name}」</Text> : null}
        </View>
        <Badge label={d.label} tone={d.tone === 'danger' ? 'danger' : 'neutral'} />
      </Card>
    </Pressable>
  );

  const months = groupByMonth(shownDisposals, today, (d) => d.date);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 60, gap: t.space[3] }}>
        <BackHeader title="紀錄" />
        <SegmentedControl value={tab} onChange={setTab} options={[{ value: 'activity', label: '異動紀錄' }, { value: 'disposal', label: `丟棄與替換・${disposals.length}` }]} testID="history-tab" />

        {tab === 'activity' ? (
          <>
            <FormField label="" value={q} onChangeText={setQ} placeholder="搜尋物品" testID="history-search" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: t.space[2] }}>
              <Chip role="radio" label="全部" selected={type === 'all' && !who} onPress={() => { setType('all'); setWho(null); }} testID="act-f-all" />
              {(Object.keys(TYPE_LABEL) as ActivityType[]).map((k) => <Chip key={k} role="radio" label={TYPE_LABEL[k]} selected={type === k} onPress={() => setType(type === k ? 'all' : k)} testID={`act-f-${k}`} />)}
              {members.length > 1 ? members.map((m) => <Chip key={m.id} role="radio" icon="user" label={m.displayName} selected={who === m.id} onPress={() => setWho(who === m.id ? null : m.id)} testID={`act-who-${m.displayName}`} />) : null}
            </ScrollView>
            <PeriodFilter value={actPeriod} onChange={setActPeriod} testID="act-period" />
            {!shown.length ? <EmptyState icon="history" text={activity.length ? '這段期間沒有符合的異動，換個篩選條件或期間試試。' : '還沒有異動。入庫、用掉、丟棄、盤點都會記在這裡，全家共用。'} testID="history-empty" /> : null}
            {groupByMonth(shown.slice(0, 300), today, (a) => a.date).map((m) => (
              <View key={m.month} style={{ gap: t.space[2] }} testID={`act-month-${m.month}`}>
                <MonthHeader label={m.label} count={m.count} />
                {m.days.map((g) => (
                  <View key={g.date} style={{ gap: t.space[2] }}>
                    <DayHeader label={g.label} count={g.rows.length} />
                    <SwipeGroup>{g.rows.map(activityRow)}</SwipeGroup>
                  </View>
                ))}
              </View>
            ))}
            {shown.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>點一筆開物品頁；自己 24 小時內的異動可以左滑撤銷（採購入庫請到採購整筆撤銷）。</Text> : null}
          </>
        ) : (
          <>
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              {(['all', 'asset', 'consumable'] as const).map((k) => <Chip key={k} role="radio" label={{ all: '全部', asset: '設備', consumable: '耗材' }[k]} selected={kind === k} onPress={() => setKind(k)} testID={`disp-f-${k}`} />)}
            </View>
            <PeriodFilter value={dispPeriod} onChange={setDispPeriod} testID="disp-period" />
            {stats.count ? (
              <Card testID="disp-stats">
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={[t.type.body, { color: t.c.muted }]}>今年丟掉的耗材</Text>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{stats.priced ? `約 ${formatNtd(stats.value)}・` : ''}{stats.count} 次</Text>
                </View>
                {stats.top ? (
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={[t.type.body, { color: t.c.muted }]}>最常丟</Text>
                    <Text style={[t.type.body, { color: t.c.ink }]}>{stats.top.name}（{stats.top.times} 次）</Text>
                  </View>
                ) : null}
                {stats.priced ? <Text style={[t.type.micro, { color: t.c.muted }]}>金額依最近一次買價推估</Text> : null}
              </Card>
            ) : null}
            {!shownDisposals.length ? <EmptyState icon="delete" text={disposals.length ? '這段期間沒有丟棄紀錄，換個篩選或期間試試。' : '還沒有丟棄紀錄。設備壞了、送人、換新，或耗材過期丟掉，都會留在這裡。'} testID="disp-empty" /> : null}
            {months.map((g) => (
              <View key={g.month} style={{ gap: t.space[2] }} testID={`disp-month-${g.month}`}>
                <MonthHeader label={g.label} count={g.count} />
                {g.days.map((d) => (
                  <View key={d.date} style={{ gap: t.space[2] }}>
                    <DayHeader label={d.label} count={d.rows.length} />
                    {d.rows.map(disposalRow)}
                  </View>
                ))}
              </View>
            ))}
            {shownDisposals.some((d) => d.kind === 'asset') ? (
              <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                <Icon name="info" size={16} color={t.c.muted} />
                <Text style={[t.type.caption, { color: t.c.muted, flex: 1 }]}>已丟棄的設備不會出現在物品清單；點進去看完整歷史，也能恢復使用。</Text>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
