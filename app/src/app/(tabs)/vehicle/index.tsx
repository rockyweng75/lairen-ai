import { LinkedContacts } from '../../../features/contacts/LinkedContacts';
import { costGroup, COST_GROUP_LABEL, efficiency, isElectric, energyType, energyUnit, formatNtd, nextInspectionDue, POLICY_KIND_LABEL, nowTaipei, RECORD_LABEL, RETIRED_LABEL, serviceItemStatus, upcomingFor, type CostGroup, type RecordType, type Upcoming, type VehicleRetired } from '@home/shared';
import { useEffect, useMemo, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Badge, Button, Card, Chip, EmptyState, ModuleHeader, Section, SwipeGroup, SwipeHint, SwipeRow, useToast } from '../../../components';
import type { SwipeAction } from '../../../components/SwipeRow';
import { formatDate, formatMonth } from '../../../components/DateField';
import { useSelectedVehicle } from '../../../features/VehicleContext';
import { RecordSheet, VehicleSheet } from '../../../features/VehicleSheets';
import { LogServiceSheet, PolicySheet, QuickOdometerSheet, ServiceItemSheet } from '../../../features/VehicleCareSheets';
import { isModuleOn } from '../../../data/modules';
import { liveRows } from '../../../data/sync';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { allBookings, kmPerDay, policiesOf, recordsOf, serviceItemsOf, type ServiceItemRow, type VehicleRecordRow } from '../../../data/vehicle';
import type { Mutation } from '../../../data/mutations';
import { useTheme } from '../../../theme';
import { RECORD_ICON } from '../../../features/icons';
import { Icon, IconTile } from '../../../components/Icon';
import { useToday } from '../../../data/today';

const km = (n: number) => `${Math.round(n).toLocaleString('en-US')} km`;

