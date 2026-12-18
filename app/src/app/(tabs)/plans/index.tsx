import {
  affected, dayInfo, isShoppingTrip, listRange, monthGrid, monthLongHolidays, officeCalendar, refreshCalendar, REPEAT_LABEL, shiftMonth, suspensionDates, SUSPENSION_LABEL,
  type PlanEventLike,
} from '@home/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { AppState, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomSheet, ConfirmDialog, DayHeader, EmptyState, Fab, fabClearance, ModuleHeader, Paper, SegmentedControl, SwipeGroup, SwipeRow, useToast } from '../../../components';
import { formatDate } from '../../../components/DateField';
import { MemberFilter } from '../../../features/MemberFilter';
import { PlanShortcuts } from '../../../features/PlanShortcuts';
import { anniversaryDays } from '../../../data/anniversaries';
import { useExternalEvents } from '../../../features/useExternalEvents';

/** 手機月曆的行程（#80 ④）：只讀 */
function ExternalRow({ title, time }: { title: string; time: string }) {
  const t = useTheme();
  return (
    <View testID={`cal-ext-${title}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], backgroundColor: t.c.lifeTint, borderRadius: t.radius.md, paddingHorizontal: t.space[3], paddingVertical: t.space[2] }}>
      <Icon name="calendarSync" size={16} color={t.c.life} />
      <Text style={[t.type.control, { color: t.c.ink, flex: 1 }]} numberOfLines={1}>{title}</Text>
      <Text style={[t.type.caption, { color: t.c.muted }]}>{time}・手機月曆</Text>
    </View>
  );
}
import { useRouter } from 'expo-router';

/** 月曆上的紀念日列（#80 ③）：點了開紀念日頁 */
function AnnivRow({ name }: { name: string }) {
  const t = useTheme();
  const router = useRouter();
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push('/anniversaries' as never)} testID={`cal-anniv-${name}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], backgroundColor: t.c.cautionTint, borderRadius: t.radius.md, paddingHorizontal: t.space[3], paddingVertical: t.space[2] }}>
      <Icon name="anniversary" size={16} color={t.c.cautionStrong} />
      <Text style={[t.type.control, { color: t.c.cautionStrong, flex: 1 }]}>{name}</Text>
    </Pressable>
  );
}
import { PlanSheet } from '../../../features/PlanSheet';
import { TripDetailSheet } from '../../../features/TripDetailSheet';
import { PlanMonthGrid, toneColors } from '../../../features/PlanMonthGrid';
import { calEntries, readOfficeData, toneOf, type OfficeData } from '../../../data/planCalendar';
import { lifeFetcher, onLifeChange } from '../../../data/life';
import { whenLifeReady } from '../../../data/lifeRefresh';
import { itemsInRange, type DayItem, type PlanRow } from '../../../data/plans';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { useTheme } from '../../../theme';
import { Icon } from '../../../components/Icon';
import { useFollowToday, useToday } from '../../../data/today';

/** 辦公日曆與停班課（只讀快取）；開畫面與回到前景時補抓辦公日曆（一年最多 2 次，不論生活資訊是否開啟） */
function useOfficeData(): OfficeData {
  const [data, setData] = useState<OfficeData>({ calendar: [], suspension: null });
  const reload = useCallback(async () => setData(await readOfficeData(Date.now())), []);
  useEffect(() => {
    let alive = true;
    const run = async () => {
      // #87：App 啟動與首次設定期間不發請求；首頁畫好、互動結束後才補抓
      await whenLifeReady();
      if (!alive) return;
      await refreshCalendar(lifeFetcher, Date.now()).catch(() => undefined);
      if (alive) await reload();
    };
    void reload().then(run);
    const off = onLifeChange(() => { if (alive) void reload(); });
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void run(); });
    return () => { alive = false; off(); sub.remove(); };
  }, [reload]);
  return data;
}

