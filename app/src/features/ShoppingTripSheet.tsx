import { SHOPPING_SCOPE_LABEL, TRIP_DAY_LABEL, TRIP_REMIND_LABEL, todayTaipei, tripDate, type ShoppingScope, type TripDay, type TripRemind } from '@home/shared';
import { useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { BottomSheet, Button, Chip, DateField, Notice, SegmentedControl } from '../components';
import { formatDate } from '../components/DateField';
import { mutations } from '../data/mutations';
import { useSession } from '../data/session';
import { liveRows } from '../data/sync';
import { useTheme } from '../theme';

/**
 * 預約採購（#37）：選日期、提醒、負責人、範圍，可每週重複 → 在家庭計劃建立待辦（來源＝採購清單）。
 */
export function ShoppingTripSheet({ visible, onClose, onDone }: { visible: boolean; onClose: () => void; onDone: (msg: string, undo: () => void) => void }) {
  const t = useTheme();
  const { sync, mutate, me } = useSession();
  const members = liveRows<{ id: string; displayName: string }>(sync, 'member');
  const today = todayTaipei();
  const [day, setDay] = useState<TripDay>('sat');
  const [picked, setPicked] = useState('');
  const [remind, setRemind] = useState<TripRemind>('Evening');
  const [assignee, setAssignee] = useState<string | null>(null);
  const [scope, setScope] = useState<ShoppingScope>('all');
  const [weekly, setWeekly] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!visible) return;
    setDay('sat');
    setPicked('');
    setRemind('Evening');
    setAssignee(me?.id ?? null);
    setScope('all');
    setWeekly(false);
    setError(null);
  }, [visible, me]);
  const date = tripDate(day, today, picked);

  const save = () => {
    const m = mutations.scheduleShopping({ date, remind, assignee, scope, weekly, today });
    if (typeof m === 'string') return setError(m);
    mutate(m);
    const id = m.ids!.id;
    onDone(`已預約${formatDate(date!)}採購，家庭計劃已加入待辦`, () => mutate(mutations.deletePlan(id)));
    onClose();
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="預約採購" testID="trip-sheet" footer={<Button label="預約" block onPress={save} testID="trip-save" />}>
      <Text style={[t.type.label, { color: t.c.ink2 }]}>日期</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {(Object.keys(TRIP_DAY_LABEL) as TripDay[]).map((d) => <Chip key={d} role="radio" label={TRIP_DAY_LABEL[d]} selected={day === d} onPress={() => { setDay(d); setError(null); }} testID={`trip-day-${d}`} />)}
      </View>
      {day === 'pick' ? <DateField label="採購日期" value={picked} onChange={(v) => { setPicked(v); setError(null); }} quick={false} testID="trip-date" /> : date ? <Text style={[t.type.caption, { color: t.c.muted }]} testID="trip-date-text">{formatDate(date)}</Text> : null}
      <Text style={[t.type.label, { color: t.c.ink2 }]}>提醒</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {(Object.keys(TRIP_REMIND_LABEL) as TripRemind[]).map((r) => <Chip key={r} role="radio" label={TRIP_REMIND_LABEL[r]} selected={remind === r} onPress={() => setRemind(r)} testID={`trip-remind-${r}`} />)}
      </View>
      <Text style={[t.type.label, { color: t.c.ink2 }]}>負責人</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        <Chip role="radio" label="不指定" selected={!assignee} onPress={() => setAssignee(null)} testID="trip-assignee-none" />
        {members.map((m) => <Chip key={m.id} role="radio" label={m.displayName} selected={assignee === m.id} onPress={() => setAssignee(m.id)} testID={`trip-assignee-${m.displayName}`} />)}
      </View>
      <Text style={[t.type.label, { color: t.c.ink2 }]}>範圍</Text>
      <SegmentedControl value={scope} onChange={setScope} options={(Object.keys(SHOPPING_SCOPE_LABEL) as ShoppingScope[]).map((v) => ({ value: v, label: SHOPPING_SCOPE_LABEL[v] }))} testID="trip-scope" />
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
        <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>每週重複</Text>
        <Switch value={weekly} onValueChange={setWeekly} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel="每週重複" testID="trip-weekly" />
      </View>
      <Text style={[t.type.caption, { color: t.c.muted }]}>待辦會即時顯示清單內容；完成採購後待辦自動打勾{weekly ? '，並排好下一次' : ''}。</Text>
      {error ? <Notice text={error} /> : null}
    </BottomSheet>
  );
}
