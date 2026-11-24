import { addDays, isShoppingTrip, REPEAT_LABEL, shiftMonth, type PlanEventLike } from '@home/shared';
import { useEffect, useMemo, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ConfirmDialog, EmptyState, Fab, ModuleHeader, SwipeGroup, SwipeRow, useToast } from '../../components';
import { formatDate } from '../../components/DateField';
import { MemberFilter } from '../../features/MemberFilter';
import { PlanSheet } from '../../features/PlanSheet';
import { TripDetailSheet } from '../../features/TripDetailSheet';
import { itemsInRange, type DayItem, type PlanRow } from '../../data/plans';
import { mutations } from '../../data/mutations';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';
import { Icon } from '../../components/Icon';
import { useFollowToday, useToday } from '../../data/today';

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

/** 月曆：成員篩選、多天行程整段標示、重複項可只刪單次、重複待辦逐次完成 */
export default function PlansCalendar() {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate, me } = useSession();
  const today = useToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState(today);
  // 換日：停在舊的今天／本月時跟著移到新的今天
  useFollowToday(today, selected, setSelected);
  useFollowToday(today, month, setMonth);
  // 點行程提醒開進來：跳到那天
  const params = useLocalSearchParams<{ date?: string }>();
  useEffect(() => {
    if (!params.date || !/^\d{4}-\d{2}-\d{2}$/.test(params.date)) return;
    setSelected(params.date);
    setMonth(params.date.slice(0, 7));
  }, [params.date]);
  const [member, setMember] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ editing: PlanEventLike | null } | null>(null);
  const [confirm, setConfirm] = useState<DayItem | null>(null);
  const [trip, setTrip] = useState<{ event: PlanRow; due: string } | null>(null);

  const first = `${month}-01`;
  const startPad = new Date(`${first}T00:00:00Z`).getUTCDay();
  const gridStart = addDays(first, -startPad);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const items = useMemo(() => itemsInRange(sync, cells[0], cells[41], member), [sync, cells[0], member]); // eslint-disable-line react-hooks/exhaustive-deps
  const byDate = new Map<string, DayItem[]>();
  for (const it of items) (byDate.get(it.date) ?? byDate.set(it.date, []).get(it.date)!).push(it);
  const dayList = byDate.get(selected) ?? [];

  const remove = (it: DayItem) => {
    if (it.event.repeat !== 'None') return setConfirm(it);
    mutate(mutations.deletePlan(it.event.id));
    toast.show({ message: `已刪除「${it.event.title}」`, onUndo: async () => mutate(mutations.restorePlan(it.event.id)) });
  };
  const toggleDone = (it: DayItem) => {
    if (it.done) mutate(mutations.uncompleteTodo(it.event.id, it.occurrence));
    else {
      mutate(mutations.completeTodo(it.event.id, it.occurrence, me?.id ?? null));
      toast.show({ message: `已完成「${it.event.title}」`, onUndo: async () => mutate(mutations.uncompleteTodo(it.event.id, it.occurrence)) });
    }
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.plansBg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 120, gap: t.space[3] }}>
        <ModuleHeader title="家庭計劃" testID="plans-switch" />
        <MemberFilter value={member} onChange={setMember} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable accessibilityRole="button" accessibilityLabel="上個月" onPress={() => setMonth((m) => shiftMonth(m, -1))} hitSlop={8} style={{ padding: t.space[2] }}><Icon name="back" size={22} color={t.c.ink2} /></Pressable>
          <Text style={[t.type.bodyStrong, { color: t.c.ink }]} testID="cal-month">{month.slice(0, 4)} 年 {Number(month.slice(5))} 月</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="下個月" onPress={() => setMonth((m) => shiftMonth(m, 1))} hitSlop={8} style={{ padding: t.space[2] }}><Icon name="forward" size={22} color={t.c.ink2} /></Pressable>
        </View>
        <View style={{ backgroundColor: t.c.surface, borderRadius: t.radius.xl, padding: t.space[2], borderWidth: 1, borderColor: t.c.plansBorder }}>
          <View style={{ flexDirection: 'row' }}>
            {WEEK.map((w) => <Text key={w} style={[t.type.micro, { color: t.c.muted, flex: 1, textAlign: 'center', paddingVertical: 4 }]}>{w}</Text>)}
          </View>
          {Array.from({ length: 6 }, (_, r) => (
            <View key={r} style={{ flexDirection: 'row' }}>
              {cells.slice(r * 7, r * 7 + 7).map((d) => {
                const list = byDate.get(d) ?? [];
                const inMonth = d.startsWith(month);
                const multi = list.some((x) => x.multiDay);
                const on = d === selected;
                return (
                  <Pressable key={d} accessibilityRole="button" accessibilityLabel={`${formatDate(d)}，${list.length} 項`} onPress={() => setSelected(d)} testID={`cal-${d}`} style={{ flex: 1, aspectRatio: 1, padding: 2 }}>
                    <View style={{ flex: 1, borderRadius: t.radius.md, alignItems: 'center', paddingTop: 4, backgroundColor: on ? t.accent : multi ? t.c.plansTint : 'transparent', borderWidth: d === today && !on ? 1 : 0, borderColor: t.accent }}>
                      <Text style={[t.type.control, { color: on ? t.c.onAccent : inMonth ? t.c.ink : t.c.muted }]}>{Number(d.slice(8))}</Text>
                      <View style={{ flexDirection: 'row', gap: 2, marginTop: 2 }}>
                        {list.slice(0, 3).map((x, i) => <View key={i} style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: on ? t.c.onAccent : x.event.kind === 'Todo' ? t.c.info : t.accent, opacity: x.done ? 0.4 : 1 }} />)}
                      </View>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>

        <Text style={[t.type.bodyStrong, { color: t.c.ink }]} testID="day-title">{formatDate(selected)}・{dayList.length} 項</Text>
        {!dayList.length ? <EmptyState icon="calendar" text="這天沒有安排。按右下 ＋ 新增行程或待辦。" /> : null}
        <SwipeGroup>
          {dayList.map((it) => (
            <SwipeRow key={`${it.event.id}-${it.date}`} id={`${it.event.id}-${it.date}`} testID={`plan-${it.event.title}`} onPress={() => (isShoppingTrip(it.event) && !it.done ? setTrip({ event: it.event, due: it.occurrence }) : it.event.kind === 'Todo' ? toggleDone(it) : setSheet({ editing: it.event }))} actions={[{ label: '編輯', icon: 'edit', onPress: () => setSheet({ editing: it.event }) }, { label: '刪除', icon: 'delete', onPress: () => remove(it) }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                {it.event.kind === 'Todo' ? (
                  <View accessibilityRole="checkbox" accessibilityState={{ checked: it.done }} style={{ width: 22, height: 22, borderRadius: t.radius.sm, borderWidth: 2, borderColor: it.done ? t.accent : t.c.fieldBorder, backgroundColor: it.done ? t.accent : t.c.surface, alignItems: 'center', justifyContent: 'center' }}>
                    {it.done ? <Icon name="check" size={14} color={t.c.onAccent} strokeWidth={3} /> : null}
                  </View>
                ) : (
                  <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: t.accent }} />
                )}
                <View style={{ flex: 1 }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink, textDecorationLine: it.done ? 'line-through' : 'none' }]}>{it.event.title}</Text>
                  <Text style={[t.type.caption, { color: t.c.muted }]}>
                    {it.event.allDay ? '整天' : it.event.startTime}
                    {it.multiDay ? `・${it.event.startDate.slice(5).replace('-', '/')}–${it.event.endDate!.slice(5).replace('-', '/')}` : ''}
                    {it.event.repeat !== 'None' ? `・${REPEAT_LABEL[it.event.repeat]}` : ''}
                    {it.event.source ? `・來自${it.event.source.label}` : ''}
                    {it.event.prep?.length ? `・要準備 ${it.event.prep.length} 項` : ''}
                  </Text>
                </View>
              </View>
            </SwipeRow>
          ))}
        </SwipeGroup>
      </ScrollView>
      <Fab label="新增" onPress={() => setSheet({ editing: null })} testID="plan-add" />
      <TripDetailSheet trip={trip} onClose={() => setTrip(null)} onComplete={() => { const x = trip!; mutate(mutations.completeTodo(x.event.id, x.due, me?.id ?? null)); toast.show({ message: `已完成「${x.event.title}」`, onUndo: async () => mutate(mutations.uncompleteTodo(x.event.id, x.due)) }); }} />
      <PlanSheet visible={!!sheet} editing={sheet?.editing ?? null} date={selected} onClose={() => setSheet(null)} onSaved={(m) => toast.show({ message: m })} />
      <ConfirmDialog
        visible={!!confirm}
        title={`刪除「${confirm?.event.title ?? ''}」？`}
        message="這是重複的項目。可以只刪這一次，或刪除所有重複。"
        confirmLabel="刪除所有重複"
        alternative={{
          label: '只刪這一次',
          onPress: () => {
            const it = confirm!;
            mutate(mutations.skipOccurrence(it.event.id, it.occurrence));
            toast.show({ message: `已刪除 ${formatDate(it.occurrence)} 這一次`, onUndo: async () => mutate(mutations.unskipOccurrence(it.event.id, it.occurrence)) });
            setConfirm(null);
          },
        }}
        onConfirm={() => {
          const it = confirm!;
          mutate(mutations.deletePlan(it.event.id));
          toast.show({ message: `已刪除「${it.event.title}」所有重複`, onUndo: async () => mutate(mutations.restorePlan(it.event.id)) });
          setConfirm(null);
        }}
        onCancel={() => setConfirm(null)}
      />
    </SafeAreaView>
  );
}