/** 月曆／清單：成員篩選、格子顯示標題、多天行程跨格色條、國定假日與補班（#83）、重複項可只刪單次、重複待辦逐次完成 */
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

  const [view, setView] = useState<'month' | 'list'>('month');
  const [susOpen, setSusOpen] = useState(false);
  const office = useOfficeData();
  const cal = useMemo(() => (office.calendar.length ? officeCalendar(office.calendar) : null), [office.calendar]);
  const susDates = useMemo(() => new Set(suspensionDates(office.suspension, today)), [office.suspension, today]);
  const longHint = useMemo(() => monthLongHolidays(office.calendar, month), [office.calendar, month]);

  const weeks = useMemo(() => monthGrid(month), [month]);
  const gridFrom = weeks[0][0];
  const gridTo = weeks[5][6];
  const range = listRange(month);
  const from = view === 'month' ? gridFrom : range.from;
  const to = view === 'month' ? gridTo : range.to;
  const items = useMemo(() => itemsInRange(sync, from, to, member), [sync, from, to, member]);
  // #80 ④ 選用：手機月曆的行程（只讀）
  const external = useExternalEvents(from, to);
  const externalOn = (d: string) => external.filter((x) => x.start.slice(0, 10) <= d && x.end.slice(0, 10) >= d);
  // #80 紀念日：月曆與清單一起標示（點了開紀念日頁）
  const annivs = useMemo(() => anniversaryDays(sync, from, to), [sync, from, to]);
  const entries = useMemo(() => [...calEntries(items), ...annivs.map((x) => ({ key: `anniv:${x.item.id}@${x.date}`, title: x.item.name, start: x.date, end: x.date, allDay: true, time: null, done: false, tone: 'caution' })), ...external.map((x) => ({ key: `ext:${x.id}@${x.start}`, title: x.title, start: x.start.slice(0, 10), end: x.end.slice(0, 10), allDay: x.allDay, time: x.allDay ? null : x.start.slice(11, 16), done: false, tone: 'life' }))], [items, annivs, external]);
  const annivOn = (d: string) => annivs.filter((x) => x.date === d);
  const byDate = new Map<string, DayItem[]>();
  for (const it of items) (byDate.get(it.date) ?? byDate.set(it.date, []).get(it.date)!).push(it);
  const dayList = byDate.get(selected) ?? [];
  const selInfo = dayInfo(selected, cal);
  // 這個月有任一天沒有辦公日曆資料：只把週末當假日
  const stale = !dayInfo(`${month}-01`, cal).known;
  const dayTag = (d: string) => { const i = dayInfo(d, cal); return i.name ?? (i.makeup ? '補班' : null); };

  // 清單：每次出現只列一次（多天行程列在範圍內的第一天）
  const listGroups = useMemo(() => {
    if (view !== 'list') return [];
    const seen = new Set<string>();
    const groups = new Map<string, DayItem[]>();
    for (const it of items) {
      const k = `${it.event.id}@${it.occurrence}`;
      if (seen.has(k)) continue;
      seen.add(k);
      (groups.get(it.date) ?? groups.set(it.date, []).get(it.date)!).push(it);
    }
    for (const x of annivs) if (!groups.has(x.date)) groups.set(x.date, []);
    return [...groups.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }, [items, view, annivs]);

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

  const renderRow = (it: DayItem) => (
    <SwipeRow key={`${it.event.id}-${it.date}`} id={`${it.event.id}-${it.date}`} testID={`plan-${it.event.title}`} onPress={() => (isShoppingTrip(it.event) && !it.done ? setTrip({ event: it.event, due: it.occurrence }) : it.event.kind === 'Todo' ? toggleDone(it) : setSheet({ editing: it.event }))} actions={[{ label: '編輯', icon: 'edit', onPress: () => setSheet({ editing: it.event }) }, { label: '刪除', icon: 'delete', onPress: () => remove(it) }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
        {it.event.kind === 'Todo' ? (
          <View accessibilityRole="checkbox" accessibilityState={{ checked: it.done }} style={{ width: 22, height: 22, borderRadius: t.radius.sm, borderWidth: 2, borderColor: it.done ? t.accent : t.c.fieldBorder, backgroundColor: it.done ? t.accent : t.c.surface, alignItems: 'center', justifyContent: 'center' }}>
            {it.done ? <Icon name="check" size={14} color={t.c.onAccent} strokeWidth={3} /> : null}
          </View>
        ) : (
          <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: toneColors(t, toneOf(it))[0] }} />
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
  );

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.plansBg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: fabClearance(t), gap: t.space[3] }}>
        <ModuleHeader title="家庭計劃" testID="plans-switch" />
        <PlanShortcuts />
        {/* issue 233：成員篩選與月曆／清單切換併成一排，月曆不被擠到下半頁 */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }} testID="plans-filter-row">
          <View style={{ flex: 1, minWidth: 0 }}><MemberFilter value={member} onChange={setMember} /></View>
          <View style={{ width: 136 }}>
            <SegmentedControl value={view} onChange={setView} options={[{ value: 'month', label: '月曆' }, { value: 'list', label: '清單' }]} testID="plans-view" />
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable accessibilityRole="button" accessibilityLabel="上個月" onPress={() => setMonth((m) => shiftMonth(m, -1))} hitSlop={8} style={{ padding: t.space[2] }}><Icon name="back" size={22} color={t.c.ink2} /></Pressable>
          <View style={{ alignItems: 'center' }}>
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]} testID="cal-month">{month.slice(0, 4)} 年 {Number(month.slice(5))} 月</Text>
            {stale ? <Text style={[t.type.micro, { color: t.c.muted }]} testID="cal-holiday-stale">假日資料未更新</Text> : null}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="下個月" onPress={() => setMonth((m) => shiftMonth(m, 1))} hitSlop={8} style={{ padding: t.space[2] }}><Icon name="forward" size={22} color={t.c.ink2} /></Pressable>
        </View>
        {longHint.map((h) => (
          <View key={h} testID="cal-long-holiday" style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], backgroundColor: t.c.plansHolidayTint, borderRadius: t.radius.md, paddingHorizontal: t.space[3], paddingVertical: t.space[2] }}>
            <Icon name="calendar" size={16} color={t.c.plansHoliday} />
            <Text style={[t.type.control, { color: t.c.plansHoliday, flex: 1 }]}>{h}</Text>
          </View>
        ))}

        {view === 'month' ? (
          <>
            {/* issue 226：家庭計劃的主紙是線圈記事本（月曆自帶格線，不畫橫線） */}
            <Paper variant="notepad" lines={false} testID="plans-notepad" style={{ padding: 0, paddingTop: t.space[4], marginTop: t.space[1] }}>
              <PlanMonthGrid
                month={month}
                today={today}
                selected={selected}
                entries={entries}
                cal={cal}
                suspension={susDates}
                onSelect={setSelected}
                onLongPress={(d) => { setSelected(d); setSheet({ editing: null }); }}
              />
            </Paper>

            <Text style={[t.type.bodyStrong, { color: selInfo.off ? t.c.plansHoliday : t.c.ink }]} testID="day-title">{formatDate(selected)}{dayTag(selected) ? `・${dayTag(selected)}` : ''}・{dayList.length} 項</Text>
            {annivOn(selected).map((x) => <AnnivRow key={x.item.id} name={x.item.name} />)}
            {externalOn(selected).map((x) => <ExternalRow key={x.id} title={x.title} time={x.allDay ? '整天' : x.start.slice(11, 16)} />)}
            {susDates.has(selected) && office.suspension ? (
              <Pressable accessibilityRole="button" onPress={() => setSusOpen(true)} testID="day-suspension" style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], backgroundColor: t.c.dangerTint, borderRadius: t.radius.md, padding: t.space[3] }}>
                <Icon name="alert" size={18} color={t.c.danger} />
                <Text style={[t.type.control, { color: t.c.danger, flex: 1 }]}>停班停課公告・{affected(office.suspension).length} 個縣市</Text>
                <Icon name="forward" size={18} color={t.c.danger} />
              </Pressable>
            ) : null}
            {!dayList.length && !annivOn(selected).length ? <EmptyState icon="calendar" text="這天沒有安排。長按日期，或按右下 ＋ 新增。" /> : null}
            <SwipeGroup>
              {dayList.map((it) => renderRow(it))}
            </SwipeGroup>
          </>
        ) : (
          <View testID="plans-list" style={{ gap: t.space[2] }}>
            {!listGroups.length ? <EmptyState icon="calendar" text="這段期間沒有安排。按右下 ＋ 新增。" /> : null}
            {listGroups.map(([d, list]) => {
              const i = dayInfo(d, cal);
              const tag = [dayTag(d), susDates.has(d) ? '停班課' : null].filter(Boolean).join('・');
              return (
                <View key={d} style={{ gap: t.space[2] }}>
                  <DayHeader label={`${d === today ? '今天・' : ''}${formatDate(d)}${tag ? `・${tag}` : ''}`} count={list.length + annivOn(d).length} color={i.off ? t.c.plansHoliday : undefined} testID={`list-day-${d}`} />
                  {annivOn(d).map((x) => <AnnivRow key={x.item.id} name={x.item.name} />)}
                  <SwipeGroup>
                    {list.map((it) => renderRow(it))}
                  </SwipeGroup>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
      <Fab label="新增" onPress={() => setSheet({ editing: null })} testID="plan-add" />
      <TripDetailSheet trip={trip} onClose={() => setTrip(null)} onComplete={() => { const x = trip!; mutate(mutations.completeTodo(x.event.id, x.due, me?.id ?? null)); toast.show({ message: `已完成「${x.event.title}」`, onUndo: async () => mutate(mutations.uncompleteTodo(x.event.id, x.due)) }); }} />
      <PlanSheet visible={!!sheet} editing={sheet?.editing ?? null} date={selected} onClose={() => setSheet(null)} onSaved={(m) => toast.show({ message: m })} />
      <BottomSheet visible={susOpen} onClose={() => setSusOpen(false)} title="停班停課公告" testID="plans-suspension-sheet">
        {office.suspension ? (
          <View style={{ gap: t.space[2] }}>
            {office.suspension.updatedAt ? <Text style={[t.type.caption, { color: t.c.muted }]}>人事行政總處・更新 {office.suspension.updatedAt}</Text> : null}
            {affected(office.suspension).map((e) => (
              <View key={e.county} style={{ gap: 2 }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{e.county}・{SUSPENSION_LABEL[e.status]}</Text>
                <Text style={[t.type.caption, { color: t.c.ink2 }]}>{e.text}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </BottomSheet>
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
