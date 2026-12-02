import { isShoppingTrip, REPEAT_LABEL, TODO_GROUP_LABEL, type PlanEventLike, type TodoGroup } from '@home/shared';
import { useEffect, useMemo, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EmptyState, Fab, ModuleHeader, Section, SwipeGroup, SwipeHint, SwipeRow, useToast } from '../../../components';
import { formatDate } from '../../../components/DateField';
import { MemberFilter } from '../../../features/MemberFilter';
import { PlanSheet } from '../../../features/PlanSheet';
import { TripDetailSheet } from '../../../features/TripDetailSheet';
import { VehicleTodoSheet } from '../../../features/VehicleTodoSheet';
import { todoViews, type PlanRow, type TodoView } from '../../../data/plans';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { useTheme } from '../../../theme';
import { Icon } from '../../../components/Icon';
import { useToday } from '../../../data/today';

const ORDER: TodoGroup[] = ['overdue', 'today', 'week', 'later', 'done'];

/** 待辦：逾期／今天／7 天內／之後／已完成；完成重複待辦自動排下一次；左滑延到明天 */
export default function PlanTodos() {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate, me } = useSession();
  const today = useToday();
  const [member, setMember] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ editing: PlanEventLike | null } | null>(null);
  const list = useMemo(() => todoViews(sync, member, today), [sync, member, today]);
  const [trip, setTrip] = useState<{ event: PlanRow; due: string } | null>(null);
  const [vtodo, setVtodo] = useState<{ event: PlanRow; due: string } | null>(null);
  // 點待辦提醒開進來：預約採購開即時清單（可完成採購）、車輛待辦開補登，其他開編輯
  const params = useLocalSearchParams<{ open?: string }>();
  useEffect(() => {
    if (!params.open) return;
    const v = todoViews(sync, null, today).find((x) => x.event.id === params.open);
    if (!v) return;
    if (isShoppingTrip(v.event) && v.due) setTrip({ event: v.event, due: v.due });
    else if (v.event.source?.kind === 'vehicle' && v.due) setVtodo({ event: v.event, due: v.due });
    else setSheet({ editing: v.event });
  }, [params.open]); // eslint-disable-line react-hooks/exhaustive-deps

  const complete = (v: TodoView) => {
    if (!v.due) {
      // 已完成的不重複待辦：取消完成
      mutate(mutations.uncompleteTodo(v.event.id, v.event.startDate));
      return;
    }
    mutate(mutations.completeTodo(v.event.id, v.due, me?.id ?? null));
    toast.show({ message: v.event.repeat !== 'None' ? `已完成「${v.event.title}」，下一次已排好` : `已完成「${v.event.title}」`, onUndo: async () => mutate(mutations.uncompleteTodo(v.event.id, v.due!)) });
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.plansBg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 120, gap: t.space[3] }}>
        <ModuleHeader title="待辦" />
        <MemberFilter value={member} onChange={setMember} />
        {list.length ? <SwipeHint text="向左滑可延到明天或刪除" /> : <EmptyState icon="todo" text="沒有待辦。按右下 ＋ 新增，例如每月繳電費。" />}
        {ORDER.map((g) => {
          const rows = list.filter((v) => v.group === g);
          if (!rows.length) return null;
          return (
            <Section key={g} title={`${TODO_GROUP_LABEL[g]}・${rows.length}`} testID={`todo-group-${g}`}>
              <SwipeGroup>
                {rows.map((v) => (
                  <SwipeRow
                    key={v.event.id}
                    id={v.event.id}
                    testID={`todo-${v.event.title}`}
                    onPress={() => (isShoppingTrip(v.event) && v.due ? setTrip({ event: v.event, due: v.due }) : v.event.source?.kind === 'vehicle' && v.due ? setVtodo({ event: v.event, due: v.due }) : complete(v))}
                    actions={[
                      { label: '延到明天', icon: 'postpone', onPress: () => { if (!v.due) return; mutate(mutations.postponeTodo(v.event, v.due, today)); toast.show({ message: `已延到明天「${v.event.title}」` }); } },
                      { label: '刪除', icon: 'delete', onPress: () => { mutate(mutations.deletePlan(v.event.id)); toast.show({ message: `已刪除「${v.event.title}」`, onUndo: async () => mutate(mutations.restorePlan(v.event.id)) }); } },
                    ]}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                      <View accessibilityRole="checkbox" accessibilityState={{ checked: g === 'done' }} style={{ width: 22, height: 22, borderRadius: t.radius.sm, borderWidth: 2, borderColor: g === 'done' ? t.accent : t.c.fieldBorder, backgroundColor: g === 'done' ? t.accent : t.c.surface, alignItems: 'center', justifyContent: 'center' }}>
                        {g === 'done' ? <Icon name="check" size={14} color={t.c.onAccent} strokeWidth={3} /> : null}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[t.type.bodyStrong, { color: g === 'done' ? t.c.muted : t.c.ink, textDecorationLine: g === 'done' ? 'line-through' : 'none' }]}>{v.event.title}</Text>
                        <Text style={[t.type.caption, { color: g === 'overdue' ? t.c.danger : t.c.muted }]}>
                          {v.due ? formatDate(v.due) : '已完成'}{v.event.repeat !== 'None' ? `・${REPEAT_LABEL[v.event.repeat]}` : ''}{v.event.source ? `・來自${v.event.source.label}` : ''}
                        </Text>
                      </View>
                    </View>
                  </SwipeRow>
                ))}
              </SwipeGroup>
            </Section>
          );
        })}
      </ScrollView>
      <Fab label="新增待辦" onPress={() => setSheet({ editing: null })} testID="todo-add" />
      <TripDetailSheet trip={trip} onClose={() => setTrip(null)} onComplete={() => trip && complete({ event: trip.event, due: trip.due, group: 'today' })} />
      <VehicleTodoSheet todo={vtodo} onClose={() => setVtodo(null)} onDone={(message, undo) => toast.show({ message, onUndo: async () => undo() })} />
      <PlanSheet visible={!!sheet} editing={sheet?.editing ?? null} kind="Todo" date={today} onClose={() => setSheet(null)} onSaved={(m) => toast.show({ message: m })} />
    </SafeAreaView>
  );
}
