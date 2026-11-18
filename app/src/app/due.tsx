import { todayTaipei } from '@home/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Button, EmptyState, SegmentedControl, SwipeGroup, SwipeHint, SwipeRow, useToast, type SwipeAction } from '../components';
import { Icon, IconTile, type IconName } from '../components/Icon';
import { DUE_BUCKET_LABEL, dueViews, type DueBucket, type DueKind, type DueView } from '../data/history';
import { itemViews, type ScheduleRow } from '../data/inventory';
import { getRow } from '../data/sync';
import { mutations } from '../data/mutations';
import { useSession } from '../data/session';
import { isModuleOn } from '../data/modules';
import { vehicleById } from '../data/vehicle';
import { useTheme } from '../theme';

type Filter = 'all' | DueKind;
const KIND_ICON: Record<DueKind, IconName> = { expiry: 'expiry', maintenance: 'service', warranty: 'warranty', vehicle: 'car' };

/** 到期總覽：效期、保養、保固、車輛，依已過期／7 天內／30 天內分組 */
export default function Due() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { sync, mutate } = useSession();
  // 桌面小工具帶 ?filter=expiry／maintenance 進來
  const { filter: initial } = useLocalSearchParams<{ filter?: string }>();
  const [filter, setFilter] = useState<Filter>(initial === 'expiry' || initial === 'maintenance' || initial === 'warranty' || initial === 'vehicle' ? initial : 'all');
  const today = todayTaipei();
  const all = useMemo(() => dueViews(sync, today), [sync, today]);
  const count = (k: DueKind) => all.filter((d) => d.kind === k).length;
  const shown = all.filter((d) => filter === 'all' || d.kind === filter);
  const buckets = (['overdue', 'week', 'month'] as DueBucket[]).map((b) => ({ b, rows: shown.filter((d) => d.bucket === b) })).filter((g) => g.rows.length);

  const open = (d: DueView) => router.push(d.vehicle ? (d.vehicle.upcoming.kind === 'policy' ? '/vehicle/insurance' : '/vehicle') : d.assetId ? `/asset/${d.itemId}` : `/item/${d.itemId}`);
  const plansOn = isModuleOn(sync, 'plans');
  /** 車輛到期項目轉成家庭計劃待辦（#37 模組關聯） */
  const vehicleTodo = (d: DueView) => {
    const v = d.vehicle ? vehicleById(sync, d.vehicle.id) : undefined;
    if (!v || !d.vehicle) return;
    const m = mutations.vehicleTodo(sync, v, d.vehicle.upcoming, today);
    if (typeof m === 'string') return toast.show({ message: m });
    mutate(m);
    const id = m.ids!.id;
    toast.show({ message: `已轉成待辦「${v.name}${d.vehicle.upcoming.label}」`, onUndo: async () => mutate(mutations.deletePlan(id)) });
  };
  /** 效期批次：整批用完或丟棄（可復原） */
  const batchOut = (d: DueView, type: 'Use' | 'Discard') => {
    const item = itemViews(sync).find((i) => i.id === d.itemId);
    if (!item || !d.batchId) return;
    const m = mutations.batchOut(sync, item, d.batchId, type);
    if (typeof m === 'string') return toast.show({ message: m });
    mutate(m);
    toast.show({ message: type === 'Use' ? `已標記「${item.name}」這批用完` : `已丟棄這批「${item.name}」`, onUndo: async () => mutate(mutations.undoTransaction(sync, m.txId)) });
  };
  /** 保養排程：延後 7 天或略過這次（從今天重算），復原還原原本日期 */
  const reschedule = (d: DueView, how: 'postpone' | 'skip') => {
    const sch = d.scheduleId ? getRow<ScheduleRow>(sync, 'schedule', d.scheduleId) : undefined;
    if (!sch) return;
    const prev = sch.nextDueAt; // 先記下：套用後同一列會被更新
    const m = how === 'postpone' ? mutations.postponeSchedule(sch) : mutations.skipSchedule(sch, today);
    if (typeof m === 'string') return toast.show({ message: m });
    mutate(m);
    toast.show({ message: how === 'postpone' ? `已把「${d.title}」延後 7 天` : `已略過這次「${d.title}」，下次 ${String(m.ops[0].fields?.nextDueAt ?? '').replace(/-/g, '/')}`, onUndo: async () => mutate(mutations.setScheduleDue(sch.id, prev)) });
  };
  /** 保固：不再提醒（可復原） */
  const muteWarranty = (d: DueView) => {
    if (!d.assetId) return;
    mutate(mutations.setWarrantyReminder(d.assetId, true));
    toast.show({ message: `已關閉「${d.title.replace(/・保固.*$/, '')}」保固提醒`, onUndo: async () => mutate(mutations.setWarrantyReminder(d.assetId!, false)) });
  };
  const actionsOf = (d: DueView): [SwipeAction, SwipeAction] | [SwipeAction] =>
    d.kind === 'expiry'
      ? [{ label: '已用完', icon: 'done', onPress: () => batchOut(d, 'Use') }, { label: '丟棄', icon: 'delete', onPress: () => batchOut(d, 'Discard') }]
      : d.kind === 'maintenance'
        ? [{ label: '延後 7 天', icon: 'postpone', onPress: () => reschedule(d, 'postpone') }, { label: '略過這次', icon: 'repeat', color: t.c.warning, onPress: () => reschedule(d, 'skip') }]
        : d.kind === 'vehicle'
          ? plansOn ? [{ label: '轉成待辦', icon: 'todo', onPress: () => vehicleTodo(d) }] : [{ label: '查看', icon: 'open', onPress: () => open(d) }]
          : [{ label: '不再提醒', icon: 'bell', color: t.c.warning, onPress: () => muteWarranty(d) }];

  const tone = (d: DueView) => (d.bucket === 'overdue' ? [t.c.dangerTint, t.c.danger] : d.bucket === 'week' ? [t.c.warningTint, t.c.warning] : d.kind === 'warranty' ? [t.c.infoTint, t.c.info] : [t.c.inventoryTint, t.c.inventory]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingBottom: 60, gap: t.space[3] }}>
        <BackHeader title="到期總覽" />
        <SegmentedControl
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: `全部・${all.length}` },
            { value: 'expiry', label: `效期・${count('expiry')}` },
            { value: 'maintenance', label: `保養・${count('maintenance')}` },
            { value: 'warranty', label: `保固・${count('warranty')}` },
            ...(count('vehicle') ? [{ value: 'vehicle' as const, label: `車輛・${count('vehicle')}` }] : []),
          ]}
          testID="due-filter"
        />
        {shown.length ? <SwipeHint text="向左滑可標記用完、丟棄、延後或不再提醒" /> : null}
        {!shown.length ? <EmptyState icon="done" text="30 天內沒有要到期的東西。有填效期的食品、設定了保養排程或保固日期的設備，快到期時會列在這裡。" testID="due-empty" /> : null}
        {buckets.map((g) => (
          <View key={g.b} style={{ gap: t.space[2] }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: t.space[1] }}>
              <Text style={[t.type.label, { color: g.b === 'overdue' ? t.c.danger : t.c.ink2 }]}>{DUE_BUCKET_LABEL[g.b]}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{g.rows.length}</Text>
            </View>
            <SwipeGroup>
              {g.rows.map((d) => (
                <SwipeRow key={d.key} id={d.key} onPress={() => open(d)} actions={actionsOf(d)} testID={`due-${d.title}`}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                    <IconTile name={KIND_ICON[d.kind]} tint={tone(d)[0]} color={tone(d)[1]} size={36} />
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text style={[t.type.bodyStrong, { color: t.c.ink }]} numberOfLines={1}>{d.title}</Text>
                      <Text style={[t.type.caption, { color: d.bucket === 'overdue' ? t.c.danger : t.c.muted }]}>{d.sub}</Text>
                    </View>
                    {d.kind === 'expiry' && d.bucket === 'overdue' ? (
                      <Button label="丟棄" size="sm" variant="outline" onPress={() => batchOut(d, 'Discard')} testID={`due-discard-${d.title}`} />
                    ) : d.kind === 'maintenance' && d.days <= 0 ? (
                      <Button label="去完成" size="sm" variant="outline" onPress={() => open(d)} />
                    ) : (
                      <Icon name="forward" size={18} color={t.c.muted} />
                    )}
                  </View>
                </SwipeRow>
              ))}
            </SwipeGroup>
          </View>
        ))}
        {shown.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>點一筆開物品或設備頁，可以標記用完、修改效期或完成保養。</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}
