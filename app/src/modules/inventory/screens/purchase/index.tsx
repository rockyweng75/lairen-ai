import { filterByPeriod, formatNtd, groupByMonth, type Period } from '@home/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Badge, Card, Chip, DayHeader, EmptyState, FormField, MonthHeader, PeriodFilter } from '../../../../components';
import { IconTile } from '../../../../components/Icon';
import { filterPurchases, purchaseViews, SOURCE_SHORT, type PurchaseFilter, type PurchaseView } from '../../purchases';
import { useSession } from '../../../../data/session';
import { liveRows } from '../../../../data/sync';
import { useTheme } from '../../../../theme';
import { useToday } from '../../../../data/today';

const FILTERS: Array<{ key: PurchaseFilter; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'invoice', label: '電子發票' },
  { key: 'pending', label: '待補金額' },
  { key: 'unmapped', label: '有只記帳品項' },
];

/** 採購紀錄：搜尋商店、品項、發票號碼；期間篩選；月份＋日期分組；點一筆看入庫結果 */
export default function PurchaseList() {
  const t = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ filter?: PurchaseFilter }>();
  const { sync } = useSession();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<PurchaseFilter>(FILTERS.some((f) => f.key === params.filter) ? params.filter! : 'all');
  const members = useMemo(() => new Map(liveRows<{ id: string; displayName: string }>(sync, 'member').map((m) => [m.id, m.displayName])), [sync]);
  const all = useMemo(() => purchaseViews(sync, (id) => (id ? members.get(id) ?? null : null)), [sync, members]);
  const [period, setPeriod] = useState<Period>({ kind: 'all' });
  const today = useToday();
  const shown = filterByPeriod(filterPurchases(all, q, filter), period, today, (p) => p.date);
  const count = (f: PurchaseFilter) => filterPurchases(all, '', f).length;

  const sub = (p: PurchaseView) => {
    const res = [p.stocked ? `入庫 ${p.stocked}` : null, p.assets ? `設備 ${p.assets}` : null, p.ledgerOnly ? `只記帳 ${p.ledgerOnly}` : null].filter(Boolean).join('、');
    return [`${p.lineCount} 項`, res, p.createdByName].filter(Boolean).join('・');
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 60, gap: t.space[3] }}>
        <BackHeader title="採購紀錄" />
        <FormField label="" value={q} onChangeText={setQ} placeholder="搜尋商店、品項、發票號碼" testID="purchase-search" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: t.space[2] }} accessibilityRole="radiogroup">
          {FILTERS.map((f) => {
            const n = f.key === 'all' ? 0 : count(f.key);
            return <Chip key={f.key} role="radio" label={n && f.key !== 'invoice' ? `${f.label}・${n}` : f.label} selected={filter === f.key} onPress={() => setFilter(f.key)} testID={`purchase-f-${f.key}`} />;
          })}
        </ScrollView>
        <PeriodFilter value={period} onChange={setPeriod} testID="purchase-period" />
        {!shown.length ? (
          <EmptyState
            icon="receipt"
            testID="purchase-empty"
            text={all.length ? '這段期間沒有符合的採購，換個關鍵字、篩選或期間試試。' : '還沒有採購紀錄。掃發票、補登購買或在採購清單完成採購後，會列在這裡。'}
          />
        ) : null}
        {groupByMonth(shown, today, (p) => p.date, (p) => p.total).map((g) => (
          <View key={g.month} style={{ gap: t.space[2] }} testID={`purchase-month-${g.month}`}>
            <MonthHeader label={g.label} count={g.count} total={g.total || null} />
            {g.days.map((d) => (
              <View key={d.date} style={{ gap: t.space[2] }}>
                <DayHeader label={d.label} count={d.rows.length} testID={`purchase-day-${d.date}`} />
                {d.rows.map((p) => (
                  <Pressable key={p.id} accessibilityRole="button" onPress={() => router.push(`/purchase/${p.id}`)} testID={`purchase-${p.store || '未填商店'}`}>
                    <Card style={{ padding: t.space[3], flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                      <IconTile name="receipt" tint={p.pendingAmount ? t.c.ledgerTint : t.c.inventoryTint} color={p.pendingAmount ? t.c.ledgerStrong : t.c.inventory} size={36} />
                      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <Text style={[t.type.bodyStrong, { color: t.c.ink }]} numberOfLines={1}>{p.store || '未填商店'}</Text>
                        <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1}>{sub(p)}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 2 }}>
                        {p.pendingAmount ? <Badge label="待補金額" tone="pending" /> : p.personal && p.total == null ? <Badge label="個人帳" tone="neutral" /> : <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{formatNtd(p.total ?? 0)}</Text>}
                        <Badge label={SOURCE_SHORT[p.source]} tone={p.source === 'Invoice' ? 'info' : 'neutral'} />
                      </View>
                    </Card>
                  </Pressable>
                ))}
              </View>
            ))}
          </View>
        ))}
        {shown.length ? <Text style={[t.type.caption, { color: t.c.muted, textAlign: 'center' }]}>點任一筆看明細與入庫結果</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}
