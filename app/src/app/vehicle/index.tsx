import { costGroup, COST_GROUP_LABEL, efficiency, energyType, energyUnit, fixedReminders, formatNtd, nextService, RECORD_LABEL, todayTaipei, type CostGroup, type RecordType } from '@home/shared';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Badge, BottomSheet, Button, Card, Chip, ConfirmDialog, EmptyState, FormField, ModuleHeader, Section, SwipeGroup, SwipeHint, SwipeRow, useToast } from '../../components';
import { formatDate } from '../../components/DateField';
import { useSelectedVehicle } from '../../features/VehicleContext';
import { RecordSheet, VehicleSheet } from '../../features/VehicleSheets';
import { mutations } from '../../data/mutations';
import { useSession } from '../../data/session';
import { recordsOf, type VehicleRecordRow } from '../../data/vehicle';
import { useTheme } from '../../theme';
import { RECORD_ICON } from '../../features/icons';
import { Icon, IconTile } from '../../components/Icon';

const km = (n: number) => `${Math.round(n).toLocaleString('en-US')} km`;

/** 車輛總覽：里程、油耗、今年花費、接下來（保養／稅費／保險）、快捷記錄、紀錄清單 */
export default function VehicleOverview() {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate } = useSession();
  const today = todayTaipei();
  const { list, current: v, select } = useSelectedVehicle();
  const [vehicleSheet, setVehicleSheet] = useState<{ editing: boolean } | null>(null);
  const [recordSheet, setRecordSheet] = useState<{ type: RecordType; editing: VehicleRecordRow | null } | null>(null);
  const [odoOpen, setOdoOpen] = useState(false);
  const [odo, setOdo] = useState('');
  const [odoError, setOdoError] = useState<string>();
  const [odoConfirm, setOdoConfirm] = useState<string | null>(null);
  const [filter, setFilter] = useState<CostGroup | 'all'>('all');

  const records = useMemo(() => (v ? recordsOf(sync, v.id) : []), [sync, v]);
  if (!v) {
    return (
      <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.vehicleBg }}>
        <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], gap: t.space[4] }}>
          <ModuleHeader title="車輛管理" />
          <EmptyState icon="car" text="還沒有車輛。新增後可以記錄加油、保養，並自動記入家計簿。" actionLabel="新增車輛" onAction={() => setVehicleSheet({ editing: false })} testID="vehicle-empty" />
        </ScrollView>
        <VehicleSheet visible={!!vehicleSheet} editing={null} onClose={() => setVehicleSheet(null)} onSaved={(m, id) => { toast.show({ message: m }); if (id) select(id); }} />
      </SafeAreaView>
    );
  }

  const energy = energyType(v.kind);
  const unit = energyUnit(v.kind);
  const eff = efficiency(records, energy);
  const yearCost = records.filter((r) => r.date.startsWith(today.slice(0, 4))).reduce((n, r) => n + r.amount, 0);
  const service = nextService(v, today);
  const reminders = fixedReminders(v, today).filter((r) => r.daysLeft <= 180);
  const lowSet = new Set(eff.points.filter((p) => p.low).map((p) => `${p.date}:${p.odometer}`));
  const shown = records.filter((r) => filter === 'all' || costGroup(r.type) === filter);

  const saveOdo = (confirmed = false) => {
    const m = mutations.updateOdometer(v, Number(odo), today, confirmed);
    if (typeof m === 'string') {
      if (m.startsWith('confirm:')) return setOdoConfirm(m.slice(8));
      return setOdoError(m);
    }
    const before = v.odometer;
    mutate(m);
    toast.show({ message: `已更新里程 ${km(Number(odo))}`, onUndo: async () => mutate({ label: '復原里程', ops: [{ entity: 'vehicle', entityId: v.id, kind: 'patch', fields: { odometer: before, odometerAt: v.odometerAt } }] }) });
    setOdoConfirm(null);
    setOdoOpen(false);
  };
  const remove = (r: VehicleRecordRow) => {
    mutate(mutations.deleteRecord(r));
    toast.show({ message: `已刪除${RECORD_LABEL[r.type]}紀錄（家計簿一併刪除）`, onUndo: async () => mutate(mutations.restoreRecord(r)) });
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.vehicleBg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 60, gap: t.space[4] }}>
        <ModuleHeader title="車輛管理" />
        <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
          {list.length > 1 ? list.map((x) => <Chip key={x.id} role="radio" label={x.name} selected={x.id === v.id} onPress={() => select(x.id)} testID={`vehicle-${x.name}`} />) : null}
          <Chip icon="add" label="新增車輛" onPress={() => setVehicleSheet({ editing: false })} testID="vehicle-add" />
        </View>

        <View style={{ backgroundColor: t.c.vehicleHero, borderRadius: t.radius.xl, padding: t.space[5], gap: t.space[3] }}>
          <Pressable accessibilityRole="button" accessibilityLabel={`編輯 ${v.name}`} onPress={() => setVehicleSheet({ editing: true })} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
            <Text style={[t.type.bodyStrong, { color: t.c.onAccent, flex: 1 }]}>{v.name}{v.plate ? `・${v.plate}` : ''}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Icon name="edit" size={14} color={t.c.onAccent} /><Text style={[t.type.caption, { color: t.c.onAccent, opacity: 0.8 }]}>編輯</Text></View>
          </Pressable>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space[3] }}>
            <View style={{ flex: 1 }}>
              <Text style={[t.type.caption, { color: t.c.onAccent, opacity: 0.8 }]}>里程</Text>
              <Text style={[t.type.sheetTitle, { color: t.c.onAccent }]} testID="vehicle-odo">{km(v.odometer)}</Text>
            </View>
            <Button label="更新里程" variant="secondary" size="sm" onPress={() => { setOdo(String(v.odometer)); setOdoError(undefined); setOdoOpen(true); }} testID="odo-update" />
          </View>
          <View style={{ flexDirection: 'row', gap: t.space[3] }}>
            <View style={{ flex: 1 }}>
              <Text style={[t.type.caption, { color: t.c.onAccent, opacity: 0.8 }]}>平均{v.kind === 'EV' ? '電耗' : '油耗'}</Text>
              <Text style={[t.type.bodyStrong, { color: t.c.onAccent }]} testID="vehicle-eff">{eff.average != null ? `${eff.average} ${unit.eff}` : '—'}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[t.type.caption, { color: t.c.onAccent, opacity: 0.8 }]}>今年花費</Text>
              <Text style={[t.type.bodyStrong, { color: t.c.onAccent }]} testID="vehicle-year">{formatNtd(yearCost)}</Text>
            </View>
          </View>
        </View>

        <Section title="接下來" testID="vehicle-next">
          <Card style={{ gap: t.space[3] }}>
            {service ? (
              <View style={{ gap: t.space[2] }} testID="service-next">
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                  <Icon name="service" size={18} color={t.accent} /><Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>下次保養</Text>
                  {service.status === 'over' ? <Badge label="已到期" tone="danger" /> : service.status === 'soon' ? <Badge label="快到了" tone="warning" /> : null}
                </View>
                <View style={{ height: 8, borderRadius: 4, backgroundColor: t.c.vehicleTint }}>
                  <View style={{ width: `${service.progress * 100}%`, height: 8, borderRadius: 4, backgroundColor: service.status === 'over' ? t.c.danger : service.status === 'soon' ? t.c.warning : t.accent }} />
                </View>
                <Text style={[t.type.caption, { color: t.c.ink2 }]} testID="service-detail">
                  {[service.dueKm != null ? `${km(service.dueKm)}（${service.kmLeft! >= 0 ? `還有 ${km(service.kmLeft!)}` : `超過 ${km(-service.kmLeft!)}`}）` : null, service.dueDate ? `或 ${formatDate(service.dueDate)}` : null].filter(Boolean).join(' ')}，先到者為準
                </Text>
              </View>
            ) : <Text style={[t.type.caption, { color: t.c.muted }]}>設定保養週期後會提醒下次保養。</Text>}
            {reminders.map((r) => (
              <View key={r.key} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                <Text style={[t.type.control, { color: t.c.ink, flex: 1 }]}>{r.label}{r.window ? `（${r.window}）` : ''}</Text>
                <Text style={[t.type.caption, { color: r.daysLeft < 0 ? t.c.danger : r.daysLeft <= 30 ? t.c.warning : t.c.muted }]}>{r.daysLeft < 0 ? `已過 ${-r.daysLeft} 天` : r.daysLeft === 0 ? '今天' : `${r.daysLeft} 天後`}</Text>
              </View>
            ))}
          </Card>
        </Section>

        <Section title="快速記錄">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
            {([energy, 'Service', 'Repair', 'Parking', 'Tax', 'Insurance'] as RecordType[]).map((k) => (
              <Pressable key={k} accessibilityRole="button" accessibilityLabel={`記錄${RECORD_LABEL[k]}`} onPress={() => setRecordSheet({ type: k, editing: null })} testID={`quick-${k}`} style={{ width: '31%', flexGrow: 1, alignItems: 'center', gap: 4, paddingVertical: t.space[3], borderRadius: t.radius.lg, backgroundColor: t.c.surface, borderWidth: 1, borderColor: t.c.vehicleBorder }}>
                <Icon name={RECORD_ICON[k]} size={24} color={t.accent} />
                <Text style={[t.type.control, { color: t.c.ink }]}>{RECORD_LABEL[k]}</Text>
              </Pressable>
            ))}
          </View>
        </Section>

        <Section title={`紀錄・${shown.length}`}>
          <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap', marginBottom: t.space[2] }}>
            {(['all', 'energy', 'maintenance', 'fees', 'parking'] as const).map((g) => <Chip key={g} role="radio" label={g === 'all' ? '全部' : COST_GROUP_LABEL[g]} selected={filter === g} onPress={() => setFilter(g)} testID={`rec-filter-${g}`} />)}
          </View>
          {shown.length ? <SwipeHint text="向左滑可編輯或刪除" /> : <EmptyState icon="receipt" text="還沒有紀錄。用上方快速記錄加一筆。" />}
          <SwipeGroup>
            {shown.map((r) => {
              const low = r.odometer != null && lowSet.has(`${r.date}:${r.odometer}`);
              const p = eff.points.find((x) => x.date === r.date && x.odometer === r.odometer);
              return (
                <SwipeRow key={r.id} id={r.id} testID={`rec-${r.type}-${r.date}`} onPress={() => setRecordSheet({ type: r.type, editing: r })} actions={[{ label: '編輯', icon: 'edit', onPress: () => setRecordSheet({ type: r.type, editing: r }) }, { label: '刪除', icon: 'delete', onPress: () => remove(r) }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                    <IconTile name={RECORD_ICON[r.type]} tint={t.c.vehicleTint} color={t.accent} />
                    <View style={{ flex: 1 }}>
                      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{RECORD_LABEL[r.type]}{r.note ? `・${r.note}` : ''}{r.isRegularService ? '（定期）' : ''}</Text>
                      <Text style={[t.type.caption, { color: low ? t.c.danger : t.c.muted }]}>
                        {formatDate(r.date)}{r.odometer != null ? `・${km(r.odometer)}` : ''}{r.liters != null ? `・${r.liters} ${unit.amount}${r.fullTank ? '' : '（未滿）'}` : ''}{p ? `・${p.value} ${unit.eff}${low ? ' 偏低' : ''}` : ''}
                      </Text>
                    </View>
                    <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{formatNtd(r.amount)}</Text>
                  </View>
                </SwipeRow>
              );
            })}
          </SwipeGroup>
        </Section>
      </ScrollView>

      <VehicleSheet visible={!!vehicleSheet} editing={vehicleSheet?.editing ? v : null} onClose={() => setVehicleSheet(null)} onSaved={(m, id) => { toast.show({ message: m }); if (id) select(id); }} />
      <RecordSheet visible={!!recordSheet} vehicle={v} type={recordSheet?.type ?? energy} editing={recordSheet?.editing ?? null} onClose={() => setRecordSheet(null)} onSaved={(m, undo) => toast.show({ message: m, onUndo: undo ? async () => undo() : undefined })} />
      <BottomSheet visible={odoOpen} onClose={() => setOdoOpen(false)} title="更新里程" testID="odo-sheet" footer={<Button label="更新" block onPress={() => saveOdo()} testID="odo-save" />}>
        <FormField label="目前里程（km）" value={odo} onChangeText={(x) => { setOdo(x.replace(/\D/g, '')); setOdoError(undefined); }} keyboardType="number-pad" error={odoError} hint={`上次 ${km(v.odometer)}（${formatDate(v.odometerAt)}）`} testID="odo-input" />
      </BottomSheet>
      <ConfirmDialog visible={!!odoConfirm} title="里程增加很多" message={odoConfirm ?? ''} confirmLabel="確定更新" onConfirm={() => saveOdo(true)} onCancel={() => setOdoConfirm(null)} />
    </SafeAreaView>
  );
}
