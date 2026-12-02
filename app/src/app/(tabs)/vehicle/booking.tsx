import { addDays, BOOKING_STATE_LABEL, bookingState, formatSlot, inUseNow, nowTaipei, overdueForNext, weekdayOf } from '@home/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Badge, BottomSheet, Button, EmptyState, Fab, FormField, ModuleHeader, Notice, Section, SwipeGroup, SwipeHint, SwipeRow, useToast } from '../../../components';
import { Icon } from '../../../components/Icon';
import type { SwipeAction } from '../../../components/SwipeRow';
import { BookingSheet } from '../../../features/VehicleCareSheets';
import { mutations, type Mutation } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { liveRows } from '../../../data/sync';
import { allBookings, sharedVehicles, type BookingRow } from '../../../data/vehicle';
import { useTheme } from '../../../theme';
import { useToday } from '../../../data/today';

const HOUR_PX = 10;
const WEEK = ['一', '二', '三', '四', '五', '六', '日'];

/**
 * 共用車調配：週曆（成員代表色、格子只顯示名字）、現在誰在用、我的預約。
 * 家人只看得到「誰、哪個時段」；備註只有預約人自己看得到。
 */
export default function VehicleBooking() {
  const t = useTheme();
  const toast = useToast();
  const router = useRouter();
  const { sync, mutate, me, openPrivate } = useSession();
  const today = useToday();
  const now = nowTaipei();
  const cars = useMemo(() => sharedVehicles(sync), [sync]);
  const members = useMemo(() => liveRows<{ id: string; displayName: string; createdAt: string }>(sync, 'member').sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [sync]);
  const nameOf = (id: string) => members.find((m) => m.id === id)?.displayName ?? '家人';
  const palette = [t.c.member1, t.c.member2, t.c.member3, t.c.memberAll];
  const colorOf = (id: string) => palette[Math.max(0, members.findIndex((m) => m.id === id)) % palette.length];
  const [carId, setCarId] = useState<string | null>(null);
  const car = cars.find((c) => c.id === carId) ?? cars[0] ?? null;
  const [weekStart, setWeekStart] = useState(addDays(today, -((weekdayOf(today) + 6) % 7)));
  const [sheet, setSheet] = useState<{ editing: BookingRow | null; initial: { vehicleId?: string; date?: string; time?: string; kind?: 'Use' | 'Block' } | null } | null>(null);
  const [returning, setReturning] = useState<BookingRow | null>(null);
  const [returnKm, setReturnKm] = useState('');
  const [returnError, setReturnError] = useState<string>();
  const done = (message: string, undo?: Mutation) => toast.show({ message, onUndo: undo ? async () => mutate(undo) : undefined });

  // ?action=book（總覽快捷、家庭計劃行程帶入）＆date、time
  const params = useLocalSearchParams<{ action?: string; date?: string; time?: string }>();
  useEffect(() => {
    if (params.action !== 'book') return;
    setSheet({ editing: null, initial: { vehicleId: car?.id, date: params.date, time: params.time } });
    router.setParams({ action: undefined, date: undefined, time: undefined });
  }, [params.action]); // eslint-disable-line react-hooks/exhaustive-deps

  const bookings = useMemo(() => allBookings(sync).filter((b) => !b.cancelled), [sync]);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const weekEnd = `${addDays(weekStart, 7)}T00:00`;
  const inWeek = bookings.filter((b) => car && b.vehicleId === car.id && b.start < weekEnd && b.end > `${weekStart}T00:00`);
  const mine = allBookings(sync).filter((b) => b.memberId === me?.id && b.kind === 'Use' && bookingState(b, now) !== 'ended' && !b.cancelled);
  const overdue = overdueForNext(bookings, now).filter((x) => x.next.memberId === me?.id);
  const notes = useMemo(() => new Map(liveRows<{ id: string; ownerUserId: string; sealed: string }>(sync, 'bookingNote').filter((n) => n.ownerUserId === me?.id).map((n) => [n.id, openPrivate<{ note: string }>(n.sealed)?.note ?? ''])), [sync, me, openPrivate]);

  const cancel = (b: BookingRow) => {
    mutate(mutations.cancelBooking(b.id));
    toast.show({ message: `已取消 ${formatSlot(b)} 的${b.kind === 'Block' ? '保養停用' : '預約'}`, onUndo: async () => mutate(mutations.cancelBooking(b.id, false)) });
  };
  const saveReturn = () => {
    if (!returning) return;
    const m = mutations.returnVehicle(sync, returning, returnKm ? Number(returnKm) : null, now, true);
    if (typeof m === 'string') return setReturnError(m);
    mutate(m);
    toast.show({ message: returnKm ? `已還車，里程更新為 ${Number(returnKm).toLocaleString('en-US')} km` : '已還車' });
    setReturning(null);
  };

  if (!cars.length) {
    return (
      <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.vehicleBg }}>
        <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], gap: t.space[4] }}>
          <ModuleHeader title="調配" />
          <EmptyState icon="calendar" text="家裡共用的車才會出現在調配。到總覽編輯車輛，開啟「家裡共用的車」。" testID="booking-empty" />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.vehicleBg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 120, gap: t.space[4] }}>
        <ModuleHeader title="調配" />
        {cars.length > 1 ? (
          <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
            {cars.map((c) => (
              <Pressable key={c.id} accessibilityRole="radio" accessibilityState={{ checked: c.id === car?.id }} onPress={() => setCarId(c.id)} style={{ paddingHorizontal: 14, height: 36, borderRadius: t.radius.pill, borderWidth: 1, borderColor: c.id === car?.id ? t.accent : t.c.fieldBorder, backgroundColor: c.id === car?.id ? t.accentTint : t.c.surface, justifyContent: 'center' }} testID={`booking-car-${c.name}`}>
                <Text style={[t.type.control, { color: c.id === car?.id ? t.accent : t.c.ink2 }]}>{c.name}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {overdue.map((x) => <Notice key={x.overdue.id} text={`${nameOf(x.overdue.memberId)}的預約 ${x.overdue.end.slice(11, 16)} 已結束，還沒按「已還車」。你的預約 ${x.next.start.slice(11, 16)} 開始，可以先聯絡確認。`} testID="overdue-notice" />)}
        {cars.map((c) => {
          const u = inUseNow(bookings, c.id, now);
          return <Text key={c.id} style={[t.type.body, { color: t.c.ink2 }]} testID={`now-${c.name}`}>{c.name}：{u ? `現在 ${nameOf(u.memberId)} 在用（到 ${u.end.slice(11, 16)}）` : '現在沒有人在用'}</Text>;
        })}

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable accessibilityRole="button" accessibilityLabel="上一週" onPress={() => setWeekStart((w) => addDays(w, -7))} hitSlop={8} style={{ padding: t.space[2] }}><Icon name="back" size={22} color={t.c.ink2} /></Pressable>
          <Text style={[t.type.bodyStrong, { color: t.c.ink }]} testID="week-title">{Number(weekStart.slice(5, 7))}/{Number(weekStart.slice(8))}–{Number(days[6].slice(5, 7))}/{Number(days[6].slice(8))}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="下一週" onPress={() => setWeekStart((w) => addDays(w, 7))} hitSlop={8} style={{ padding: t.space[2] }}><Icon name="forward" size={22} color={t.c.ink2} /></Pressable>
        </View>
        <View style={{ backgroundColor: t.c.surface, borderRadius: t.radius.xl, padding: t.space[2], borderWidth: 1, borderColor: t.c.vehicleBorder }} testID="week-grid">
          <View style={{ flexDirection: 'row' }}>
            <View style={{ width: 22 }} />
            {days.map((d, i) => (
              <Pressable key={d} accessibilityRole="button" accessibilityLabel={`預約 ${d}`} onPress={() => setSheet({ editing: null, initial: { vehicleId: car?.id, date: d } })} style={{ flex: 1, alignItems: 'center', paddingVertical: 4 }}>
                <Text style={[t.type.micro, { color: d === today ? t.accent : t.c.muted }]}>{WEEK[i]}</Text>
                <Text style={[t.type.control, { color: d === today ? t.accent : t.c.ink }]}>{Number(d.slice(8))}</Text>
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: 'row' }}>
            <View style={{ width: 22 }}>
              {[0, 6, 12, 18].map((h) => <Text key={h} style={[t.type.micro, { color: t.c.muted, position: 'absolute', top: h * HOUR_PX - 6 }]}>{h}</Text>)}
              <View style={{ height: 24 * HOUR_PX }} />
            </View>
            {days.map((d) => {
              const from = `${d}T00:00`;
              const to = `${addDays(d, 1)}T00:00`;
              const list = inWeek.filter((b) => b.start < to && b.end > from);
              return (
                <View key={d} style={{ flex: 1, height: 24 * HOUR_PX, borderLeftWidth: 1, borderLeftColor: t.c.divider, backgroundColor: d === today ? t.c.vehicleTint : 'transparent' }}>
                  {list.map((b) => {
                    const s = b.start < from ? 0 : Number(b.start.slice(11, 13)) + Number(b.start.slice(14, 16)) / 60;
                    const e = b.end > to ? 24 : Number(b.end.slice(11, 13)) + Number(b.end.slice(14, 16)) / 60;
                    const color = b.kind === 'Block' ? t.c.muted : colorOf(b.memberId);
                    return (
                      <View key={b.id} testID={`slot-${d}-${nameOf(b.memberId)}`} style={{ position: 'absolute', left: 1, right: 1, top: s * HOUR_PX, height: Math.max(12, (e - s) * HOUR_PX), borderRadius: 4, backgroundColor: color, paddingHorizontal: 2, overflow: 'hidden' }}>
                        <Text numberOfLines={1} style={[t.type.micro, { color: t.c.onAccent }]}>{b.kind === 'Block' ? '停用' : nameOf(b.memberId)}</Text>
                      </View>
                    );
                  })}
                </View>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[3], paddingTop: t.space[2] }}>
            {members.map((m) => (
              <View key={m.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colorOf(m.id) }} />
                <Text style={[t.type.micro, { color: t.c.ink2 }]}>{m.displayName}</Text>
              </View>
            ))}
          </View>
        </View>

        <Section title={`這週・${inWeek.length} 筆`} testID="week-list">
          {!inWeek.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>這週還沒有人預約。</Text> : <SwipeHint text="自己的預約向左滑可改時間或取消" />}
          <SwipeGroup>
            {inWeek.map((b) => {
              const st = bookingState(b, now);
              const own = b.memberId === me?.id;
              const body = (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                  <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: b.kind === 'Block' ? t.c.muted : colorOf(b.memberId) }} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{b.kind === 'Block' ? '保養停用' : nameOf(b.memberId)}</Text>
                    <Text style={[t.type.caption, { color: t.c.muted }]}>{formatSlot(b)}{own && notes.get(b.id) ? `・${notes.get(b.id)}` : ''}</Text>
                  </View>
                  <Badge label={BOOKING_STATE_LABEL[st]} tone={st === 'inUse' ? 'ok' : st === 'booked' ? 'info' : 'neutral'} />
                </View>
              );
              if (!own && b.kind !== 'Block') return <View key={b.id} testID={`booking-${nameOf(b.memberId)}-${b.start}`} style={{ backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1, borderRadius: t.radius.lg, minHeight: t.size.row, paddingVertical: 10, paddingHorizontal: 14, justifyContent: 'center' }}>{body}</View>;
              const actions: [SwipeAction, SwipeAction] = st === 'booked' || b.kind === 'Block'
                ? [{ label: '改時間', icon: 'edit', onPress: () => setSheet({ editing: b, initial: null }) }, { label: '取消', icon: 'close', onPress: () => cancel(b) }]
                : [{ label: '已還車', icon: 'check', onPress: () => { setReturning(b); setReturnKm(''); setReturnError(undefined); } }, { label: '取消', icon: 'close', onPress: () => cancel(b) }];
              return (
                <SwipeRow key={b.id} id={b.id} testID={`booking-${nameOf(b.memberId)}-${b.start}`} actions={actions}>
                  {body}
                </SwipeRow>
              );
            })}
          </SwipeGroup>
        </Section>
        {mine.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>你接下來有 {mine.length} 筆預約；備註只有你看得到。</Text> : null}
        <Button icon="service" label="設定保養停用" variant="outline" size="md" onPress={() => setSheet({ editing: null, initial: { vehicleId: car?.id, kind: 'Block' } })} testID="block-add" />
      </ScrollView>
      <Fab label="預約用車" onPress={() => setSheet({ editing: null, initial: { vehicleId: car?.id } })} testID="booking-add" />
      <BookingSheet visible={!!sheet} list={cars} editing={sheet?.editing ?? null} initial={sheet?.initial ?? null} onClose={() => setSheet(null)} onDone={done} />
      <BottomSheet visible={!!returning} onClose={() => setReturning(null)} title="已還車" testID="return-sheet" footer={<Button label="已還車" block onPress={saveReturn} testID="return-save" />}>
        <FormField label="還車里程（選填）" value={returnKm} onChangeText={(v) => { setReturnKm(v.replace(/\D/g, '')); setReturnError(undefined); }} keyboardType="number-pad" error={returnError} hint="有填才會更新車輛里程" testID="return-km" />
      </BottomSheet>
    </SafeAreaView>
  );
}