/** 車輛總覽：里程、現在誰在用、快捷（快速里程／補登保養／加油／預約用車）、接下來、保修、快速記錄、紀錄清單 */
export default function VehicleOverview() {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate, me } = useSession();
  const today = useToday();
  const { list, current: v, select } = useSelectedVehicle();
  const [vehicleSheet, setVehicleSheet] = useState<{ editing: boolean } | null>(null);
  const [recordSheet, setRecordSheet] = useState<{ type: RecordType; editing: VehicleRecordRow | null } | null>(null);
  const [odoOpen, setOdoOpen] = useState<{ km: number | null } | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [itemSheet, setItemSheet] = useState<{ editing: ServiceItemRow | null } | null>(null);
  const [filter, setFilter] = useState<CostGroup | 'all'>('all');
  /** issue 165 新增車輛後建議新增強制險（確認才開表單、儲存才寫入） */
  const [askCompulsory, setAskCompulsory] = useState<string | null>(null);
  const [compulsoryOpen, setCompulsoryOpen] = useState(false);
  const router = useRouter();
  const plansOn = isModuleOn(sync, 'plans');
  const members = useMemo(() => new Map(liveRows<{ id: string; displayName: string }>(sync, 'member').map((m) => [m.id, m.displayName])), [sync]);
  const done = (message: string, undo?: Mutation) => toast.show({ message, onUndo: undo ? async () => mutate(undo) : undefined });

  // 快捷入口：?action=odometer（助手「家用車 48500」、桌面小工具）、logService、book
  const params = useLocalSearchParams<{ action?: string; vehicle?: string; km?: string }>();
  useEffect(() => {
    if (!params.action) return;
    if (params.vehicle) select(params.vehicle);
    if (params.action === 'odometer') setOdoOpen({ km: params.km ? Number(params.km) : null });
    else if (params.action === 'logService') setLogOpen(true);
    router.setParams({ action: undefined, vehicle: undefined, km: undefined });
  }, [params.action]); // eslint-disable-line react-hooks/exhaustive-deps

  const records = useMemo(() => (v ? recordsOf(sync, v.id) : []), [sync, v]);
  const items = useMemo(() => (v ? serviceItemsOf(sync, v.id) : []), [sync, v]);
  const upcoming = useMemo(() => (v && !v.retired ? upcomingFor(v, policiesOf(sync, v.id), items, today, kmPerDay(sync, v, today)) : []), [sync, v, items, today]);
  const user = useMemo(() => {
    if (!v?.shared) return null;
    const now = nowTaipei();
    const b = allBookings(sync).find((x) => x.vehicleId === v.id && x.kind === 'Use' && !x.cancelled && !x.returnedAt && x.start <= now && now < x.end);
    return b ? members.get(b.memberId) ?? '家人' : null;
  }, [sync, v, members]);
  if (!v) {
    return (
      <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.vehicleBg }}>
        <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], gap: t.space[4] }}>
          <ModuleHeader title="車輛管理" />
          <EmptyState icon="car" text="還沒有車輛。新增後可以記錄加油、保養，並自動記入家計簿。" actionLabel="新增車輛" onAction={() => setVehicleSheet({ editing: false })} testID="vehicle-empty" />
        </ScrollView>
        <VehicleSheet visible={!!vehicleSheet} editing={null} onClose={() => setVehicleSheet(null)} onSaved={(m, id, isNew) => { toast.show({ message: m }); if (id) select(id); if (isNew && id) setAskCompulsory(id); }} />
      </SafeAreaView>
    );
  }

  const energy = energyType(v.kind);
  const unit = energyUnit(v.kind);
  const eff = efficiency(records, energy);
  const yearCost = records.filter((r) => r.date.startsWith(today.slice(0, 4))).reduce((n, r) => n + r.amount, 0);
  const lowSet = new Set(eff.points.filter((p) => p.low).map((p) => `${p.date}:${p.odometer}`));
  const shown = records.filter((r) => filter === 'all' || costGroup(r.type) === filter);

  const toTodo = (u: Upcoming) => {
    const m = mutations.vehicleTodo(sync, v, u, today);
    if (typeof m === 'string') return toast.show({ message: m });
    mutate(m);
    const id = m.ids!.id;
    toast.show({ message: `已轉成待辦「${v.name}${u.label}」`, onUndo: async () => mutate(mutations.deletePlan(id)) });
  };
  const doneInspection = () => {
    const m = mutations.completeInspection(v, today);
    if (typeof m === 'string') return toast.show({ message: m });
    const prev = v.inspectionDue;
    const next = nextInspectionDue(prev, v.inspectionEveryMonths, today, v);
    mutate(m);
    toast.show({ message: next ? `已完成驗車，下次 ${formatMonth(next)}` : '已完成驗車', onUndo: async () => mutate(mutations.undoInspection(v.id, prev)) });
  };
  const renewed = (u: Upcoming) => {
    const p = policiesOf(sync, v.id).find((x) => x.id === u.refId);
    if (!p) return;
    const m = mutations.quickRenewPolicy(sync, p, v, me?.id ?? null);
    if (typeof m === 'string') return toast.show({ message: m });
    mutate(m);
    toast.show({ message: `已續保${POLICY_KIND_LABEL[p.kind]}，下次到期 ${formatDate(m.endDate)}${p.premium ? '，保費沿用上一期' : ''}`, onUndo: async () => mutate(mutations.undoRenewPolicy(m, p.id)) });
  };
  const openUpcoming = (u: Upcoming) => {
    if (u.kind === 'policy') router.push('/vehicle/insurance');
    else if (u.kind === 'service') setLogOpen(true);
    else if (u.kind === 'warranty' || u.kind === 'inspection') setVehicleSheet({ editing: true });
    else setRecordSheet({ type: 'Tax', editing: null });
  };
  const retire = (kind: VehicleRetired) => {
    const m = mutations.retireVehicle(v, kind, today);
    mutate(m);
    toast.show({ message: `已把「${v.name}」標記為${RETIRED_LABEL[kind]}，不再提醒`, onUndo: async () => mutate(m.undo) });
  };
  const reactivate = () => {
    const m = mutations.reactivateVehicle(v);
    mutate(m);
    toast.show({ message: `「${v.name}」已恢復使用`, onUndo: async () => mutate(m.undo) });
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
          {list.length > 1 ? list.map((x) => <Chip key={x.id} role="radio" label={x.retired ? `${x.name}・${RETIRED_LABEL[x.retired]}` : x.name} selected={x.id === v.id} onPress={() => select(x.id)} onLongPress={() => { select(x.id); setOdoOpen({ km: null }); }} testID={`vehicle-${x.name}`} />) : null}
          <Chip icon="add" label="新增車輛" onPress={() => setVehicleSheet({ editing: false })} testID="vehicle-add" />
        </View>

        {v.retired ? (
          <Card testID="vehicle-retired">
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{`${RETIRED_LABEL[v.retired]}${v.retiredAt ? `（${formatDate(v.retiredAt)}）` : ''}`}</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>不再提醒驗車、保險、保養，也不出現在調配；紀錄保留。</Text>
            <Button label="恢復使用" size="sm" variant="outline" onPress={reactivate} testID="vehicle-reactivate" />
          </Card>
        ) : null}

        {askCompulsory === v.id && !policiesOf(sync, v.id).some((p) => p.kind === 'Compulsory') ? (
          <Card testID="vehicle-ask-compulsory">
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>要新增強制險嗎？</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>{`${v.name} 還沒有強制險。生效日預設今天、1 年期，填好按儲存才會建立。`}</Text>
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              <Button label="新增強制險" icon="insurance" size="sm" onPress={() => { setAskCompulsory(null); setCompulsoryOpen(true); }} testID="vehicle-ask-compulsory-yes" />
              <Button label="之後再說" variant="secondary" size="sm" onPress={() => setAskCompulsory(null)} testID="vehicle-ask-compulsory-no" />
            </View>
          </Card>
        ) : null}

        <View style={{ backgroundColor: t.c.vehicleHero, borderRadius: t.radius.xl, padding: t.space[5], gap: t.space[3] }}>
          <Pressable accessibilityRole="button" accessibilityLabel={`編輯 ${v.name}`} onPress={() => setVehicleSheet({ editing: true })} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
            <Text style={[t.type.bodyStrong, { color: t.c.vehicleOnHero, flex: 1 }]}>{v.name}{v.plate ? `・${v.plate}` : ''}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Icon name="edit" size={14} color={t.c.vehicleOnHero} /><Text style={[t.type.caption, { color: t.c.vehicleOnHero, opacity: 0.8 }]}>編輯</Text></View>
          </Pressable>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space[3] }}>
            <View style={{ flex: 1 }}>
              <Text style={[t.type.caption, { color: t.c.vehicleOnHero, opacity: 0.8 }]}>里程</Text>
              <Text style={[t.type.sheetTitle, { color: t.c.vehicleOnHero }]} testID="vehicle-odo">{km(v.odometer)}</Text>
            </View>
            <Button label="快速里程" variant="secondary" size="sm" onPress={() => setOdoOpen({ km: null })} testID="odo-update" />
          </View>
          <View style={{ flexDirection: 'row', gap: t.space[3] }}>
            <View style={{ flex: 1 }}>
              <Text style={[t.type.caption, { color: t.c.onAccent, opacity: 0.8 }]}>平均{isElectric(v.kind) ? '電耗' : '油耗'}</Text>
              <Text style={[t.type.bodyStrong, { color: t.c.onAccent }]} testID="vehicle-eff">{eff.average != null ? `${eff.average} ${unit.eff}` : '—'}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[t.type.caption, { color: t.c.onAccent, opacity: 0.8 }]}>今年花費</Text>
              <Text style={[t.type.bodyStrong, { color: t.c.onAccent }]} testID="vehicle-year">{formatNtd(yearCost)}</Text>
            </View>
          </View>
          {v.shared ? <Text style={[t.type.caption, { color: t.c.onAccent }]} testID="vehicle-in-use">{user ? `現在 ${user} 在用` : '現在沒有人在用'}</Text> : null}
        </View>

        <View style={{ flexDirection: 'row', gap: t.space[2] }}>
          {([
            { key: 'odo', label: '快速里程', icon: 'car' as const, onPress: () => setOdoOpen({ km: null }) },
            { key: 'service', label: '補登保養', icon: 'service' as const, onPress: () => setLogOpen(true) },
            { key: 'energy', label: RECORD_LABEL[energy], icon: RECORD_ICON[energy], onPress: () => setRecordSheet({ type: energy, editing: null }) },
            ...(v.shared ? [{ key: 'book', label: '預約用車', icon: 'calendar' as const, onPress: () => router.push('/vehicle/booking?action=book') }] : []),
          ]).map((a) => (
            <Pressable key={a.key} accessibilityRole="button" accessibilityLabel={a.label} onPress={a.onPress} testID={`shortcut-${a.key}`} style={{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: t.space[3], borderRadius: t.radius.lg, backgroundColor: t.c.surface, borderWidth: 1, borderColor: t.c.vehicleBorder }}>
              <Icon name={a.icon} size={22} color={t.accent} />
              <Text style={[t.type.control, { color: t.c.ink }]}>{a.label}</Text>
            </Pressable>
          ))}
        </View>

        <Section title="接下來" testID="vehicle-next">
          {!upcoming.length ? <EmptyState icon="calendar" text={v.retired ? '這台車已停用，不再提醒。' : '新增保單、保養項目或驗車日期後，到期前會提醒你。'} /> : plansOn ? <SwipeHint text="向左滑可轉成待辦" /> : upcoming.some((u) => u.kind === 'inspection' || u.kind === 'policy') ? <SwipeHint text="向左滑可完成驗車、續保" /> : null}
          <SwipeGroup>
            {upcoming.map((u) => {
              const body = (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{u.label}{u.window ? `（${u.window}）` : ''}</Text>
                    <Text style={[t.type.caption, { color: u.status === 'over' ? t.c.danger : u.status === 'soon' ? t.c.warning : t.c.muted }]}>
                      {[u.date ? (u.kind === 'inspection' ? `${formatMonth(u.date)}底前` : `${u.kind === 'service' || u.kind === 'warranty' ? '約 ' : ''}${formatDate(u.date)}`) : null, u.daysLeft != null ? (u.daysLeft < 0 ? `已過 ${-u.daysLeft} 天` : u.daysLeft === 0 ? '今天' : `${u.daysLeft} 天後`) : null, u.kmLeft != null ? (u.kmLeft >= 0 ? `還有 ${km(u.kmLeft)}` : `超過 ${km(-u.kmLeft)}`) : null].filter(Boolean).join('・')}
                    </Text>
                  </View>
                  {u.status === 'over' ? <Badge label="已過期" tone="danger" /> : u.status === 'soon' ? <Badge label="快到了" tone="warning" /> : null}
                </View>
              );
              const acts = [
                ...(u.kind === 'inspection' ? [{ label: '完成驗車', icon: 'check' as const, onPress: doneInspection }] : []),
                ...(u.kind === 'policy' ? [{ label: '已續保', icon: 'check' as const, onPress: () => renewed(u) }] : []),
                ...(plansOn ? [{ label: '轉成待辦', icon: 'todo' as const, color: t.c.info, onPress: () => toTodo(u) }] : []),
              ];
              return acts.length ? (
                <SwipeRow key={u.key} id={u.key} testID={`upcoming-${u.kind}-${u.label}`} onPress={() => openUpcoming(u)} actions={acts as [SwipeAction]}>
                  {body}
                </SwipeRow>
              ) : (
                <Pressable key={u.key} accessibilityRole="button" onPress={() => openUpcoming(u)} testID={`upcoming-${u.kind}-${u.label}`} style={{ backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1, borderRadius: t.radius.lg, paddingVertical: 10, paddingHorizontal: 14 }}>
                  {body}
                </Pressable>
              );
            })}
          </SwipeGroup>
        </Section>

        <Section title={`保修・${items.length} 項`} testID="service-items" right={<Pressable accessibilityRole="button" onPress={() => setItemSheet({ editing: null })} hitSlop={8} testID="svcitem-add"><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Icon name="add" size={16} color={t.accent} /><Text style={[t.type.control, { color: t.accent }]}>新增</Text></View></Pressable>}>
          {!items.length ? <EmptyState icon="service" text="還沒有保養項目。新增機油、輪胎等項目，依里程或月份提醒。" /> : null}
          <SwipeGroup>
            {items.map((it) => {
              const st = serviceItemStatus(it, v.odometer, today);
              return (
                <SwipeRow key={it.id} id={it.id} testID={`svcitem-${it.name}`} onPress={() => setItemSheet({ editing: it })} actions={[{ label: '編輯', icon: 'edit', onPress: () => setItemSheet({ editing: it }) }, { label: '刪除', icon: 'delete', onPress: () => { mutate(mutations.deleteServiceItem(it.id)); toast.show({ message: `已刪除「${it.name}」`, onUndo: async () => mutate(mutations.restoreServiceItem(it.id)) }); } }]}>
                  <View style={{ gap: t.space[2] }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                      <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{it.name}</Text>
                      {st?.status === 'over' ? <Badge label="已過期" tone="danger" /> : st?.status === 'soon' ? <Badge label="快到了" tone="warning" /> : null}
                    </View>
                    {st ? (
                      <>
                        <View style={{ height: 6, borderRadius: 3, backgroundColor: t.c.vehicleTint }}>
                          <View style={{ width: `${st.progress * 100}%`, height: 6, borderRadius: 3, backgroundColor: st.status === 'over' ? t.c.danger : st.status === 'soon' ? t.c.warning : t.accent }} />
                        </View>
                        <Text style={[t.type.caption, { color: t.c.ink2 }]} testID={`svcitem-detail-${it.name}`}>
                          {[it.everyKm ? `每 ${km(it.everyKm)}` : null, it.everyMonths ? `每 ${it.everyMonths} 個月` : null].filter(Boolean).join(' 或 ')}・{[st.kmLeft != null ? (st.kmLeft >= 0 ? `還有 ${km(st.kmLeft)}` : `超過 ${km(-st.kmLeft)}`) : null, st.dueDate ? `${formatDate(st.dueDate)}` : null].filter(Boolean).join(' 或 ')}
                        </Text>
                      </>
                    ) : null}
                  </View>
                </SwipeRow>
              );
            })}
          </SwipeGroup>
        </Section>

        <Section title="快速記錄">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
            {([energy, 'Repair', 'Parking', 'Tax', 'Insurance'] as RecordType[]).map((k) => (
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
                      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{RECORD_LABEL[r.type]}{r.note ? `・${r.note}` : ''}{r.isRegularService ? '（定期）' : ''}{r.type === 'Service' && !r.ledgerEntryId ? '（金額待補）' : ''}</Text>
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
        {v ? <LinkedContacts type="vehicle" id={v.id} /> : null}
      </ScrollView>

      <VehicleSheet visible={!!vehicleSheet} editing={vehicleSheet?.editing ? v : null} onClose={() => setVehicleSheet(null)} onRetire={retire} onSaved={(m, id, isNew) => { toast.show({ message: m }); if (id) select(id); if (isNew && id) setAskCompulsory(id); }} />
      <PolicySheet visible={compulsoryOpen} vehicle={v} editing={null} renewFrom={null} initialKind="Compulsory" onClose={() => setCompulsoryOpen(false)} onDone={(m) => toast.show({ message: m })} />
      <RecordSheet visible={!!recordSheet} vehicle={v} type={recordSheet?.type ?? energy} editing={recordSheet?.editing ?? null} onClose={() => setRecordSheet(null)} onSaved={(m, undo) => toast.show({ message: m, onUndo: undo ? async () => undo() : undefined })} />
      <QuickOdometerSheet visible={!!odoOpen} vehicle={v} initialKm={odoOpen?.km ?? null} onClose={() => setOdoOpen(null)} onDone={done} />
      <LogServiceSheet visible={logOpen} vehicle={v} onClose={() => setLogOpen(false)} onDone={done} />
      <ServiceItemSheet visible={!!itemSheet} vehicle={v} editing={itemSheet?.editing ?? null} onClose={() => setItemSheet(null)} onDone={done} />
    </SafeAreaView>
  );
}
