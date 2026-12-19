import { addDays, COST_GROUP_LABEL, efficiency, isElectric, energyType, energyUnit, formatNtd, monthlyCosts, shiftMonth, vehicleStats, type CostGroup } from '@home/shared';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Card, Chip, EmptyState, ModuleHeader, Section } from '../../../components';
import { useSelectedVehicle } from '../../../features/VehicleContext';
import { useSession } from '../../../data/session';
import { recordsOf } from '../../../data/vehicle';
import { useTheme } from '../../../theme';
import { Icon } from '../../../components/Icon';
import { useToday } from '../../../data/today';

const GROUPS: CostGroup[] = ['energy', 'maintenance', 'fees', 'parking'];

/** 統計（近 6 個月）：總花費、每公里成本、平均油耗、月均里程；每月堆疊長條、油耗趨勢、花費組成、自動提示 */
export default function VehicleStats() {
  const t = useTheme();
  const { sync } = useSession();
  const { list, current: v, select } = useSelectedVehicle();
  const today = useToday();
  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(today.slice(0, 7), i - 5));
  const from = `${months[0]}-01`;
  const [picked, setPicked] = useState<string | null>(null);
  const color: Record<CostGroup, string> = { energy: t.accent, maintenance: t.c.warning, fees: t.c.info, parking: t.c.muted };

  const records = useMemo(() => (v ? recordsOf(sync, v.id) : []), [sync, v]);
  if (!v) {
    return (
      <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.vehicleBg }}>
        <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], gap: t.space[4] }}>
          <ModuleHeader title="統計" />
          <EmptyState icon="stats" text="先在總覽新增車輛與紀錄。" />
        </ScrollView>
      </SafeAreaView>
    );
  }
  const unit = energyUnit(v.kind);
  const stats = vehicleStats(records, from, today, [{ date: v.odometerAt, odometer: v.odometer }]);
  const monthly = monthlyCosts(records, months);
  const max = Math.max(1, ...monthly.map((m) => m.total));
  const eff = efficiency(records, energyType(v.kind));
  const recent = eff.points.slice(-8);
  const effMax = Math.max(1, ...recent.map((p) => p.value), eff.average ?? 0);
  const sel = monthly.find((m) => m.month === picked);
  const sorted = [...eff.points].sort((a, b) => b.value - a.value);

  // 自動提示
  const hints: string[] = [];
  if (stats.total > 0 && stats.groups.maintenance / stats.total >= 0.4) hints.push(`保養維修佔 ${Math.round((stats.groups.maintenance / stats.total) * 100)}%，比例偏高，可以比較保養廠報價。`);
  const last3 = eff.points.slice(-3);
  if (eff.average && last3.length === 3 && last3.every((p) => p.value < eff.average!)) hints.push(`最近 3 次${isElectric(v.kind) ? '電耗' : '油耗'}都低於平均，檢查胎壓或冷氣使用。`);
  const winter = eff.points.filter((p) => ['12', '01', '02'].includes(p.date.slice(5, 7)));
  const summer = eff.points.filter((p) => ['06', '07', '08'].includes(p.date.slice(5, 7)));
  if (winter.length && summer.length) {
    const avg = (xs: typeof winter) => xs.reduce((n, p) => n + p.value, 0) / xs.length;
    const diff = Math.round((avg(summer) / avg(winter) - 1) * 100);
    if (Math.abs(diff) >= 8) hints.push(`夏季${isElectric(v.kind) ? '電耗' : '油耗'}比冬季${diff > 0 ? '好' : '差'} ${Math.abs(diff)}%。`);
  }
  if (list.length > 1 && stats.costPerKm != null) {
    for (const o of list.filter((x) => x.id !== v.id)) {
      const os = vehicleStats(recordsOf(sync, o.id), from, today, [{ date: o.odometerAt, odometer: o.odometer }]);
      if (os.costPerKm != null) hints.push(`${v.name}每公里 ${stats.costPerKm} 元，${o.name} ${os.costPerKm} 元。`);
    }
  }

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.vehicleBg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 60, gap: t.space[4] }}>
        <ModuleHeader title="統計" />
        {list.length > 1 ? (
          <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
            {list.map((x) => <Chip key={x.id} role="radio" label={x.name} selected={x.id === v.id} onPress={() => select(x.id)} />)}
          </View>
        ) : null}
        <Text style={[t.type.caption, { color: t.c.muted }]}>{v.name}・近 6 個月（{months[0].replace('-', '/')}–{today.slice(0, 7).replace('-', '/')}）</Text>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[3] }}>
          {[
            ['總花費', formatNtd(stats.total), 'stat-total'],
            ['每公里成本', stats.costPerKm != null ? `NT$ ${stats.costPerKm}` : '—', 'stat-cpk'],
            [`平均${isElectric(v.kind) ? '電耗' : '油耗'}`, eff.average != null ? `${eff.average} ${unit.eff}` : '—', 'stat-eff'],
            ['月均里程', stats.monthlyKm != null ? `${stats.monthlyKm.toLocaleString('en-US')} km` : '資料不足', 'stat-monthly'],
          ].map(([label, value, id]) => (
            <Card key={id} style={{ width: '47%', flexGrow: 1, gap: 2 }}>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{label}</Text>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]} testID={id}>{value}</Text>
            </Card>
          ))}
        </View>
        <Text style={[t.type.caption, { color: t.c.muted }]}>
          每公里成本＝總花費 ÷ 行駛 {stats.km.toLocaleString('en-US')} km；月均里程只算完整月份（{stats.fullMonths} 個月）
        </Text>

        <Section title="每月花費">
          {/* issue 244：近 6 個月都沒有花費時收起長條圖與圖例 */}
          {!monthly.some((m) => m.total > 0) ? <EmptyState icon="stats" text="近 6 個月還沒有花費。記錄加油、保養或停車後，這裡會比較每個月花了多少。" testID="vstats-empty" /> : (
          <Card style={{ gap: t.space[3] }} testID="vstats-chart">
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 140, gap: t.space[2] }}>
              {monthly.map((m) => (
                <Pressable key={m.month} accessibilityRole="button" accessibilityLabel={`${Number(m.month.slice(5))} 月 ${formatNtd(m.total)}`} onPress={() => setPicked(picked === m.month ? null : m.month)} testID={`vbar-${m.month}`} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%', gap: 4 }}>
                  <View style={{ width: '70%', height: `${(m.total / max) * 85}%`, borderRadius: t.radius.sm, overflow: 'hidden', opacity: picked && picked !== m.month ? 0.4 : 1, flexDirection: 'column-reverse' }}>
                    {GROUPS.map((g) => (m[g] ? <View key={g} style={{ flex: m[g], backgroundColor: color[g] }} /> : null))}
                  </View>
                  <Text style={[t.type.micro, { color: t.c.muted }]}>{Number(m.month.slice(5))}月</Text>
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[3] }}>
              {GROUPS.map((g) => (
                <View key={g} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: color[g] }} />
                  <Text style={[t.type.micro, { color: t.c.ink2 }]}>{COST_GROUP_LABEL[g]}</Text>
                </View>
              ))}
            </View>
            {sel ? (
              <View style={{ gap: 4 }} testID="vbar-detail">
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{Number(sel.month.slice(5))} 月 {formatNtd(sel.total)}</Text>
                {GROUPS.filter((g) => sel[g]).map((g) => <Text key={g} style={[t.type.caption, { color: t.c.ink2 }]}>{COST_GROUP_LABEL[g]} {formatNtd(sel[g])}</Text>)}
              </View>
            ) : <Text style={[t.type.caption, { color: t.c.muted }]}>點長條看明細</Text>}
          </Card>
          )}
        </Section>

        <Section title={`${isElectric(v.kind) ? '電耗' : '油耗'}趨勢（加滿到加滿）`}>
          <Card style={{ gap: t.space[3] }}>
            {recent.length ? (
              <>
                <View style={{ height: 120, flexDirection: 'row', gap: t.space[2], marginTop: t.space[2] }}>
                  {eff.average ? <View style={{ position: 'absolute', left: 0, right: 0, bottom: `${(eff.average / effMax) * 75}%`, borderTopWidth: 1, borderStyle: 'dashed', borderColor: t.c.muted }} /> : null}
                  {recent.map((p, i) => (
                    <View key={i} style={{ flex: 1, height: '100%' }} accessibilityLabel={`${p.date} ${p.value} ${unit.eff}`}>
                      <View style={{ position: 'absolute', left: 0, right: 0, bottom: `${(p.value / effMax) * 75}%`, alignItems: 'center', transform: [{ translateY: 5 }] }}>
                        <Text style={[t.type.micro, { color: p.low ? t.c.danger : t.c.ink2 }]}>{p.value}</Text>
                        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: p.low ? t.c.danger : t.accent }} />
                      </View>
                    </View>
                  ))}
                </View>
                <Text style={[t.type.caption, { color: t.c.ink2 }]} testID="eff-summary">
                  平均 {eff.average} {unit.eff}・最佳 {sorted[0].value}・最差 {sorted[sorted.length - 1].value}・最近 3 次 {eff.points.slice(-3).map((p) => p.value).join(' / ')}
                </Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>紅點為低於平均 90%</Text>
              </>
            ) : <Text style={[t.type.caption, { color: t.c.muted }]}>需要至少兩次「加滿」才能計算。</Text>}
          </Card>
        </Section>

        <Section title="花費組成">
          <Card style={{ gap: t.space[2] }}>
            {GROUPS.map((g) => (
              <View key={g} style={{ gap: 4 }}>
                <View style={{ flexDirection: 'row' }}>
                  <Text style={[t.type.control, { color: t.c.ink, flex: 1 }]}>{COST_GROUP_LABEL[g]}</Text>
                  <Text style={[t.type.control, { color: t.c.ink2 }]}>{formatNtd(stats.groups[g])}{stats.total ? `・${Math.round((stats.groups[g] / stats.total) * 100)}%` : ''}</Text>
                </View>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: t.c.vehicleTint }}>
                  <View style={{ width: `${stats.total ? (stats.groups[g] / stats.total) * 100 : 0}%`, height: 6, borderRadius: 3, backgroundColor: color[g] }} />
                </View>
              </View>
            ))}
          </Card>
        </Section>

        {hints.length ? (
          <Section title="提示">
            <Card style={{ gap: t.space[2] }}>
              {hints.map((h) => <View key={h} style={{ flexDirection: 'row', gap: t.space[2], alignItems: 'flex-start' }}><Icon name="tip" size={18} color={t.c.warning} /><Text style={[t.type.control, { color: t.c.ink, flex: 1 }]}>{h}</Text></View>)}
            </Card>
          </Section>
        ) : null}
        <Text style={[t.type.micro, { color: t.c.muted }]}>統計至 {addDays(today, 0).replace(/-/g, '/')}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}
