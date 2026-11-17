import { todayTaipei } from '@home/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Button, Card, EmptyState, SegmentedControl, useToast } from '../components';
import { Icon, IconTile, type IconName } from '../components/Icon';
import { DUE_BUCKET_LABEL, dueViews, type DueBucket, type DueKind, type DueView } from '../data/history';
import { batchViews, itemViews } from '../data/inventory';
import { mutations } from '../data/mutations';
import { useSession } from '../data/session';
import { useTheme } from '../theme';

type Filter = 'all' | DueKind;
const KIND_ICON: Record<DueKind, IconName> = { expiry: 'expiry', maintenance: 'service', warranty: 'warranty' };

/** 到期總覽：效期、保養、保固，依已過期／7 天內／30 天內分組 */
export default function Due() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { sync, mutate } = useSession();
  // 桌面小工具帶 ?filter=expiry／maintenance 進來
  const { filter: initial } = useLocalSearchParams<{ filter?: string }>();
  const [filter, setFilter] = useState<Filter>(initial === 'expiry' || initial === 'maintenance' || initial === 'warranty' ? initial : 'all');
  const today = todayTaipei();
  const all = useMemo(() => dueViews(sync, today), [sync, today]);
  const count = (k: DueKind) => all.filter((d) => d.kind === k).length;
  const shown = all.filter((d) => filter === 'all' || d.kind === filter);
  const buckets = (['overdue', 'week', 'month'] as DueBucket[]).map((b) => ({ b, rows: shown.filter((d) => d.bucket === b) })).filter((g) => g.rows.length);

  const open = (d: DueView) => router.push(d.assetId ? `/asset/${d.itemId}` : `/item/${d.itemId}`);
  /** 過期批次直接丟棄（可復原） */
  const discard = (d: DueView) => {
    const item = itemViews(sync).find((i) => i.id === d.itemId);
    const batch = item && batchViews(sync, item.id).find((b) => b.id === d.batchId);
    if (!item || !batch) return;
    const m = mutations.transaction(sync, item, { type: 'Discard', quantity: batch.remaining, unit: item.baseUnit, reason: '過期' });
    if (typeof m === 'string') return toast.show({ message: m });
    mutate(m);
    toast.show({ message: `已丟棄過期的「${item.name}」`, onUndo: async () => mutate(mutations.undoTransaction(sync, m.txId)) });
  };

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
          ]}
          testID="due-filter"
        />
        {!shown.length ? <EmptyState icon="done" text="30 天內沒有要到期的東西。有填效期的食品、設定了保養排程或保固日期的設備，快到期時會列在這裡。" testID="due-empty" /> : null}
        {buckets.map((g) => (
          <View key={g.b} style={{ gap: t.space[2] }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: t.space[1] }}>
              <Text style={[t.type.label, { color: g.b === 'overdue' ? t.c.danger : t.c.ink2 }]}>{DUE_BUCKET_LABEL[g.b]}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{g.rows.length}</Text>
            </View>
            {g.rows.map((d) => (
              <Pressable key={d.key} accessibilityRole="button" onPress={() => open(d)} testID={`due-${d.title}`}>
                <Card style={{ padding: t.space[3], flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                  <IconTile name={KIND_ICON[d.kind]} tint={tone(d)[0]} color={tone(d)[1]} size={36} />
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={[t.type.bodyStrong, { color: t.c.ink }]} numberOfLines={1}>{d.title}</Text>
                    <Text style={[t.type.caption, { color: d.bucket === 'overdue' ? t.c.danger : t.c.muted }]}>{d.sub}</Text>
                  </View>
                  {d.kind === 'expiry' && d.bucket === 'overdue' ? (
                    <Button label="丟棄" size="sm" variant="outline" onPress={() => discard(d)} testID={`due-discard-${d.title}`} />
                  ) : d.kind === 'maintenance' && d.days <= 0 ? (
                    <Button label="去完成" size="sm" variant="outline" onPress={() => open(d)} />
                  ) : (
                    <Icon name="forward" size={18} color={t.c.muted} />
                  )}
                </Card>
              </Pressable>
            ))}
          </View>
        ))}
        {shown.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>點一筆開物品或設備頁，可以標記用完、修改效期或完成保養。</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}
