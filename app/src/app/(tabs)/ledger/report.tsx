import { formatNtd, ledgerHints, todayTaipei } from '@home/shared';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Card, EmptyState, ModuleHeader } from '../../../components';
import { budgetsFor, entryViews, expenseByCategory, monthSeries, monthSummary, prevAverage, unplannedFor } from '../../../data/ledger';
import { useSession } from '../../../data/session';
import { useTheme } from '../../../theme';

/** 報表（家庭共用帳）：近 6 個月長條，點長條切換月份，下方指標、分布與提示同步 */
export default function LedgerReport() {
  const t = useTheme();
  const { sync, me, openPersonal } = useSession();
  const current = todayTaipei().slice(0, 7);
  const [month, setMonth] = useState(current);
  const entries = useMemo(() => entryViews(sync, me?.id ?? null, openPersonal).filter((e) => !e.ownerUserId), [sync, me, openPersonal]);
  const series = monthSeries(entries, current, 6);
  const max = Math.max(1, ...series.map((x) => x.expense));
  const summary = monthSummary(entries, month);
  const prev = monthSummary(entries, series[Math.max(0, series.findIndex((x) => x.month === month) - 1)]?.month ?? month);
  const change = prev.expense > 0 && month !== series[0].month ? Math.round((summary.expense / prev.expense - 1) * 100) : null;
  const hints = ledgerHints({ month, byCategory: expenseByCategory(entries, month), prevAvg: prevAverage(entries, month), budgets: budgetsFor(sync, month), unplanned: unplannedFor(sync, month) });
  const total = Math.max(1, summary.expense);
  // issue 235：近 6 個月都沒有支出時收起長條圖，只留空白提示
  const anyExpense = series.some((x) => x.expense > 0);

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.ledgerBg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 40, gap: t.space[4] }}>
        <ModuleHeader title="報表" />
        <Text style={[t.type.caption, { color: t.c.muted }]}>家庭共用帳・近 6 個月支出</Text>
        {!anyExpense ? <EmptyState icon="report" text="近 6 個月還沒有支出。記帳後，這裡會比較每個月花了多少。" testID="report-empty" /> : (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 160, gap: t.space[2] }} accessibilityRole="tablist" testID="report-bars">
          {series.map((x) => {
            const on = x.month === month;
            return (
              <Pressable key={x.month} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={`${Number(x.month.slice(5))} 月 ${formatNtd(x.expense)}`} onPress={() => setMonth(x.month)} testID={`bar-${x.month}`} style={{ flex: 1, alignItems: 'center', gap: 4, height: '100%', justifyContent: 'flex-end' }}>
                <View style={{ width: '70%', height: Math.max(4, (x.expense / max) * 120), borderRadius: t.radius.sm, backgroundColor: on ? t.accent : t.c.ledgerBorder }} />
                <Text style={[t.type.micro, { color: on ? t.accent : t.c.muted, fontWeight: on ? '700' : '500' }]}>{Number(x.month.slice(5))} 月</Text>
              </Pressable>
            );
          })}
        </View>
        )}

        <Card testID="report-metrics">
          <Text style={[t.type.label, { color: t.c.muted }]}>{month.slice(0, 4)} 年 {Number(month.slice(5))} 月</Text>
          <View style={{ flexDirection: 'row', gap: t.space[4], flexWrap: 'wrap' }}>
            <Metric label="支出" value={formatNtd(summary.expense)} testID="report-expense" />
            <Metric label="收入" value={formatNtd(summary.income)} />
            <Metric label="結餘" value={formatNtd(summary.balance)} />
            {change !== null ? <Metric label="比上月" value={`${change > 0 ? '+' : ''}${change}%`} /> : null}
          </View>
        </Card>

        {hints.length ? (
          <View style={{ gap: t.space[2] }} testID="report-hints">
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>提示</Text>
            {hints.map((h) => (
              <View key={h} style={{ backgroundColor: t.c.ledgerTint, borderRadius: t.radius.md, padding: t.space[3] }}>
                <Text style={[t.type.control, { color: t.c.ledgerStrong }]}>{h}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {anyExpense ? <View style={{ gap: t.space[2] }}>
          <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>支出分布</Text>
          {!summary.byCategory.length ? <EmptyState icon="report" text="這個月沒有支出。" /> : null}
          {summary.byCategory.map((c) => (
            <View key={c.key} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
              <Text style={[t.type.body, { color: t.c.ink, width: 72 }]}>{c.name}</Text>
              <View style={{ flex: 1, height: 10, borderRadius: 5, backgroundColor: t.c.ledgerBorder }}>
                <View style={{ width: `${(c.amount / total) * 100}%`, height: 10, borderRadius: 5, backgroundColor: t.c[c.color as keyof typeof t.c] as string }} />
              </View>
              <Text style={[t.type.caption, { color: t.c.ink2, width: 40, textAlign: 'right' }]}>{Math.round((c.amount / total) * 100)}%</Text>
            </View>
          ))}
        </View> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Metric({ label, value, testID }: { label: string; value: string; testID?: string }) {
  const t = useTheme();
  return (
    <View>
      <Text style={[t.type.caption, { color: t.c.muted }]}>{label}</Text>
      <Text style={[t.type.bodyStrong, { color: t.c.ink }]} testID={testID}>{value}</Text>
    </View>
  );
}
